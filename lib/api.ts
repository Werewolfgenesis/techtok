import "server-only";
import { accountSessionId } from "./accounts";
import { hasActiveSession } from "./activity";

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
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
