import { isUuid, json } from "@/lib/api";
import { recordEvent } from "@/lib/interview-store";
import { caught, signedIn } from "@/lib/interview-http";

const kinds = new Set(["feedback_seen", "offer_seen"]);

export async function POST(request: Request) {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const body: { kind?: unknown; sessionId?: unknown } | null = await request.json().catch(() => null);
    if (typeof body?.kind !== "string" || !kinds.has(body.kind)) return json({ error: "Невалидно събитие." }, 400);
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : null;
    if (sessionId && !isUuid(sessionId)) return json({ error: "Невалидно интервю." }, 400);
    await recordEvent(account.id, sessionId, body.kind as "feedback_seen" | "offer_seen");
    return json({ ok: true });
  } catch (error) {
    return caught(error);
  }
}
