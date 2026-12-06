import { activeSession, expiredSession, json } from "@/lib/api";
import { getReactionCards } from "@/lib/catalog";

export async function GET(request: Request) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();
  const [saved, liked] = await Promise.all([
    getReactionCards(sessionId, "save"),
    getReactionCards(sessionId, "like"),
  ]);
  return json({ saved, liked });
}
