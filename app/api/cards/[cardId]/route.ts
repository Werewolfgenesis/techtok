import { activeSession, expiredSession, isUuid, json } from "@/lib/api";
import { getCurrentCard } from "@/lib/catalog";

export async function GET(request: Request, { params }: RouteContext<"/api/cards/[cardId]">) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();
  const { cardId } = await params;
  const card = isUuid(cardId) ? await getCurrentCard(cardId, sessionId) : undefined;
  return card ? json({ card }) : json({ error: "Картата не е намерена." }, 404);
}
