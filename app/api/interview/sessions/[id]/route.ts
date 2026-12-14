import { isUuid, json } from "@/lib/api";
import { loadSessionView } from "@/lib/interview-store";
import { caught, signedIn } from "@/lib/interview-http";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/interview/sessions/[id]">,
) {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const { id } = await params;
    if (!isUuid(id)) return json({ error: "Интервюто не е намерено." }, 404);
    const session = await loadSessionView(account.id, id);
    return session ? json(session) : json({ error: "Интервюто не е намерено." }, 404);
  } catch (error) {
    return caught(error);
  }
}
