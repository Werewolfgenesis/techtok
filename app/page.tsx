import { Feed } from "@/components/feed";
import { nextPresentation, resolveGuestSession } from "@/lib/activity";
import { getFeed, getTopics } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const { new: fresh } = await searchParams;
  const sessionId = await resolveGuestSession(fresh === "1");
  const [cards, topics] = await Promise.all([getFeed(sessionId), getTopics()]);
  const firstCard = cards[0];
  if (!firstCard) {
    return <main className="empty-page"><h1>Лентата още е празна</h1><p>Провери отново по-късно.</p></main>;
  }

  return (
    <Feed
      firstCard={firstCard}
      firstSource="feed"
      sessionId={sessionId}
      initialTopics={topics}
      initialPresentation={await nextPresentation(sessionId)}
    />
  );
}
