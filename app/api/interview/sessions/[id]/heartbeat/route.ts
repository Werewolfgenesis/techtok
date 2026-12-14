import { isUuid, json } from "@/lib/api";
import { heartbeat } from "@/lib/interview-store";
import { caught, signedIn } from "@/lib/interview-http";

export async function POST(
  _request: Request,
  { params }: RouteContext<"/api/interview/sessions/[id]/heartbeat">,
) {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const { id } = await params;
    if (!isUuid(id)) return json({ error: "Интервюто не е намерено." }, 404);
    return json(await heartbeat(account.id, id));
  } catch (error) {
    return caught(error);
  }
}
