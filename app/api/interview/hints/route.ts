import { json } from "@/lib/api";
import { isRole, isTargetLevel } from "@/lib/plans";
import { skillHints } from "@/lib/interview-store";
import { caught, signedIn } from "@/lib/interview-http";

export async function GET(request: Request) {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const url = new URL(request.url);
    const role = url.searchParams.get("role");
    const level = url.searchParams.get("level");
    if (!isRole(role) || !isTargetLevel(level)) return json({ error: "Невалидна комбинация." }, 400);
    return json({ hints: await skillHints(account.sessionId, role, level) });
  } catch (error) {
    return caught(error);
  }
}
