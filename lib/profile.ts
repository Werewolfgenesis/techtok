import "server-only";
import { database } from "./db";
import {
  isDifficulty,
  sofiaToday,
  streakFrom,
  summarizeStats,
  type AnswerBucket,
  type FeedCandidate,
  type FeedImpression,
  type FeedSignal,
  type Format,
  type SelectFeedInput,
  type SignalKind,
  type SkillState,
  type Variant,
} from "./selection";

export type FeedContext = Pick<SelectFeedInput, "seenFeed" | "signals" | "topicChoices" | "skills" | "boost">;

const emptyContext: FeedContext = {
  seenFeed: [],
  signals: [],
  topicChoices: [],
  skills: {},
  boost: null,
};

function isFormat(value: string): value is Format {
  return value === "case" || value === "question";
}

function isVariant(value: string): value is Variant {
  return value === "basic" || value === "challenging";
}

function isSignal(value: string): value is SignalKind {
  return value === "follow_up" || value === "save" || value === "like"
    || value === "share" || value === "answer" || value === "reveal";
}

export async function loadCandidates(sessionId: string | null, exclude: string[], replay = false) {
  const { rows } = await database().query<{
    cardId: string;
    versionId: string;
    format: string;
    topic: string;
    variant: string;
    difficulty: string;
    feedPosition: number;
  }>(`
    SELECT c.id AS "cardId", v.id AS "versionId", c.format, v.topic,
      v.variant, v.difficulty, c.feed_position AS "feedPosition"
    FROM cards c
    JOIN current_card_versions v ON v.card_id = c.id
    WHERE c.feed_position IS NOT NULL
      AND ($3::boolean OR $1::uuid IS NULL OR NOT EXISTS (
        SELECT 1 FROM impressions i
        JOIN card_versions seen ON seen.id = i.version_id
        WHERE i.session_id = $1 AND seen.card_id = c.id
      ))
      AND NOT (c.id = ANY($2::uuid[]))
  `, [sessionId, exclude, replay]);
  const candidates: FeedCandidate[] = [];
  for (const row of rows) {
    if (!isFormat(row.format) || !isVariant(row.variant) || !isDifficulty(row.difficulty)) continue;
    candidates.push({ ...row, format: row.format, variant: row.variant, difficulty: row.difficulty, feedPosition: Number(row.feedPosition) });
  }
  return candidates;
}

export async function loadQueued(exclude: string[]) {
  if (!exclude.length) return [];
  const { rows } = await database().query<{ cardId: string; format: string }>(`
    SELECT id AS "cardId", format FROM cards WHERE id = ANY($1::uuid[])
  `, [exclude]);
  return rows.filter((row): row is { cardId: string; format: Format } => isFormat(row.format));
}

export async function loadSkills(sessionId: string) {
  const { rows } = await database().query<{ topic: string; rating: number; observations: number }>(`
    SELECT topic, rating, observations FROM topic_skill WHERE session_id = $1
  `, [sessionId]);
  const skills: Record<string, SkillState> = {};
  for (const row of rows) {
    skills[row.topic] = { rating: Number(row.rating), observations: Number(row.observations) };
  }
  return skills;
}

export async function loadStats(sessionId: string) {
  const [groups, days] = await Promise.all([
    database().query<{ topic: string; difficulty: string; answered: number; correct: number }>(`
      SELECT v.topic, v.difficulty,
        COUNT(*)::int AS answered,
        COUNT(*) FILTER (WHERE r.is_correct)::int AS correct
      FROM responses r
      JOIN impressions i ON i.id = r.impression_id
      JOIN card_versions v ON v.id = i.version_id
      WHERE i.session_id = $1 AND r.kind = 'answer'
      GROUP BY v.topic, v.difficulty
    `, [sessionId]),
    database().query<{ day: string }>(`
      SELECT DISTINCT to_char(r.responded_at AT TIME ZONE 'Europe/Sofia', 'YYYY-MM-DD') AS day
      FROM responses r
      JOIN impressions i ON i.id = r.impression_id
      WHERE i.session_id = $1 AND r.kind = 'answer'
    `, [sessionId]),
  ]);
  const rows: AnswerBucket[] = [];
  for (const row of groups.rows) {
    if (!isDifficulty(row.difficulty)) continue;
    rows.push({
      topic: row.topic,
      difficulty: row.difficulty,
      answered: Number(row.answered),
      correct: Number(row.correct),
    });
  }
  const summary = summarizeStats(rows);
  return { ...summary, ...streakFrom(days.rows.map((row) => row.day), sofiaToday()) };
}

export async function loadFeedContext(sessionId: string | null): Promise<FeedContext> {
  if (!sessionId) return emptyContext;
  const [seen, signals, choices, skills, boost] = await Promise.all([
    database().query<{
      cardId: string;
      topic: string;
      format: string;
      difficulty: string;
      presentation: number;
      responded: boolean;
    }>(`
      SELECT v.card_id AS "cardId", v.topic, c.format, v.difficulty, i.presentation,
        EXISTS (
          SELECT 1 FROM responses r
          WHERE r.impression_id = i.id AND r.kind IN ('answer', 'reveal')
        ) AS responded
      FROM impressions i
      JOIN card_versions v ON v.id = i.version_id
      JOIN cards c ON c.id = v.card_id
      WHERE i.session_id = $1 AND i.source = 'feed'
      ORDER BY i.presentation
    `, [sessionId]),
    database().query<{
      cardId: string;
      topic: string;
      format: string;
      kind: string;
      correct: boolean | null;
    }>(`
      SELECT card_id AS "cardId", topic, format, kind, correct
      FROM (
        SELECT v.card_id, v.topic, c.format, r.kind, r.is_correct AS correct
        FROM responses r
        JOIN impressions i ON i.id = r.impression_id
        JOIN card_versions v ON v.id = i.version_id
        JOIN cards c ON c.id = v.card_id
        WHERE i.session_id = $1
        UNION ALL
        SELECT v.card_id, v.topic, c.format, cr.kind, NULL::boolean
        FROM card_reactions cr
        JOIN card_versions v ON v.id = cr.version_id
        JOIN cards c ON c.id = v.card_id
        WHERE cr.session_id = $1 AND cr.active
        UNION ALL
        SELECT v.card_id, v.topic, c.format, 'follow_up', NULL::boolean
        FROM impressions i
        JOIN card_versions v ON v.id = i.version_id
        JOIN cards c ON c.id = v.card_id
        WHERE i.session_id = $1 AND i.source = 'follow_up'
        UNION ALL
        SELECT v.card_id, v.topic, c.format, 'share', NULL::boolean
        FROM shares s
        JOIN card_versions v ON v.id = s.version_id
        JOIN cards c ON c.id = v.card_id
        WHERE s.session_id = $1
      ) events
    `, [sessionId]),
    database().query<{ topic: string }>(`
      SELECT topic FROM topic_choices WHERE session_id = $1
    `, [sessionId]),
    loadSkills(sessionId),
    database().query<{ topic: string; feedCardsAfter: number }>(`
      WITH signals AS (
        SELECT v.topic, r.updated_at AS at
        FROM card_reactions r
        JOIN card_versions v ON v.id = r.version_id
        WHERE r.session_id = $1 AND r.kind = 'save' AND r.active
        UNION ALL
        SELECT v.topic, i.seen_at
        FROM impressions i
        JOIN card_versions v ON v.id = i.version_id
        WHERE i.session_id = $1 AND i.source = 'follow_up'
      ),
      latest AS (
        SELECT topic, at FROM signals ORDER BY at DESC LIMIT 1
      )
      SELECT latest.topic,
        (
          SELECT COUNT(*)::int FROM impressions i
          WHERE i.session_id = $1 AND i.source = 'feed' AND i.seen_at > latest.at
        ) AS "feedCardsAfter"
      FROM latest
    `, [sessionId]),
  ]);

  const seenFeed: FeedImpression[] = [];
  for (const row of seen.rows) {
    if (!isFormat(row.format) || !isDifficulty(row.difficulty)) continue;
    seenFeed.push({
      ...row,
      format: row.format,
      difficulty: row.difficulty,
      presentation: Number(row.presentation),
    });
  }

  const feedSignals: FeedSignal[] = [];
  for (const row of signals.rows) {
    if (!isFormat(row.format) || !isSignal(row.kind)) continue;
    feedSignals.push({
      cardId: row.cardId,
      topic: row.topic,
      format: row.format,
      kind: row.kind,
      correct: row.correct === true,
    });
  }

  const latest = boost.rows[0];
  return {
    seenFeed,
    signals: feedSignals,
    topicChoices: choices.rows,
    skills,
    boost: latest ? { topic: latest.topic, feedCardsAfter: Number(latest.feedCardsAfter) } : null,
  };
}
