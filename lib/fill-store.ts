import type { QueryResult, QueryResultRow } from "pg";
import {
  ACTIVE_STATUSES,
  EXHAUSTION_ACTIVE_HOURS,
  FILL_WINDOW_DAYS,
  MAX_ACTIVE_FILLS,
  STALE_MINUTES,
  collectOpenNeeds,
  decideFill,
  isDifficulty,
  openedAccounts,
  pickExhaustionNeeds,
  vectorLiteral,
  type CardCandidate,
  type CatalogSignal,
  type Difficulty,
  type ExhaustionSeen,
  type Format,
  type NeedKind,
  type SessionNeed,
  type SignalKind,
} from "./fill.ts";
import { followUpCardId } from "./follow-up.ts";
import { database } from "./pool.ts";

export type Sql = {
  query<T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<T>>;
};

export type FillJob = {
  id: string;
  needKey: string;
  topic: string;
  principle: string;
  difficulty: Difficulty;
  needKind: NeedKind;
  sourceCardId: string | null;
  format: Format;
  attempt: number;
};

export type NeighborCard = {
  cardId: string;
  principle: string;
  testedDecision: string;
  keyConditions: string[];
  question: string;
  options: string[];
  hasChallengingVariant: boolean;
  cosine: number | null;
};

const signalKinds = new Set<SignalKind>(["answer", "save", "follow_up"]);

export async function recordContentSignal(db: Sql, input: {
  sessionId: string;
  versionId: string;
  kind: SignalKind;
  correct?: boolean | null;
}) {
  await db.query(`
    INSERT INTO content_signals (session_id, card_id, kind, correct, difficulty)
    SELECT $1, v.card_id, $3, $4, v.difficulty
    FROM card_versions v
    JOIN cards c ON c.id = v.card_id
    WHERE v.id = $2
      AND c.principle IS NOT NULL
      AND ($3 <> 'follow_up' OR NOT EXISTS (
        SELECT 1 FROM content_signals existing
        WHERE existing.session_id = $1
          AND existing.card_id = v.card_id
          AND existing.kind = 'follow_up'
      ))
  `, [input.sessionId, input.versionId, input.kind, input.kind === "answer" ? Boolean(input.correct) : null]);
}

export async function enqueueFillRequests(db: Sql = database()) {
  const signals = await loadSignals(db);
  const groups = new Map<string, SessionNeed[]>();
  for (const need of collectOpenNeeds(signals)) {
    const list = groups.get(need.key) ?? [];
    list.push(need);
    groups.set(need.key, list);
  }

  for (const [, list] of groups) {
    const sample = list[0];
    const signalIds = [...new Set(list.flatMap((row) => row.signalIds))];
    const activeId = await findActive(db, sample.key);
    if (activeId) {
      await attach(db, activeId, signalIds);
      continue;
    }
    const sourceCardId = pickSource(list);
    const accounts = [];
    for (const accountId of openedAccounts(list)) {
      accounts.push({ unseen: await countUnseen(db, sample, sourceCardId, { accountId }) });
    }
    const sessions = [];
    for (const row of list) {
      sessions.push({
        strong: row.strong,
        unseen: await countUnseen(db, sample, sourceCardId, { sessionId: row.sessionId }),
      });
    }
    if (!decideFill({ active: false, accounts, sessions })) continue;
    const created = await insertRequest(db, sample, sourceCardId);
    const requestId = created ?? await findActive(db, sample.key);
    if (requestId) await attach(db, requestId, signalIds);
  }
}

export async function enqueueExhaustionRequests(db: Sql = database()) {
  if (await countActiveFills(db) >= MAX_ACTIVE_FILLS) return;

  const { rows: sessions } = await db.query<{ sessionId: string; accountId: string | null }>(`
    SELECT DISTINCT i.session_id AS "sessionId",
      COALESCE(g.account_id, g.merged_into_account_id) AS "accountId"
    FROM impressions i
    JOIN guest_sessions g ON g.id = i.session_id
    WHERE i.seen_at > now() - make_interval(hours => $1)
  `, [EXHAUSTION_ACTIVE_HOURS]);

  for (const session of sessions) {
    if (await countActiveFills(db) >= MAX_ACTIVE_FILLS) return;
    const seen = await loadExhaustionSeen(db, session.sessionId);
    if (!seen.length) continue;
    const unseen = await countUnseenByScope(db, session.sessionId, [...new Set(seen.map((card) => card.topic))]);
    const needs = pickExhaustionNeeds(seen, unseen, session);
    for (const need of needs) {
      if (await countActiveFills(db) >= MAX_ACTIVE_FILLS) return;
      if (await findActive(db, need.key)) continue;
      await insertRequest(db, need, need.sourceCardId);
    }
  }
}

export async function reclaimStale(db: Sql = database()) {
  await db.query(`
    UPDATE fill_requests
    SET status = 'queued', updated_at = now()
    WHERE status IN ('generating', 'reviewing', 'revising')
      AND updated_at < now() - make_interval(mins => $1)
  `, [STALE_MINUTES]);
}

export async function claimFillRequest(db: Sql = database(), needKey?: string): Promise<FillJob | null> {
  const { rows } = await db.query<{
    id: string;
    needKey: string;
    topic: string;
    principle: string;
    difficulty: string;
    needKind: NeedKind;
    sourceCardId: string | null;
    format: string | null;
    attempt: number;
  }>(`
    WITH picked AS (
      SELECT id FROM fill_requests
      WHERE status = 'queued' AND ($1::text IS NULL OR need_key = $1)
      ORDER BY created_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE fill_requests
    SET status = 'generating', updated_at = now()
    FROM picked
    WHERE fill_requests.id = picked.id
    RETURNING fill_requests.id, need_key AS "needKey", topic, principle, difficulty,
      need_kind AS "needKind", source_card_id AS "sourceCardId", attempt,
      (SELECT c.format FROM cards c WHERE c.id = fill_requests.source_card_id) AS format
  `, [needKey ?? null]);
  const row = rows[0];
  if (!row) return null;
  if (!isDifficulty(row.difficulty)) {
    await saveRequest(db, row.id, { status: "needs_review", review: { notes: "Заявката няма валидна трудност." } });
    return null;
  }
  const format = row.format === "case" ? "case" : "question";
  return { ...row, difficulty: row.difficulty, format, attempt: Number(row.attempt) };
}

export async function saveRequest(db: Sql, id: string, patch: {
  status: string;
  attempt?: number;
  candidate?: unknown;
  review?: unknown;
  publishedCardId?: string;
}) {
  await db.query(`
    UPDATE fill_requests
    SET status = $2,
        attempt = CASE WHEN $3::smallint IS NULL THEN attempt ELSE $3 END,
        candidate = CASE WHEN $4::text IS NULL THEN candidate ELSE $4::jsonb END,
        review = CASE WHEN $5::text IS NULL THEN review ELSE $5::jsonb END,
        published_card_id = COALESCE($6, published_card_id),
        updated_at = now()
    WHERE id = $1
  `, [
    id,
    patch.status,
    patch.attempt ?? null,
    patch.candidate === undefined ? null : JSON.stringify(patch.candidate),
    patch.review === undefined ? null : JSON.stringify(patch.review),
    patch.publishedCardId ?? null,
  ]);
}

export async function loadFamily(db: Sql, principle: string): Promise<NeighborCard[]> {
  const { rows } = await db.query<NeighborRow>(neighborSql("c.principle = $1"), [principle]);
  return rows.map(presentNeighbor);
}

export async function loadNearest(db: Sql, embedding: number[]): Promise<NeighborCard[]> {
  const { rows } = await db.query<NeighborRow>(`
    SELECT c.id AS "cardId", c.principle, c.tested_decision AS "testedDecision",
      c.key_conditions AS "keyConditions", v.question, v.options,
      EXISTS (
        SELECT 1 FROM current_card_versions hard
        WHERE hard.card_id = c.id AND hard.variant = 'challenging'
      ) AS "hasChallengingVariant",
      1 - (c.embedding <=> $1::vector) AS cosine
    FROM cards c
    JOIN LATERAL (
      SELECT question, options FROM current_card_versions cv
      WHERE cv.card_id = c.id
      ORDER BY cv.variant
      LIMIT 1
    ) v ON true
    WHERE c.embedding IS NOT NULL AND c.principle IS NOT NULL
    ORDER BY c.embedding <=> $1::vector
    LIMIT 5
  `, [vectorLiteral(embedding)]);
  return rows.map(presentNeighbor);
}

export async function questionCardIds(db: Sql, question: string) {
  const { rows } = await db.query<{ cardId: string }>(`
    SELECT DISTINCT card_id AS "cardId"
    FROM card_versions
    WHERE lower(regexp_replace(btrim(question), '\\s+', ' ', 'g'))
      = lower(regexp_replace(btrim($1), '\\s+', ' ', 'g'))
  `, [question]);
  return rows.map((row) => row.cardId);
}

export async function freeSlug(db: Sql, base: string) {
  for (let attempt = 1; attempt < 50; attempt += 1) {
    const slug = attempt === 1 ? base : `${base}-${attempt}`;
    const { rowCount } = await db.query(`SELECT 1 FROM card_versions WHERE slug = $1`, [slug]);
    if (!rowCount) return slug;
  }
  throw new Error(`Slug ${base} is exhausted.`);
}

export async function followUpTarget(db: Sql, cardId: string) {
  let current = cardId;
  const seen = new Set<string>();
  while (!seen.has(current)) {
    seen.add(current);
    const { rows } = await db.query<{ id: string | null }>(`
      SELECT ${followUpCardId} AS id
      FROM cards c
      JOIN current_card_versions v ON v.card_id = c.id
      WHERE c.id = $1
      ORDER BY v.variant
      LIMIT 1
    `, [current]);
    const next = rows[0]?.id;
    if (!next || next === current) return current;
    current = next;
  }
  return current;
}

export async function publishFill(db: Sql, input: {
  requestId: string;
  shape: "variant" | "follow_up" | "feed_card";
  neighborCardId: string | null;
  sourceCardId: string | null;
  card: CardCandidate;
  embedding: number[];
  review: unknown;
}) {
  const slug = await freeSlug(db, input.card.slug);
  let cardId: string;
  if (input.shape === "variant") {
    if (!input.neighborCardId) throw new Error("A variant needs the card it belongs to.");
    cardId = input.neighborCardId;
    await db.query(`
      INSERT INTO card_versions (
        card_id, version_number, variant, difficulty, slug, topic, title, scenario, question,
        options, correct_option, explanation
      )
      SELECT $1, COALESCE((
        SELECT MAX(version_number) FROM card_versions
        WHERE card_id = $1 AND variant = 'challenging'
      ), 0) + 1, 'challenging', 'challenging', $2, $3, $4, $5, $6, $7, $8, $9
    `, [
      cardId, slug, input.card.topic, input.card.title, input.card.scenario, input.card.question,
      input.card.options, input.card.correctOption, input.card.explanation,
    ]);
  } else {
    await db.query(`SELECT pg_advisory_xact_lock(54721, 2)`);
    const position = input.shape === "feed_card"
      ? (await db.query<{ next: number }>(`
        SELECT COALESCE(MAX(feed_position), 0) + 1 AS next FROM cards
      `)).rows[0].next
      : null;
    const inserted = await db.query<{ id: string }>(`
      INSERT INTO cards (format, feed_position, principle, tested_decision, key_conditions, wrong_intuition, embedding)
      VALUES ($1, $2, $3, $4, $5, $6, $7::vector)
      RETURNING id
    `, [
      input.card.format, position, input.card.principle, input.card.testedDecision,
      input.card.keyConditions, input.card.wrongIntuition, vectorLiteral(input.embedding),
    ]);
    cardId = inserted.rows[0].id;
    await db.query(`
      INSERT INTO card_versions (
        card_id, version_number, variant, difficulty, slug, topic, title, scenario, question,
        options, correct_option, explanation
      )
      VALUES ($1, 1, 'basic', $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `, [
      cardId, input.card.difficulty, slug, input.card.topic, input.card.title, input.card.scenario,
      input.card.question, input.card.options, input.card.correctOption, input.card.explanation,
    ]);
    if (input.sourceCardId) {
      const parent = input.shape === "follow_up"
        ? await followUpTarget(db, input.sourceCardId)
        : input.sourceCardId;
      if (parent !== cardId) {
        await db.query(`
          INSERT INTO card_links (parent_card_id, child_card_id, kind)
          VALUES ($1, $2, $3)
          ON CONFLICT DO NOTHING
        `, [parent, cardId, input.shape === "follow_up" ? "follow_up" : "same_principle"]);
      }
    }
  }
  await saveRequest(db, input.requestId, {
    status: "published",
    candidate: input.card,
    review: input.review,
    publishedCardId: cardId,
  });
  return cardId;
}

async function loadSignals(db: Sql) {
  const { rows } = await db.query<{
    id: string;
    sessionId: string;
    accountId: string | null;
    cardId: string;
    topic: string;
    principle: string | null;
    difficulty: string;
    kind: string;
    correct: boolean | null;
    parentCardId: string | null;
    parentTopic: string | null;
    parentPrinciple: string | null;
    parentDifficulty: string | null;
  }>(`
    SELECT s.id, s.session_id AS "sessionId",
      COALESCE(g.account_id, g.merged_into_account_id) AS "accountId",
      s.card_id AS "cardId", v.topic, c.principle, s.difficulty, s.kind, s.correct,
      parent.card_id AS "parentCardId", parent.topic AS "parentTopic",
      parent.principle AS "parentPrinciple", parent.difficulty AS "parentDifficulty"
    FROM content_signals s
    JOIN guest_sessions g ON g.id = s.session_id
    JOIN cards c ON c.id = s.card_id
    JOIN LATERAL (
      SELECT topic FROM current_card_versions cv
      WHERE cv.card_id = c.id
      ORDER BY cv.variant
      LIMIT 1
    ) v ON true
    LEFT JOIN LATERAL (
      SELECT pc.id AS card_id, pv.topic, pc.principle, pv.difficulty
      FROM (
        SELECT follow.card_id
        FROM card_versions follow
        WHERE follow.follow_up_card_id = s.card_id
        UNION
        SELECT l.parent_card_id
        FROM card_links l
        WHERE l.child_card_id = s.card_id AND l.kind = 'follow_up'
      ) edge
      JOIN cards pc ON pc.id = edge.card_id
      JOIN LATERAL (
        SELECT topic, difficulty FROM current_card_versions cv
        WHERE cv.card_id = pc.id
        ORDER BY cv.variant
        LIMIT 1
      ) pv ON true
      LIMIT 1
    ) parent ON s.kind = 'follow_up'
    WHERE s.request_id IS NULL
      AND s.created_at > now() - make_interval(days => $1)
      AND c.principle IS NOT NULL
  `, [FILL_WINDOW_DAYS]);

  const signals: CatalogSignal[] = [];
  for (const row of rows) {
    if (!isDifficulty(row.difficulty) || !signalKinds.has(row.kind as SignalKind) || !row.principle) continue;
    const parentReady = row.parentCardId && row.parentTopic && row.parentPrinciple && row.parentDifficulty
      && isDifficulty(row.parentDifficulty);
    signals.push({
      id: row.id,
      sessionId: row.sessionId,
      accountId: row.accountId,
      cardId: row.cardId,
      topic: row.topic,
      principle: row.principle,
      difficulty: row.difficulty,
      kind: row.kind as SignalKind,
      correct: row.correct,
      parent: parentReady ? {
        cardId: row.parentCardId!,
        topic: row.parentTopic!,
        principle: row.parentPrinciple!,
        difficulty: row.parentDifficulty as Difficulty,
      } : null,
    });
  }
  return signals;
}

async function countUnseen(
  db: Sql,
  need: SessionNeed,
  sourceCardId: string,
  scope: { accountId?: string; sessionId?: string },
) {
  const { rows } = await db.query<{ unseen: number }>(`
    WITH suitable AS (
      SELECT DISTINCT c.id
      FROM cards c
      JOIN current_card_versions v ON v.card_id = c.id
      WHERE c.principle = $1 AND v.difficulty = $2
      UNION
      SELECT l.child_card_id
      FROM card_links l
      WHERE $3::boolean AND l.parent_card_id = $4::uuid AND l.kind = 'follow_up'
      UNION
      SELECT v.follow_up_card_id
      FROM card_versions v
      WHERE $3::boolean AND v.card_id = $4::uuid AND v.follow_up_card_id IS NOT NULL
    )
    SELECT COUNT(*)::int AS unseen
    FROM suitable s
    WHERE s.id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM impressions i
        JOIN card_versions seen ON seen.id = i.version_id
        JOIN guest_sessions gs ON gs.id = i.session_id
        WHERE seen.card_id = s.id
          AND (
            ($5::uuid IS NOT NULL AND i.session_id = $5)
            OR ($6::uuid IS NOT NULL AND COALESCE(gs.account_id, gs.merged_into_account_id) = $6)
          )
      )
  `, [
    need.principle,
    need.difficulty,
    need.kind === "deeper",
    sourceCardId,
    scope.sessionId ?? null,
    scope.accountId ?? null,
  ]);
  return Number(rows[0].unseen);
}

async function countActiveFills(db: Sql) {
  const { rows } = await db.query<{ count: number }>(`
    SELECT COUNT(*)::int AS count FROM fill_requests WHERE status = ANY($1::text[])
  `, [ACTIVE_STATUSES]);
  return Number(rows[0]?.count ?? 0);
}

async function loadExhaustionSeen(db: Sql, sessionId: string): Promise<ExhaustionSeen[]> {
  const { rows } = await db.query<{
    cardId: string;
    topic: string;
    principle: string;
    difficulty: string;
    wrong: boolean;
    saved: boolean;
    seenAt: Date;
  }>(`
    SELECT c.id AS "cardId", v.topic, c.principle, v.difficulty,
      COALESCE(BOOL_OR(r.kind = 'answer' AND r.is_correct = false), false) AS wrong,
      COALESCE(BOOL_OR(rx.kind = 'save' AND rx.active), false) AS saved,
      MAX(i.seen_at) AS "seenAt"
    FROM impressions i
    JOIN card_versions seen ON seen.id = i.version_id
    JOIN cards c ON c.id = seen.card_id
    JOIN LATERAL (
      SELECT topic, difficulty FROM current_card_versions cv
      WHERE cv.card_id = c.id
      ORDER BY cv.variant
      LIMIT 1
    ) v ON true
    LEFT JOIN responses r ON r.impression_id = i.id
    LEFT JOIN card_reactions rx ON rx.session_id = i.session_id AND rx.version_id = i.version_id
    WHERE i.session_id = $1 AND c.principle IS NOT NULL
    GROUP BY c.id, v.topic, c.principle, v.difficulty
  `, [sessionId]);

  const seen: ExhaustionSeen[] = [];
  for (const row of rows) {
    if (!isDifficulty(row.difficulty) || !row.principle) continue;
    seen.push({
      cardId: row.cardId,
      topic: row.topic,
      principle: row.principle,
      difficulty: row.difficulty,
      wrong: Boolean(row.wrong),
      saved: Boolean(row.saved),
      seenAt: new Date(row.seenAt).getTime(),
    });
  }
  return seen;
}

async function countUnseenByScope(db: Sql, sessionId: string, topics: string[]) {
  const overall = await countUnseenFeed(db, sessionId, null);
  const byTopic: Record<string, number> = {};
  for (const topic of topics) byTopic[topic] = await countUnseenFeed(db, sessionId, topic);
  return { overall, topics: byTopic };
}

async function countUnseenFeed(db: Sql, sessionId: string, topic: string | null) {
  const { rows } = await db.query<{ unseen: number }>(`
    SELECT COUNT(DISTINCT c.id)::int AS unseen
    FROM cards c
    JOIN current_card_versions v ON v.card_id = c.id
    WHERE c.feed_position IS NOT NULL
      AND ($2::text IS NULL OR v.topic = $2)
      AND NOT EXISTS (
        SELECT 1 FROM impressions i
        JOIN card_versions seen ON seen.id = i.version_id
        WHERE i.session_id = $1 AND seen.card_id = c.id
      )
  `, [sessionId, topic]);
  return Number(rows[0]?.unseen ?? 0);
}

async function findActive(db: Sql, key: string) {
  const { rows } = await db.query<{ id: string }>(`
    SELECT id FROM fill_requests
    WHERE need_key = $1 AND status = ANY($2::text[])
    LIMIT 1
  `, [key, ACTIVE_STATUSES]);
  return rows[0]?.id ?? null;
}

async function insertRequest(db: Sql, need: SessionNeed, sourceCardId: string) {
  const { rows } = await db.query<{ id: string }>(`
    INSERT INTO fill_requests (need_key, topic, principle, difficulty, need_kind, status, source_card_id)
    VALUES ($1, $2, $3, $4, $5, 'queued', $6)
    ON CONFLICT (need_key) WHERE status IN ('queued', 'generating', 'reviewing', 'revising', 'needs_review')
    DO NOTHING
    RETURNING id
  `, [need.key, need.topic, need.principle, need.difficulty, need.kind, sourceCardId]);
  return rows[0]?.id ?? null;
}

async function attach(db: Sql, requestId: string, signalIds: string[]) {
  if (!signalIds.length) return;
  await db.query(`
    UPDATE content_signals
    SET request_id = $1
    WHERE id = ANY($2::uuid[]) AND request_id IS NULL
  `, [requestId, signalIds]);
}

function pickSource(rows: SessionNeed[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.sourceCardId, (counts.get(row.sourceCardId) ?? 0) + Math.max(row.signalIds.length, 1));
  }
  return [...counts.entries()].sort((left, right) => right[1] - left[1])[0][0];
}

type NeighborRow = {
  cardId: string;
  principle: string;
  testedDecision: string;
  keyConditions: string[];
  question: string;
  options: string[];
  hasChallengingVariant: boolean;
  cosine: number | null;
};

function neighborSql(where: string) {
  return `
    SELECT c.id AS "cardId", c.principle, c.tested_decision AS "testedDecision",
      c.key_conditions AS "keyConditions", v.question, v.options,
      EXISTS (
        SELECT 1 FROM current_card_versions hard
        WHERE hard.card_id = c.id AND hard.variant = 'challenging'
      ) AS "hasChallengingVariant",
      NULL::float8 AS cosine
    FROM cards c
    JOIN LATERAL (
      SELECT question, options FROM current_card_versions cv
      WHERE cv.card_id = c.id
      ORDER BY cv.variant
      LIMIT 1
    ) v ON true
    WHERE c.principle IS NOT NULL AND ${where}
  `;
}

function presentNeighbor(row: NeighborRow): NeighborCard {
  return {
    ...row,
    keyConditions: row.keyConditions ?? [],
    hasChallengingVariant: Boolean(row.hasChallengingVariant),
    cosine: row.cosine === null ? null : Number(row.cosine),
  };
}
