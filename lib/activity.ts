import "server-only";
import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import { database } from "./db";
import { recordContentSignal } from "./fill-store";
import { guestSessionCookie } from "./guest-session";
import { SKILL_START, isDifficulty, skillAfterResponse, type Difficulty } from "./selection";
import type { CardAction, Feedback, ReactionKind, ReactionResult, Source } from "./types";

function isUuid(value: string | undefined): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export async function createGuestSession() {
  const { rows } = await database().query<{ id: string }>(
    "INSERT INTO guest_sessions DEFAULT VALUES RETURNING id",
  );
  return rows[0].id;
}

export async function resolveGuestSession(forceNew = false) {
  if (!forceNew) {
    const existing = (await cookies()).get(guestSessionCookie)?.value;
    if (isUuid(existing) && await hasActiveSession(existing)) return existing;
  }
  return createGuestSession();
}

export async function nextPresentation(sessionId: string) {
  const { rows } = await database().query<{ next: number }>(
    "SELECT COALESCE(MAX(presentation), 0) + 1 AS next FROM impressions WHERE session_id = $1",
    [sessionId],
  );
  return Number(rows[0].next);
}

export async function hasActiveSession(sessionId: string) {
  const { rowCount } = await database().query(`
    SELECT 1 FROM guest_sessions
    WHERE id = $1 AND expires_at > now()
      AND account_id IS NULL AND merged_into_account_id IS NULL
  `, [sessionId]);
  return rowCount === 1;
}

export async function recordImpression(
  sessionId: string,
  versionId: string,
  presentation: number,
  source: Source,
) {
  const { rows } = await database().query<{ impressionId: string }>(`
    INSERT INTO impressions (session_id, version_id, presentation, source)
    SELECT s.id, v.id, $3, $4
    FROM guest_sessions s CROSS JOIN card_versions v
    WHERE s.id = $1 AND s.expires_at > now() AND v.id = $2
    ON CONFLICT (session_id, presentation) DO UPDATE SET presentation = EXCLUDED.presentation
    WHERE impressions.version_id = EXCLUDED.version_id AND impressions.source = EXCLUDED.source
    RETURNING id AS "impressionId"
  `, [sessionId, versionId, presentation, source]);
  if (rows[0] && source === "follow_up") {
    await recordContentSignal(database(), { sessionId, versionId, kind: "follow_up" });
  }
  return rows[0];
}

export async function respond(sessionId: string, impressionId: string, action: CardAction) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const { rows: targets } = await client.query<{
      versionId: string;
      correctOption: number;
      options: string[];
      explanation: string;
      topic: string;
      difficulty: string;
    }>(`
      SELECT v.id AS "versionId", v.correct_option AS "correctOption", v.options, v.explanation, v.topic, v.difficulty
      FROM impressions i
      JOIN guest_sessions s ON s.id = i.session_id
      JOIN card_versions v ON v.id = i.version_id
      WHERE i.id = $2 AND s.id = $1 AND s.expires_at > now()
      FOR UPDATE OF i
    `, [sessionId, impressionId]);
    const target = targets[0];
    if (!target) {
      await client.query("ROLLBACK");
      return undefined;
    }
    const option = action.kind === "answer" ? action.option : null;
    if (option !== null && (option < 1 || option > target.options.length)) {
      await client.query("ROLLBACK");
      return undefined;
    }

    const correct = option !== null ? option === target.correctOption : null;
    const { rows: inserted } = await client.query<{ kind: CardAction["kind"] }>(`
      INSERT INTO responses (impression_id, kind, selected_option, is_correct)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (impression_id) DO NOTHING
      RETURNING kind
    `, [impressionId, action.kind, option, correct]);

    if (inserted[0]?.kind === "answer" && correct !== null && isDifficulty(target.difficulty)) {
      await applyAnswer(client, sessionId, target.topic, target.difficulty, correct);
      await recordContentSignal(client, {
        sessionId,
        versionId: target.versionId,
        kind: "answer",
        correct,
      });
    }

    const { rows: stored } = await client.query<{
      kind: CardAction["kind"];
      selectedOption: number | null;
      isCorrect: boolean | null;
    }>(`
      SELECT kind, selected_option AS "selectedOption", is_correct AS "isCorrect"
      FROM responses
      WHERE impression_id = $1
    `, [impressionId]);
    await client.query("COMMIT");
    const row = stored[0];
    if (!row) return undefined;
    const feedback: Feedback = {
      kind: row.kind,
      selectedOption: row.selectedOption,
      isCorrect: row.isCorrect,
      correctOption: target.correctOption,
      explanation: target.explanation,
    };
    return feedback;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function applyAnswer(
  client: PoolClient,
  sessionId: string,
  topic: string,
  difficulty: Difficulty,
  correct: boolean,
) {
  await client.query(`
    INSERT INTO topic_skill (session_id, topic, rating, observations)
    VALUES ($1, $2, $3, 0)
    ON CONFLICT (session_id, topic) DO NOTHING
  `, [sessionId, topic, SKILL_START]);
  const { rows } = await client.query<{ rating: number; observations: number }>(`
    SELECT rating, observations
    FROM topic_skill
    WHERE session_id = $1 AND topic = $2
    FOR UPDATE
  `, [sessionId, topic]);
  const next = skillAfterResponse(
    { rating: Number(rows[0].rating), observations: Number(rows[0].observations) },
    { kind: "answer", inserted: true, correct, difficulty },
  );
  await client.query(`
    UPDATE topic_skill
    SET rating = $3, observations = $4
    WHERE session_id = $1 AND topic = $2
  `, [sessionId, topic, next.rating, next.observations]);
}

export async function replayAnswerSkill(client: PoolClient, sessionId: string, impressionIds: string[]) {
  if (!impressionIds.length) return;
  const { rows } = await client.query<{ topic: string; difficulty: string; correct: boolean }>(`
    SELECT v.topic, v.difficulty, r.is_correct AS correct
    FROM responses r
    JOIN impressions i ON i.id = r.impression_id
    JOIN card_versions v ON v.id = i.version_id
    WHERE r.impression_id = ANY($1::uuid[]) AND r.kind = 'answer' AND r.is_correct IS NOT NULL
    ORDER BY r.responded_at, r.impression_id
  `, [impressionIds]);
  for (const row of rows) {
    if (!isDifficulty(row.difficulty)) continue;
    await applyAnswer(client, sessionId, row.topic, row.difficulty, row.correct);
  }
}

export async function recordTopicChoice(sessionId: string, topic: string) {
  const { rows } = await database().query<{ ok: number }>(`
    SELECT 1 AS ok
    FROM guest_sessions s
    WHERE s.id = $1 AND s.expires_at > now()
      AND EXISTS (
        SELECT 1 FROM cards c
        JOIN current_card_versions v ON v.card_id = c.id
        WHERE c.feed_position IS NOT NULL AND v.topic = $2
      )
  `, [sessionId, topic]);
  if (!rows[0]) return false;
  await database().query(`
    INSERT INTO topic_choices (session_id, topic, chosen_on)
    VALUES ($1, $2, CURRENT_DATE)
    ON CONFLICT (session_id, topic, chosen_on) DO NOTHING
  `, [sessionId, topic]);
  return true;
}

export async function recordShare(sessionId: string, versionId: string) {
  const { rows } = await database().query<{ id: string }>(`
    INSERT INTO shares (session_id, version_id)
    SELECT s.id, v.id
    FROM guest_sessions s
    JOIN card_versions v ON v.id = $2
    WHERE s.id = $1 AND s.expires_at > now()
    RETURNING shares.id
  `, [sessionId, versionId]);
  return Boolean(rows[0]);
}

export async function toggleReaction(
  sessionId: string,
  versionId: string,
  kind: ReactionKind,
  active: boolean,
) {
  const { rows } = await database().query<ReactionResult & { wasActive: boolean }>(`
    WITH allowed AS (
      SELECT s.id AS session_id, v.id AS version_id
      FROM guest_sessions s
      JOIN card_versions v ON v.id = $2
      WHERE s.id = $1 AND s.expires_at > now()
    ), previous AS (
      SELECT r.active
      FROM card_reactions r
      JOIN allowed ON allowed.session_id = r.session_id AND allowed.version_id = r.version_id
      WHERE r.kind = $3
    ), stored AS (
      INSERT INTO card_reactions (session_id, version_id, kind, active)
      SELECT session_id, version_id, $3, $4 FROM allowed
      ON CONFLICT (session_id, version_id, kind)
      DO UPDATE SET active = EXCLUDED.active, updated_at = now()
      RETURNING version_id, kind, active
    )
    SELECT stored.kind, stored.active,
      COALESCE((SELECT previous.active FROM previous), false) AS "wasActive",
      (
        SELECT COUNT(*)::int FROM card_reactions r
        WHERE r.version_id = stored.version_id AND r.kind = stored.kind AND r.active
      ) AS count
    FROM stored
  `, [sessionId, versionId, kind, active]);
  const result = rows[0];
  if (!result) return undefined;
  if (kind === "save" && result.active && !result.wasActive) {
    await recordContentSignal(database(), { sessionId, versionId, kind: "save" });
  }
  return { kind: result.kind, active: result.active, count: Number(result.count) };
}
