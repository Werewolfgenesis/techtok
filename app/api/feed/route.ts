import { activeSession, expiredSession, isUuid, json } from "@/lib/api";
import { getFeed } from "@/lib/catalog";

export async function GET(request: Request) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();

  const url = new URL(request.url);
  const exclude = url.searchParams.getAll("exclude");
  const topic = url.searchParams.get("topic");
  const replay = url.searchParams.get("replay") === "1";
  if (exclude.some((id) => !isUuid(id))) {
    return json({ error: "Невалиден идентификатор на карта." }, 400);
  }
  if (topic !== null && (topic.length < 1 || topic.length > 80)) {
    return json({ error: "Невалидна тема." }, 400);
  }
  return json(await getFeed(sessionId, exclude, topic, replay));
}
