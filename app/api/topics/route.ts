import { activeSession, expiredSession, json } from "@/lib/api";
import { getTopics } from "@/lib/catalog";

export async function GET(request: Request) {
  if (!await activeSession(request)) return expiredSession();
  return json({ topics: await getTopics() });
}
