import { recordTopicChoice } from "@/lib/activity";
import { activeSession, expiredSession, json } from "@/lib/api";

export async function POST(request: Request) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();

  const body: { topic?: unknown } | null = await request.json().catch(() => null);
  const topic = body?.topic;
  if (typeof topic !== "string" || topic.length < 1 || topic.length > 80) {
    return json({ error: "Невалидна тема." }, 400);
  }
  const saved = await recordTopicChoice(sessionId, topic);
  return saved ? json({ topic }) : json({ error: "Темата не е намерена." }, 404);
}
