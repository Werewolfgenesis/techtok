import { activeSession, expiredSession, isUuid, json } from "@/lib/api";
import { getCurrentCard } from "@/lib/catalog";

export async function GET(request: Request, { params }: RouteContext<"/api/cards/[cardId]">) {
  const { cardId } = await params;
  if (!await activeSession(request)) return expiredSession();
  const card = isUuid(cardId) ? await getCurrentCard(cardId) : undefined;
  return card ? json({ card }) : json({ error: "Картата не е намерена." }, 404);
}
