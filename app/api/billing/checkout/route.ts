import { json } from "@/lib/api";
import { database } from "@/lib/db";
import { startCheckout } from "@/lib/billing";
import { caught, signedIn } from "@/lib/interview-http";

export async function POST(request: Request) {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const body: { plan?: unknown } | null = await request.json().catch(() => null);
    if (body?.plan !== "mid" && body?.plan !== "senior") return json({ error: "Избери Mid или Senior." }, 400);
    const { rows } = await database().query<{ email: string | null }>(`SELECT email FROM accounts WHERE id = $1`, [account.id]);
    const result = await startCheckout(account.id, body.plan, rows[0]?.email ?? null);
    return json(result);
  } catch (error) {
    return caught(error);
  }
}
