import { notFound } from "next/navigation";
import { Feed } from "@/components/feed";
import { nextPresentation, resolveGuestSession } from "@/lib/activity";
import { getSharedCard, getTopics } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function SharedCardPage({ params }: PageProps<"/c/[slug]">) {
  const { slug } = await params;
  const sessionId = await resolveGuestSession();
  const [card, topics] = await Promise.all([getSharedCard(slug, sessionId), getTopics()]);
  if (!card) notFound();

  return (
    <Feed
      firstCard={card}
      firstSource="share"
      sessionId={sessionId}
      initialTopics={topics}
      initialPresentation={await nextPresentation(sessionId)}
    />
  );
}
