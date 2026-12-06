import { activeSession, expiredSession, json } from "@/lib/api";
import { getSavedCards } from "@/lib/catalog";

export async function GET(request: Request) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();
  return json({ cards: await getSavedCards(sessionId) });
}
