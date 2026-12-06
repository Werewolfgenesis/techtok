import { toggleReaction } from "@/lib/activity";
import { activeSession, expiredSession, isUuid, json } from "@/lib/api";
import type { ReactionKind } from "@/lib/types";

export async function POST(request: Request) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();

  const body: { versionId?: unknown; kind?: unknown; active?: unknown } | null = await request.json().catch(() => null);
  const { versionId, kind, active } = body ?? {};
  if (!isUuid(versionId) || (kind !== "like" && kind !== "save") || typeof active !== "boolean") {
    return json({ error: "Невалидна реакция." }, 400);
  }

  const result = await toggleReaction(sessionId, versionId, kind as ReactionKind, active);
  return result ? json(result) : json({ error: "Реакцията не може да се запише." }, 409);
}
