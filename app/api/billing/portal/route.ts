import { json } from "@/lib/api";
import { startPortal } from "@/lib/billing";
import { caught, signedIn } from "@/lib/interview-http";

export async function POST() {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const url = await startPortal(account.id);
    if (!url) return json({ error: "Няма абонамент за управление." }, 404);
    return json({ url });
  } catch (error) {
    return caught(error);
  }
}
