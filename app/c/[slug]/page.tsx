import { notFound } from "next/navigation";
import { Feed } from "@/components/feed";
import { createGuestSession } from "@/lib/activity";
import { getSharedCard } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function SharedCardPage({ params }: PageProps<"/c/[slug]">) {
  const { slug } = await params;
  const card = await getSharedCard(slug);
  if (!card) notFound();

  return <Feed firstCard={card} firstSource="share" sessionId={await createGuestSession()} />;
}
