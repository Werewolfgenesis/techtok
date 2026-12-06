import "server-only";
import { database } from "./db";
import type { Card, TopicSummary } from "./types";

const publicColumns = `
  c.id AS "cardId", v.id AS "versionId", v.slug, c.format,
  v.topic, v.title, v.scenario, v.question, v.options,
  v.follow_up_card_id AS "followUpCardId",
  counts.like_count AS "likeCount", counts.save_count AS "saveCount",
  mine.liked, mine.saved
`;

const reactionJoins = `
  LEFT JOIN LATERAL (
    SELECT
      COUNT(*) FILTER (WHERE r.kind = 'like' AND r.active)::int AS like_count,
      COUNT(*) FILTER (WHERE r.kind = 'save' AND r.active)::int AS save_count
    FROM card_reactions r
    WHERE r.version_id = v.id
  ) counts ON true
  LEFT JOIN LATERAL (
    SELECT
      COALESCE(bool_or(r.kind = 'like' AND r.active), false) AS liked,
      COALESCE(bool_or(r.kind = 'save' AND r.active), false) AS saved
    FROM card_reactions r
    WHERE r.version_id = v.id AND r.session_id = $1
  ) mine ON true
`;

function present(card: Card): Card {
  return { ...card, likeCount: Number(card.likeCount), saveCount: Number(card.saveCount) };
}

export async function getFeed(sessionId: string | null, exclude: string[] = [], topic: string | null = null) {
  const { rows } = await database().query<Card>(`
    SELECT ${publicColumns}
    FROM cards c
    JOIN current_card_versions v ON v.card_id = c.id
    ${reactionJoins}
    WHERE c.feed_position IS NOT NULL AND c.id <> ALL ($2::uuid[])
      AND ($3::text IS NULL OR v.topic = $3)
      AND NOT EXISTS (
        SELECT 1 FROM impressions i
        JOIN card_versions seen ON seen.id = i.version_id
        WHERE i.session_id = $1 AND seen.card_id = c.id
      )
    ORDER BY c.feed_position
    LIMIT 3
  `, [sessionId, exclude, topic]);
  return rows.map(present);
}

export async function getSharedCard(slug: string, sessionId: string | null) {
  const { rows } = await database().query<Card>(`
    SELECT ${publicColumns}
    FROM card_versions v
    JOIN cards c ON c.id = v.card_id
    ${reactionJoins}
    WHERE v.slug = $2
  `, [sessionId, slug]);
  return rows[0] ? present(rows[0]) : undefined;
}

export async function getCurrentCard(cardId: string, sessionId: string | null) {
  const { rows } = await database().query<Card>(`
    SELECT ${publicColumns}
    FROM current_card_versions v
    JOIN cards c ON c.id = v.card_id
    ${reactionJoins}
    WHERE c.id = $2
  `, [sessionId, cardId]);
  return rows[0] ? present(rows[0]) : undefined;
}

export async function getTopics() {
  const { rows } = await database().query<TopicSummary>(`
    SELECT v.topic, COUNT(*)::int AS count
    FROM cards c
    JOIN current_card_versions v ON v.card_id = c.id
    WHERE c.feed_position IS NOT NULL
    GROUP BY v.topic
    ORDER BY v.topic
  `);
  return rows.map((topic) => ({ ...topic, count: Number(topic.count) }));
}

export async function getSavedCards(sessionId: string) {
  const { rows } = await database().query<Card>(`
    SELECT ${publicColumns}
    FROM card_reactions saved
    JOIN card_versions v ON v.id = saved.version_id
    JOIN cards c ON c.id = v.card_id
    ${reactionJoins}
    WHERE saved.session_id = $1 AND saved.kind = 'save' AND saved.active
      AND EXISTS (
        SELECT 1 FROM guest_sessions s
        WHERE s.id = $1 AND s.expires_at > now()
      )
    ORDER BY saved.updated_at DESC
  `, [sessionId]);
  return rows.map(present);
}
