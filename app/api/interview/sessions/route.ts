import { json } from "@/lib/api";
import { isRole, isTargetLevel } from "@/lib/plans";
import { loadHistory, startSession } from "@/lib/interview-store";
import { caught, signedIn } from "@/lib/interview-http";

export async function GET() {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    return json({ sessions: await loadHistory(account.id) });
  } catch (error) {
    return caught(error);
  }
}

export async function POST(request: Request) {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const body: { role?: unknown; level?: unknown; durationMinutes?: unknown } | null = await request.json().catch(() => null);
    const duration = body?.durationMinutes;
    if (!isRole(body?.role) || !isTargetLevel(body?.level) || typeof duration !== "number" || !Number.isInteger(duration)) {
      return json({ error: "Избери роля, ниво и продължителност." }, 400);
    }
    const session = await startSession(account.id, { role: body.role, level: body.level, durationMinutes: duration });
    return json(session, session.existing ? 200 : 201);
  } catch (error) {
    return caught(error);
  }
}
