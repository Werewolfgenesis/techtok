import { json } from "@/lib/api";
import { changePlan } from "@/lib/billing";
import { caught, signedIn } from "@/lib/interview-http";

export async function POST(request: Request) {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const body: { plan?: unknown; confirm?: unknown } | null = await request.json().catch(() => null);
    if (body?.plan !== "mid" && body?.plan !== "senior") return json({ error: "Избери Mid или Senior." }, 400);
    const result = await changePlan(account.id, body.plan, body.confirm === true);
    if ("error" in result) return json({ error: result.error }, 400);
    return json(result);
  } catch (error) {
    return caught(error);
  }
}
