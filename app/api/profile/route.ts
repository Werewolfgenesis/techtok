import { activeSession, expiredSession, json } from "@/lib/api";
import { getReactionCards } from "@/lib/catalog";
import { loadSkills, loadStats } from "@/lib/profile";
import { overallLevel, topicLevels } from "@/lib/selection";

export async function GET(request: Request) {
  const sessionId = await activeSession(request);
  if (!sessionId) return expiredSession();
  const [saved, liked, skills, stats] = await Promise.all([
    getReactionCards(sessionId, "save"),
    getReactionCards(sessionId, "like"),
    loadSkills(sessionId),
    loadStats(sessionId),
  ]);
  return json({
    saved,
    liked,
    levels: {
      overall: overallLevel(skills),
      topics: topicLevels(skills, stats.byTopic),
    },
    stats: {
      answered: stats.answered,
      correct: stats.correct,
      streak: stats.streak,
      bestStreak: stats.bestStreak,
      byDifficulty: stats.byDifficulty,
    },
  });
}
