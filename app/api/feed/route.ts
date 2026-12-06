import { activeSession, expiredSession, isUuid, json } from "@/lib/api";
import { getFeed } from "@/lib/catalog";

export async function GET(request: Request) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();

  const exclude = new URL(request.url).searchParams.getAll("exclude");
  if (exclude.some((id) => !isUuid(id))) {
    return json({ error: "Невалиден идентификатор на карта." }, 400);
  }
  return json({ cards: await getFeed(sessionId, exclude) });
}
