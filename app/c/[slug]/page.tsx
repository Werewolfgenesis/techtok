import { notFound } from "next/navigation";
import { Feed } from "@/components/feed";
import { resolveViewer } from "@/lib/accounts";
import { nextPresentation } from "@/lib/activity";
import { authFlags } from "@/lib/auth-config";
import { getSharedCard, getTopics } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function SharedCardPage({ params, searchParams }: PageProps<"/c/[slug]">) {
  const { slug } = await params;
  const { auth } = await searchParams;
  const { sessionId, account } = await resolveViewer();
  const [card, topics] = await Promise.all([getSharedCard(slug, sessionId), getTopics()]);
  if (!card) notFound();

  return (
    <Feed
      firstCard={card}
      firstSource="share"
      sessionId={sessionId}
      account={account}
      initialTopics={topics}
      initialPresentation={await nextPresentation(sessionId)}
      authError={auth === "error"}
      {...authFlags()}
    />
  );
}
