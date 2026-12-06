import { Feed } from "@/components/feed";
import { createGuestSession } from "@/lib/activity";
import { getFeed } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [firstCard] = await getFeed();
  if (!firstCard) {
    return <main className="empty-page"><h1>Лентата още е празна</h1><p>Провери отново по-късно.</p></main>;
  }

  return <Feed firstCard={firstCard} firstSource="feed" sessionId={await createGuestSession()} />;
}
