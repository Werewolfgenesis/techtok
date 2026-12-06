import { recordShare } from "@/lib/activity";
import { activeSession, expiredSession, isUuid, json } from "@/lib/api";

export async function POST(request: Request) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();

  const body: { versionId?: unknown } | null = await request.json().catch(() => null);
  if (!isUuid(body?.versionId)) return json({ error: "Невалидна карта." }, 400);
  const saved = await recordShare(sessionId, body.versionId);
  return saved ? json({ ok: true }) : json({ error: "Споделянето не може да се запише." }, 404);
}
