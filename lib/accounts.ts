import "server-only";
import { cookies } from "next/headers";
import type { User } from "@supabase/supabase-js";
import type { PoolClient } from "pg";
import { database } from "./db";
import { replayAnswerSkill, resolveGuestSession } from "./activity";
import { guestSessionCookie, guestSessionMaxAge } from "./guest-session";
import { currentAuthUser } from "./supabase-server";
import type { AccountProfile } from "./types";

function isUuid(value: string | undefined): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function httpUrl(value: unknown) {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

type AccountRow = {
  id: string;
  displayName: string | null;
  avatarUrl: string | null;
  email: string | null;
};

async function withTransaction<T>(run: (client: PoolClient) => Promise<T>) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function ensureAccountSession(client: PoolClient, accountId: string) {
  const { rows } = await client.query<{ id: string }>(`
    INSERT INTO guest_sessions (account_id, expires_at)
    VALUES ($1, 'infinity')
    ON CONFLICT (account_id) WHERE account_id IS NOT NULL AND merged_into_account_id IS NULL
    DO UPDATE SET expires_at = 'infinity'
    RETURNING id
  `, [accountId]);
  return rows[0].id;
}

export async function upsertAccount(user: User) {
  if (!isUuid(user.id)) throw new Error("Invalid auth user.");
  const meta = user.user_metadata ?? {};
  const email = text(user.email);
  const displayName = text(meta.full_name) ?? text(meta.name) ?? email;
  const avatarUrl = httpUrl(meta.avatar_url) ?? httpUrl(meta.picture);

  return withTransaction(async (client) => {
    const { rows } = await client.query<AccountRow>(`
      INSERT INTO accounts (auth_user_id, email, display_name, avatar_url)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (auth_user_id) DO UPDATE SET
        email = EXCLUDED.email,
        display_name = EXCLUDED.display_name,
        avatar_url = EXCLUDED.avatar_url
      RETURNING id, display_name AS "displayName", avatar_url AS "avatarUrl", email
    `, [user.id, email, displayName, avatarUrl]);
    const account = rows[0];
    const sessionId = await ensureAccountSession(client, account.id);
    return { ...account, sessionId };
  });
}

export async function establishAccount(user: User) {
  const account = await upsertAccount(user);
  const guestId = (await cookies()).get(guestSessionCookie)?.value;
  if (isUuid(guestId)) await mergeGuestIntoAccount(guestId, account.id);
  (await cookies()).set(guestSessionCookie, account.sessionId, {
    path: "/",
    maxAge: guestSessionMaxAge,
    sameSite: "lax",
    httpOnly: false,
  });
  return account;
}

export async function accountSessionId() {
  const user = await currentAuthUser();
  if (!user || !isUuid(user.id)) return null;
  const { rows } = await database().query<{ id: string }>(`
    SELECT s.id
    FROM accounts a
    JOIN guest_sessions s ON s.account_id = a.id AND s.merged_into_account_id IS NULL
    WHERE a.auth_user_id = $1
  `, [user.id]);
  return rows[0]?.id ?? null;
}

export async function resolveViewer(forceNew = false) {
  const user = await currentAuthUser();
  if (user) {
    const account = await upsertAccount(user);
    const profile: AccountProfile = {
      displayName: account.displayName,
      avatarUrl: account.avatarUrl,
      email: account.email,
    };
    return { sessionId: account.sessionId, account: profile };
  }
  return { sessionId: await resolveGuestSession(forceNew), account: null };
}

const copyImpressions = `
  WITH picked AS (
    SELECT DISTINCT ON (v.card_id)
      i.id AS old_id, i.version_id, i.source, i.seen_at
    FROM impressions i
    JOIN card_versions v ON v.id = i.version_id
    LEFT JOIN responses r ON r.impression_id = i.id
    WHERE i.session_id = $2
      AND NOT EXISTS (
        SELECT 1
        FROM impressions ai
        JOIN card_versions av ON av.id = ai.version_id
        WHERE ai.session_id = $1 AND av.card_id = v.card_id
      )
    ORDER BY v.card_id, (r.kind = 'answer') DESC NULLS LAST, i.seen_at, i.id
  ), ranked AS (
    SELECT picked.*, row_number() OVER (ORDER BY seen_at, old_id) AS rn
    FROM picked
  ), base AS (
    SELECT COALESCE(MAX(presentation), 0) AS max_p
    FROM impressions
    WHERE session_id = $1
  ), inserted AS (
    INSERT INTO impressions (session_id, version_id, presentation, source, seen_at)
    SELECT $1, version_id, ((SELECT max_p FROM base) + rn)::int, source, seen_at
    FROM ranked
    RETURNING id, presentation
  )
  SELECT inserted.id AS "newId", ranked.old_id AS "oldId"
  FROM ranked
  JOIN inserted ON inserted.presentation = ((SELECT max_p FROM base) + ranked.rn)::int
`;

const copyReactions = `
  INSERT INTO card_reactions (session_id, version_id, kind, active, updated_at)
  SELECT $1, picked.version_id, picked.kind, picked.active, picked.updated_at
  FROM (
    SELECT DISTINCT ON (v.card_id, r.kind)
      r.version_id, r.kind, r.active, r.updated_at
    FROM card_reactions r
    JOIN card_versions v ON v.id = r.version_id
    WHERE r.session_id = $2
      AND NOT EXISTS (
        SELECT 1
        FROM card_reactions ar
        JOIN card_versions av ON av.id = ar.version_id
        WHERE ar.session_id = $1 AND ar.kind = r.kind AND av.card_id = v.card_id
      )
    ORDER BY v.card_id, r.kind, r.updated_at DESC
  ) picked
  ON CONFLICT (session_id, version_id, kind) DO NOTHING
`;

export async function mergeGuestIntoAccount(guestSessionId: string, accountId: string) {
  if (!isUuid(guestSessionId) || !isUuid(accountId)) return;
  await withTransaction(async (client) => {
    const { rows } = await client.query<{
      id: string;
      account_id: string | null;
      merged_into_account_id: string | null;
    }>(`
      SELECT id, account_id, merged_into_account_id
      FROM guest_sessions
      WHERE id = $1
      FOR UPDATE
    `, [guestSessionId]);
    const guest = rows[0];
    if (!guest || guest.account_id || guest.merged_into_account_id) return;

    const canonical = await ensureAccountSession(client, accountId);
    if (canonical === guest.id) return;

    const { rows: copied } = await client.query<{ newId: string; oldId: string }>(copyImpressions, [canonical, guest.id]);
    if (copied.length) {
      await client.query(`
        INSERT INTO responses (impression_id, kind, selected_option, is_correct, responded_at)
        SELECT map.new_id, r.kind, r.selected_option, r.is_correct, r.responded_at
        FROM responses r
        JOIN unnest($1::uuid[], $2::uuid[]) AS map(old_id, new_id) ON map.old_id = r.impression_id
      `, [copied.map((row) => row.oldId), copied.map((row) => row.newId)]);
      await replayAnswerSkill(client, canonical, copied.map((row) => row.newId));
    }
    await client.query(copyReactions, [canonical, guest.id]);
    await client.query(`
      INSERT INTO topic_choices (session_id, topic, chosen_on)
      SELECT $1, topic, chosen_on
      FROM topic_choices
      WHERE session_id = $2
      ON CONFLICT (session_id, topic, chosen_on) DO NOTHING
    `, [canonical, guest.id]);
    await client.query(`
      INSERT INTO shares (session_id, version_id, shared_at)
      SELECT $1, s.version_id, s.shared_at
      FROM shares s
      WHERE s.session_id = $2
        AND NOT EXISTS (
          SELECT 1 FROM shares existing
          WHERE existing.session_id = $1 AND existing.version_id = s.version_id
        )
    `, [canonical, guest.id]);
    await client.query(`
      UPDATE guest_sessions
      SET merged_into_account_id = $2,
          merged_at = now(),
          expires_at = started_at + interval '1 millisecond'
      WHERE id = $1
    `, [guest.id, accountId]);
  });
}
