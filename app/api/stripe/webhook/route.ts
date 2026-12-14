import { json } from "@/lib/api";
import { receiveStripeEvent } from "@/lib/billing";

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  try {
    const ok = await receiveStripeEvent(await request.text(), signature);
    if (!ok) return json({ error: "Липсва подпис." }, 400);
    return json({ received: true });
  } catch (error) {
    console.error(error);
    const signatureFailed = error instanceof Error && error.name === "StripeSignatureVerificationError";
    return json({ error: "Събитието не е прието." }, signatureFailed || !signature ? 400 : 500);
  }
}
