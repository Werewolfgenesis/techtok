import { isUuid, json } from "@/lib/api";
import { resumeSession } from "@/lib/interview-store";
import { caught, signedIn } from "@/lib/interview-http";

export async function POST(
  _request: Request,
  { params }: RouteContext<"/api/interview/sessions/[id]/resume">,
) {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const { id } = await params;
    if (!isUuid(id)) return json({ error: "Интервюто не е намерено." }, 404);
    await resumeSession(account.id, id);
    return json({ ok: true });
  } catch (error) {
    return caught(error);
  }
}
