import "server-only";
import { database } from "./db";
import type { Card } from "./types";

const publicColumns = `
  c.id AS "cardId", v.id AS "versionId", v.slug, c.format,
  v.topic, v.title, v.scenario, v.question, v.options,
  v.follow_up_card_id AS "followUpCardId"
`;

export async function getFeed(sessionId: string | null = null, exclude: string[] = []) {
  const { rows } = await database().query<Card>(`
    SELECT ${publicColumns}
    FROM cards c
    JOIN current_card_versions v ON v.card_id = c.id
    WHERE c.feed_position IS NOT NULL AND c.id <> ALL ($2::uuid[])
      AND NOT EXISTS (
        SELECT 1 FROM impressions i
        JOIN card_versions seen ON seen.id = i.version_id
        WHERE i.session_id = $1 AND seen.card_id = c.id
      )
    ORDER BY c.feed_position
    LIMIT 3
  `, [sessionId, exclude]);
  return rows;
}

export async function getSharedCard(slug: string) {
  const { rows } = await database().query<Card>(`
    SELECT ${publicColumns}
    FROM card_versions v JOIN cards c ON c.id = v.card_id
    WHERE v.slug = $1
  `, [slug]);
  return rows[0];
}

export async function getCurrentCard(cardId: string) {
  const { rows } = await database().query<Card>(`
    SELECT ${publicColumns}
    FROM current_card_versions v JOIN cards c ON c.id = v.card_id
    WHERE c.id = $1
  `, [cardId]);
  return rows[0];
}
