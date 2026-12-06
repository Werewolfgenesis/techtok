import "server-only";
import { database } from "./db";
import type { CardAction, Feedback, Source } from "./types";

export async function createGuestSession() {
  const { rows } = await database().query<{ id: string }>(
    "INSERT INTO guest_sessions DEFAULT VALUES RETURNING id",
  );
  return rows[0].id;
}

export async function hasActiveSession(sessionId: string) {
  const { rowCount } = await database().query(
    "SELECT 1 FROM guest_sessions WHERE id = $1 AND expires_at > now()",
    [sessionId],
  );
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
  return rows[0];
}

export async function respond(sessionId: string, impressionId: string, action: CardAction) {
  const { rows } = await database().query<Feedback>(`
    WITH target AS (
      SELECT i.id, v.correct_option, v.options, v.explanation
      FROM impressions i
      JOIN guest_sessions s ON s.id = i.session_id
      JOIN card_versions v ON v.id = i.version_id
      WHERE i.id = $2 AND s.id = $1 AND s.expires_at > now()
    ), stored AS (
      INSERT INTO responses (impression_id, kind, selected_option, is_correct)
      SELECT id, $3, $4::smallint, $4::smallint = correct_option
      FROM target
      WHERE $3 = 'reveal' OR $4::smallint BETWEEN 1 AND cardinality(options)
      ON CONFLICT (impression_id) DO UPDATE SET impression_id = EXCLUDED.impression_id
      RETURNING impression_id, kind, selected_option, is_correct
    )
    SELECT stored.kind, stored.selected_option AS "selectedOption", stored.is_correct AS "isCorrect",
           target.correct_option AS "correctOption", target.explanation
    FROM stored JOIN target ON target.id = stored.impression_id
  `, [sessionId, impressionId, action.kind, action.kind === "answer" ? action.option : null]);
  return rows[0];
}
