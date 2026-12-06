import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { followUpCardId } from "./follow-up.ts";
import { normalize, type CardCandidate } from "./fill.ts";
import {
  claimFillRequest,
  enqueueFillRequests,
  publishFill,
  recordContentSignal,
  type Sql,
} from "./fill-store.ts";
import { database } from "./pool.ts";

after(async () => {
  if (process.env.DATABASE_URL) await database().end();
});

test("fill queue, signals, and publishing", async (t) => {
  if (!process.env.DATABASE_URL) return t.skip();
  const db = database();
  const ready = await db.query<{ name: string | null }>(`SELECT to_regclass('public.content_signals') AS name`);
  if (!ready.rows[0]?.name) return t.skip();

  await withRollback(async (client) => {
    const principle = `Принцип ${randomUUID()}`;
    const cardId = randomUUID();
    const versionId = await insertQuestion(client, cardId, principle, null);
    const accounts = [];
    for (let index = 0; index < 3; index += 1) accounts.push(await insertAccountSession(client));
    for (const sessionId of accounts) {
      await client.query(`
        INSERT INTO content_signals (session_id, card_id, kind, correct, difficulty)
        VALUES ($1, $2, 'answer', false, 'moderate')
      `, [sessionId, cardId]);
    }
    await enqueueFillRequests(client);
    const { rows } = await client.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM fill_requests WHERE principle = $1
    `, [principle]);
    assert.equal(rows[0].count, 1);
    await enqueueFillRequests(client);
    const again = await client.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM fill_requests WHERE principle = $1
    `, [principle]);
    assert.equal(again.rows[0].count, 1);

    await recordContentSignal(client, { sessionId: accounts[0], versionId, kind: "answer", correct: false });
    const signals = await client.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM content_signals
      WHERE session_id = $1 AND card_id = $2 AND kind = 'answer'
    `, [accounts[0], cardId]);
    assert.equal(signals.rows[0].count, 2);
  });

  await withRollback(async (client) => {
    const principle = `Гост ${randomUUID()}`;
    const cardId = randomUUID();
    await insertQuestion(client, cardId, principle, null);
    for (let index = 0; index < 3; index += 1) {
      const sessionId = randomUUID();
      await client.query(`INSERT INTO guest_sessions (id) VALUES ($1)`, [sessionId]);
      await client.query(`
        INSERT INTO content_signals (session_id, card_id, kind, correct, difficulty)
        VALUES ($1, $2, 'answer', false, 'moderate')
      `, [sessionId, cardId]);
    }
    await enqueueFillRequests(client);
    const { rows } = await client.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM fill_requests WHERE principle = $1
    `, [principle]);
    assert.equal(rows[0].count, 0);
  });

  await withRollback(async (client) => {
    const principle = `Запазване ${randomUUID()}`;
    const cardId = randomUUID();
    await insertQuestion(client, cardId, principle, null);
    const sessionId = randomUUID();
    await client.query(`INSERT INTO guest_sessions (id) VALUES ($1)`, [sessionId]);
    await client.query(`
      INSERT INTO content_signals (session_id, card_id, kind, difficulty)
      VALUES ($1, $2, 'save', 'moderate'), ($1, $2, 'save', 'moderate')
    `, [sessionId, cardId]);
    await enqueueFillRequests(client);
    const { rows } = await client.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM fill_requests WHERE principle = $1
    `, [principle]);
    assert.equal(rows[0].count, 1);
  });

  const claimKey = `claim-${randomUUID()}`;
  await db.query(`
    INSERT INTO fill_requests (need_key, topic, principle, difficulty, need_kind, status)
    VALUES ($1, 'Плащания', 'принцип за заключване', 'moderate', 'same_principle', 'queued')
  `, [claimKey]);
  const first = await db.connect();
  const second = await db.connect();
  try {
    await first.query("BEGIN");
    await second.query("BEGIN");
    const claimed = await claimFillRequest(first, claimKey);
    const missed = await claimFillRequest(second, claimKey);
    assert.equal(claimed?.needKey, claimKey);
    assert.equal(missed, null);
  } finally {
    await first.query("ROLLBACK");
    await second.query("ROLLBACK");
    first.release();
    second.release();
    await db.query(`DELETE FROM fill_requests WHERE need_key = $1`, [claimKey]);
  }

  await withRollback(async (client) => {
    const principle = `Публикуване ${randomUUID()}`;
    const sourceId = randomUUID();
    await insertQuestion(client, sourceId, principle, null);
    const requestId = randomUUID();
    await client.query(`
      INSERT INTO fill_requests (id, need_key, topic, principle, difficulty, need_kind, status, source_card_id)
      VALUES ($1, $2, 'Плащания', $3, 'moderate', 'same_principle', 'generating', $4)
    `, [requestId, `pub-${requestId}`, principle, sourceId]);
    const card = candidate(principle, `fill-feed-${requestId.slice(0, 8)}`);
    const published = await publishFill(client, {
      requestId,
      shape: "feed_card",
      neighborCardId: null,
      sourceCardId: sourceId,
      card,
      embedding: unitEmbedding(),
      review: { verdict: "approve" },
    });
    const visible = await client.query<{ id: string }>(`
      SELECT c.id
      FROM cards c
      WHERE c.id = $1 AND c.feed_position IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM impressions i
          JOIN card_versions seen ON seen.id = i.version_id
          WHERE seen.card_id = c.id
        )
    `, [published]);
    assert.equal(visible.rows[0]?.id, published);
    const link = await client.query<{ kind: string }>(`
      SELECT kind FROM card_links WHERE parent_card_id = $1 AND child_card_id = $2
    `, [sourceId, published]);
    assert.equal(link.rows[0]?.kind, "same_principle");

    const followRequest = randomUUID();
    await client.query(`
      INSERT INTO fill_requests (id, need_key, topic, principle, difficulty, need_kind, status, source_card_id)
      VALUES ($1, $2, 'Плащания', $3, 'challenging', 'deeper', 'generating', $4)
    `, [followRequest, `follow-${followRequest}`, principle, sourceId]);
    const followId = await publishFill(client, {
      requestId: followRequest,
      shape: "follow_up",
      neighborCardId: null,
      sourceCardId: sourceId,
      card: candidate(principle, `fill-follow-${followRequest.slice(0, 8)}`, "challenging"),
      embedding: unitEmbedding(),
      review: { verdict: "approve" },
    });
    const button = await client.query<{ id: string | null }>(`
      SELECT ${followUpCardId} AS id
      FROM cards c
      JOIN current_card_versions v ON v.card_id = c.id
      WHERE c.id = $1
      ORDER BY v.variant
      LIMIT 1
    `, [sourceId]);
    assert.equal(button.rows[0]?.id, followId);
    const hidden = await client.query<{ feedPosition: number | null }>(`
      SELECT feed_position AS "feedPosition" FROM cards WHERE id = $1
    `, [followId]);
    assert.equal(hidden.rows[0]?.feedPosition, null);

    const variantRequest = randomUUID();
    await client.query(`
      INSERT INTO fill_requests (id, need_key, topic, principle, difficulty, need_kind, status, source_card_id)
      VALUES ($1, $2, 'Плащания', $3, 'challenging', 'same_principle', 'generating', $4)
    `, [variantRequest, `var-${variantRequest}`, principle, sourceId]);
    const variantCard = await publishFill(client, {
      requestId: variantRequest,
      shape: "variant",
      neighborCardId: sourceId,
      sourceCardId: sourceId,
      card: candidate(principle, `fill-hard-${variantRequest.slice(0, 8)}`, "challenging"),
      embedding: unitEmbedding(),
      review: { verdict: "approve" },
    });
    assert.equal(variantCard, sourceId);
    const variants = await client.query<{ variant: string }>(`
      SELECT variant FROM card_versions WHERE card_id = $1 AND variant = 'challenging'
    `, [sourceId]);
    assert.equal(variants.rowCount, 1);
  });
});

async function withRollback(run: (client: Sql & { query: Sql["query"] }) => Promise<void>) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    await run(client);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

async function insertAccountSession(db: Sql) {
  const sessionId = randomUUID();
  const account = await db.query<{ id: string }>(`
    INSERT INTO accounts (auth_user_id) VALUES ($1) RETURNING id
  `, [randomUUID()]);
  await db.query(`
    INSERT INTO guest_sessions (id, account_id) VALUES ($1, $2)
  `, [sessionId, account.rows[0].id]);
  return sessionId;
}

async function insertQuestion(db: Sql, cardId: string, principle: string, feedPosition: number | null) {
  await db.query(`
    INSERT INTO cards (id, format, feed_position, principle, tested_decision, key_conditions, wrong_intuition)
    VALUES ($1, 'question', $2, $3, 'Проверявано решение', ARRAY['Ключово условие'], 'Грешна интуиция')
  `, [cardId, feedPosition, principle]);
  const versionId = randomUUID();
  await db.query(`
    INSERT INTO card_versions (
      id, card_id, version_number, slug, topic, title, question, options, correct_option, explanation, difficulty
    )
    VALUES ($1, $2, 1, $3, 'Плащания', 'Заглавие', 'Какъв е верният избор?', ARRAY['Първи.', 'Втори.'], 1, 'Защото условието го изисква.', 'moderate')
  `, [versionId, cardId, `fill-src-${cardId.slice(0, 8)}`]);
  return versionId;
}

function candidate(principle: string, slug: string, difficulty: CardCandidate["difficulty"] = "moderate"): CardCandidate {
  return {
    format: "question",
    slug,
    topic: "Плащания",
    title: "Нова карта",
    scenario: null,
    question: "Кой избор пази същия принцип в нова ситуация?",
    options: ["Първият, защото условието е друго.", "Вторият, защото звучи познато."],
    correctOption: 1,
    explanation: "Новата ситуация пак се решава от същия принцип.",
    principle,
    testedDecision: "Проверявано решение",
    keyConditions: ["Друга ситуация"],
    wrongIntuition: "Грешна интуиция",
    difficulty,
  };
}

function unitEmbedding() {
  const values = Array(768).fill(0);
  values[0] = 1;
  return normalize(values);
}
