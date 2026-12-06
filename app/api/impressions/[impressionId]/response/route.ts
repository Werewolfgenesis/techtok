import { respond } from "@/lib/activity";
import { activeSession, expiredSession, isUuid, json } from "@/lib/api";

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/impressions/[impressionId]/response">,
) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();

  const { impressionId } = await params;
  const body: { kind?: unknown; option?: unknown } | null = await request.json().catch(() => null);
  const { kind, option } = body ?? {};
  if (!isUuid(impressionId) || (kind !== "reveal" && kind !== "answer")) {
    return json({ error: "Невалидна заявка за отговор." }, 400);
  }
  if (kind === "answer" && (typeof option !== "number" || !Number.isInteger(option) || option < 1 || option > 6)) {
    return json({ error: "Невалидна опция." }, 400);
  }

  const feedback = await respond(
    sessionId,
    impressionId,
    kind === "answer" ? { kind, option: option as number } : { kind },
  );
  return feedback ? json(feedback) : json({ error: "Показването или опцията не са намерени." }, 404);
}
