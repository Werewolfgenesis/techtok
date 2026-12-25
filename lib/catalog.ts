import "server-only";
import { database } from "./db";
import { loadCandidates, loadFeedContext, loadQueued } from "./profile";
import { selectFeed } from "./selection";
import { followUpCardId } from "./follow-up";
import type { Card, FeedPage, ReactionKind, TopicSummary } from "./types";

const publicColumns = `
  c.id AS "cardId", v.id AS "versionId", v.slug, c.format,
  v.topic, v.title, v.scenario, v.question, v.options,
  ${followUpCardId} AS "followUpCardId",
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

export async function getFeed(
  sessionId: string | null,
  exclude: string[] = [],
  topic: string | null = null,
  replay = false,
): Promise<FeedPage> {
  const [candidates, context, queued] = await Promise.all([
    loadCandidates(sessionId, exclude, replay),
    loadFeedContext(sessionId),
    loadQueued(exclude),
  ]);
  const selected = selectFeed({
    sessionId: sessionId ?? "anonymous",
    candidates,
    exclude,
    queued,
    topic,
    ...context,
  });
  if (!selected.versionIds.length) return { cards: [], suggestion: selected.suggestion };
  const loaded = await loadCards(sessionId, selected.versionIds);
  const order = new Map(selected.versionIds.map((id, index) => [id, index]));
  loaded.sort((a, b) => (order.get(a.versionId) ?? 0) - (order.get(b.versionId) ?? 0));
  return { cards: loaded, suggestion: null };
}

async function loadCards(sessionId: string | null, versionIds: string[]) {
  const { rows } = await database().query<Card>(`
    SELECT ${publicColumns}
    FROM card_versions v
    JOIN cards c ON c.id = v.card_id
    ${reactionJoins}
    WHERE v.id = ANY($2::uuid[])
  `, [sessionId, versionIds]);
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
    ORDER BY v.variant
    LIMIT 1
  `, [sessionId, cardId]);
  return rows[0] ? present(rows[0]) : undefined;
}

export async function getTopics() {
  const { rows } = await database().query<TopicSummary>(`
    SELECT v.topic, COUNT(DISTINCT c.id)::int AS count
    FROM cards c
    JOIN current_card_versions v ON v.card_id = c.id
    WHERE c.feed_position IS NOT NULL
    GROUP BY v.topic
    ORDER BY v.topic
  `);
  return rows.map((topic) => ({ ...topic, count: Number(topic.count) }));
}

export async function getReactionCards(sessionId: string, kind: ReactionKind) {
  const { rows } = await database().query<Card>(`
    SELECT ${publicColumns}
    FROM card_reactions picked
    JOIN card_versions v ON v.id = picked.version_id
    JOIN cards c ON c.id = v.card_id
    ${reactionJoins}
    WHERE picked.session_id = $1 AND picked.kind = $2 AND picked.active
      AND EXISTS (
        SELECT 1 FROM guest_sessions s
        WHERE s.id = $1 AND s.expires_at > now()
      )
    ORDER BY picked.updated_at DESC
  `, [sessionId, kind]);
  return rows.map(present);
}

export function getSavedCards(sessionId: string) {
  return getReactionCards(sessionId, "save");
}
