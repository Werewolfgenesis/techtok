import { recordImpression } from "@/lib/activity";
import { activeSession, expiredSession, isUuid, json } from "@/lib/api";
import type { Source } from "@/lib/types";

export async function POST(request: Request) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();

  const body: {
    versionId?: unknown;
    presentation?: unknown;
    source?: Source;
  } | null = await request.json().catch(() => null);
  const { versionId, presentation, source } = body ?? {};

  if (!isUuid(versionId) || typeof presentation !== "number" ||
      !Number.isInteger(presentation) || presentation < 1 || presentation > 2147483647 ||
      (source !== "feed" && source !== "share" && source !== "follow_up")) {
    return json({ error: "Невалидно показване." }, 400);
  }

  const impression = await recordImpression(sessionId, versionId, presentation, source);
  return impression ? json(impression) : json({ error: "Показването не може да се запише." }, 409);
}
