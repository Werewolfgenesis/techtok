import { hasModelKey } from "../lib/models.ts";
import {
  claimFeedbackJob,
  reclaimStuckFeedback,
  scoreFeedbackJob,
  sweepExpired,
} from "../lib/interview-store.ts";

export async function tick() {
  const finished = await sweepExpired();
  await reclaimStuckFeedback();
  if (!hasModelKey()) return finished ? "worked" as const : "paused" as const;
  const job = await claimFeedbackJob();
  if (!job) return finished ? "worked" as const : "idle" as const;
  const result = await scoreFeedbackJob(job.sessionId, job.attempt);
  if (result === "retry") return "retry" as const;
  if (result === "done") console.log(`Interview feedback ready for ${job.sessionId}.`);
  return "worked" as const;
}
