import "server-only";
import { accountSessionId } from "./accounts";
import { hasActiveSession } from "./activity";
import { database } from "./db";
import { currentAuthUser } from "./supabase-server";

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export async function requireAccount() {
  const user = await currentAuthUser();
  if (!user || !isUuid(user.id)) return null;
  const { rows } = await database().query<{ id: string; sessionId: string | null }>(`
    SELECT a.id, s.id AS "sessionId"
    FROM accounts a
    LEFT JOIN guest_sessions s ON s.account_id = a.id AND s.merged_into_account_id IS NULL
    WHERE a.auth_user_id = $1
  `, [user.id]);
  const row = rows[0];
  if (!row) return null;
  return { id: row.id, sessionId: row.sessionId };
}

export async function activeSession(request: Request) {
  const accountSession = await accountSessionId();
  if (accountSession) return accountSession;
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  return isUuid(bearer) && await hasActiveSession(bearer) ? bearer : null;
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function expiredSession() {
  return json({ error: "Гост сесията е изтекла. Презареди страницата." }, 401);
}
