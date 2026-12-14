import { database } from "../lib/pool.ts";
import { AI_RATES_EUR, FEE_ASSUMPTIONS, netRevenueEur, PLAN_PRICE_EUR } from "../lib/plans.ts";

const db = database();
const { rows } = await db.query<{
  duration_s: number;
  voice: boolean;
  cost: string;
  transcribe: string;
  turns: string;
  feedback: string;
}>(`
  SELECT s.duration_s,
    EXISTS (
      SELECT 1 FROM interview_turns t
      WHERE t.session_id = s.id AND t.input = 'voice' AND t.status = 'accepted'
    ) AS voice,
    COALESCE(SUM(u.cost_eur), 0)::text AS cost,
    COALESCE(SUM(u.cost_eur) FILTER (WHERE u.operation = 'transcribe'), 0)::text AS transcribe,
    COALESCE(SUM(u.cost_eur) FILTER (WHERE u.operation = 'turn'), 0)::text AS turns,
    COALESCE(SUM(u.cost_eur) FILTER (WHERE u.operation = 'feedback'), 0)::text AS feedback
  FROM interview_sessions s
  LEFT JOIN ai_usage u ON u.session_id = s.id
  GROUP BY s.id
`);

const buckets = new Map<string, { count: number; cost: number; transcribe: number; turns: number; feedback: number }>();
for (const row of rows) {
  const minutes = Number(row.duration_s) / 60;
  if (![5, 20, 45].includes(minutes)) continue;
  const key = `${minutes} мин ${row.voice ? "глас" : "текст"}`;
  const bucket = buckets.get(key) ?? { count: 0, cost: 0, transcribe: 0, turns: 0, feedback: 0 };
  bucket.count += 1;
  bucket.cost += Number(row.cost);
  bucket.transcribe += Number(row.transcribe);
  bucket.turns += Number(row.turns);
  bucket.feedback += Number(row.feedback);
  buckets.set(key, bucket);
}

console.log(`Ставки: вход €${AI_RATES_EUR.inputPerMillion}/1M, изход €${AI_RATES_EUR.outputPerMillion}/1M.`);
console.log(`Нетен приход след ${(FEE_ASSUMPTIONS.vatRate * 100).toFixed(0)}% ДДС и карта ${FEE_ASSUMPTIONS.stripePercent * 100}% + €${FEE_ASSUMPTIONS.stripeFixedEur}: Mid €${netRevenueEur(PLAN_PRICE_EUR.mid)}, Senior €${netRevenueEur(PLAN_PRICE_EUR.senior)}.`);
if (!buckets.size) {
  console.log("Няма измерени 5-, 20- или 45-минутни сесии още. Пусни интервюта и повтори скрипта, преди да заключиш цените.");
} else {
  for (const [label, bucket] of buckets) {
    const average = bucket.cost / bucket.count;
    console.log(`${label}: ${bucket.count} сесии, средно €${average.toFixed(4)} (транскрипция €${(bucket.transcribe / bucket.count).toFixed(4)}, въпроси €${(bucket.turns / bucket.count).toFixed(4)}, оценка €${(bucket.feedback / bucket.count).toFixed(4)}).`);
  }
}

await db.end();
