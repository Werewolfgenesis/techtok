import { json } from "@/lib/api";
import { loadEntitlement } from "@/lib/interview-store";
import { caught, signedIn } from "@/lib/interview-http";

export async function GET() {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    return json(await loadEntitlement(account.id));
  } catch (error) {
    return caught(error);
  }
}
