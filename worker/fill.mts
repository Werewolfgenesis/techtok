import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  embeddingDocument,
  FILL_POLL_MS,
  gapMatches,
  NEAR_COSINE,
  publishShape,
  readOption,
  readVerdict,
  resolveRelation,
  validateCandidate,
  type CardCandidate,
  type StructuredCard,
} from "../lib/fill.ts";
import {
  claimFillRequest,
  enqueueExhaustionRequests,
  enqueueFillRequests,
  loadFamily,
  loadNearest,
  publishFill,
  questionCardIds,
  reclaimStale,
  saveRequest,
  type FillJob,
  type NeighborCard,
  type Sql,
} from "../lib/fill-store.ts";
import { completeJson, embedText, hasModelKey, modelNames, ModelRequestError } from "../lib/models.ts";
import { database } from "../lib/pool.ts";

export async function tick() {
  const db = database();
  await reclaimStale(db);
  await enqueueFillRequests(db);
  await enqueueExhaustionRequests(db);
  if (!hasModelKey()) return "paused" as const;
  const job = await claimFillRequest(db);
  if (!job) return "idle" as const;
  try {
    await processJob(db, job);
  } catch (error) {
    if (error instanceof ModelRequestError && error.retryable) {
      await saveRequest(db, job.id, { status: "queued", review: { notes: error.message } });
      return "retry" as const;
    }
    await saveRequest(db, job.id, {
      status: "needs_review",
      review: { notes: error instanceof Error ? error.message : "Грешка при обработка." },
    });
  }
  return "worked" as const;
}

async function processJob(db: Sql, job: FillJob) {
  const family = await loadFamily(db, job.principle);
  let notes = "";
  let last: CardCandidate | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await saveRequest(db, job.id, {
      status: attempt === 0 ? "generating" : "revising",
      attempt,
      candidate: last ?? undefined,
    });
    const raw = await completeJson(
      modelNames().generator,
      attempt === 0 ? generatorPrompt(job, family) : revisionPrompt(job, family, last, notes),
      attempt === 0 ? 0.7 : 0.4,
    );
    const parsed = validateCandidate(raw);
    if ("error" in parsed) {
      notes = parsed.error;
      if (attempt === 1) return hold(db, job.id, last, notes);
      continue;
    }
    const gapError = gapMatches(parsed.card, job);
    if (gapError) {
      notes = gapError;
      last = parsed.card;
      if (attempt === 1) return hold(db, job.id, last, notes);
      continue;
    }
    last = parsed.card;
    const owners = await questionCardIds(db, last.question);
    const embedding = await embedText(embeddingDocument(last));
    const nearestRows = await loadNearest(db, embedding);
    const nearest = nearestRows.find((card) => card.cosine !== null && card.cosine >= NEAR_COSINE) ?? null;
    const relation = resolveRelation({
      candidate: toStructured(last),
      family: family.map(toStructured),
      nearest: nearest ? toStructured(nearest) : null,
    });
    const copied = owners.some((id) => id !== job.sourceCardId && id !== relation.cardId);
    const shape = copied ? "reject" : publishShape(job.needKind, relation.relation);
    if (shape === "reject") {
      notes = "Кандидатът повтаря съществуваща карта. Смени ситуацията или ключовото условие.";
      if (attempt === 1) {
        await saveRequest(db, job.id, { status: "rejected", candidate: last, review: { notes, relation: relation.relation } });
        return;
      }
      continue;
    }
    await saveRequest(db, job.id, { status: "reviewing", attempt, candidate: last });
    const blind = readOption(await completeJson(modelNames().reviewer, blindPrompt(last), 0));
    const critique = readVerdict(await completeJson(modelNames().reviewer, critiquePrompt(last, blind, nearest), 0));
    const review = { blind, verdict: critique?.verdict ?? null, notes: critique?.notes ?? "", relation: relation.relation };
    if (!critique) {
      notes = "Проверяващият не върна валидно ревю.";
      if (attempt === 1) return hold(db, job.id, last, notes);
      continue;
    }
    if (critique.verdict === "dispute") return hold(db, job.id, last, critique.notes || "Спорно решение.", review);
    const agrees = blind === last.correctOption && critique.verdict === "approve";
    if (agrees) {
      await publishInTransaction(job, last, shape, relation.cardId, embedding, review);
      console.log(`Published ${shape} for ${job.topic} / ${job.needKind}.`);
      return;
    }
    notes = critique.verdict === "revise"
      ? (critique.notes || "Кандидатът има поправим проблем.")
      : "Проверяващият не избра обявения верен отговор.";
    if (attempt === 1) return hold(db, job.id, last, notes, review);
  }
}

async function publishInTransaction(
  job: FillJob,
  card: CardCandidate,
  shape: "variant" | "follow_up" | "feed_card",
  neighborCardId: string | null,
  embedding: number[],
  review: unknown,
) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    await publishFill(client, {
      requestId: job.id,
      shape,
      neighborCardId,
      sourceCardId: job.sourceCardId,
      card,
      embedding,
      review,
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function hold(db: Sql, id: string, candidate: CardCandidate | null, notes: string, review?: unknown) {
  await saveRequest(db, id, {
    status: "needs_review",
    candidate: candidate ?? undefined,
    review: review ?? { notes },
  });
}

function generatorPrompt(job: FillJob, family: NeighborCard[]) {
  return [
    "Напиши една нова карта за TechTok на български.",
    "Един въпрос, един защитим верен отговор, обяснение в едно-две изречения.",
    `Формат: ${job.format === "case" ? "case (бизнес казус със ситуация)" : "question (кратък технически въпрос, situation null)"}.`,
    `Тема: ${job.topic}.`,
    `Принцип, който трябва да остане същият: ${job.principle}.`,
    `Трудност: ${job.difficulty}.`,
    job.needKind === "deeper"
      ? "Това е продължение „А ако…?“: промени ключово условие така, че верният извод да се промени."
      : "Това е нов контекст за същия принцип: решението се разпознава в друга ситуация, без да се сменя изводът само заради преформулиране.",
    "Не копирай съществуващ въпрос. Опциите са сходни по стил. Грешните са правдоподобни.",
    "Върни само JSON с полета: format, slug (латиница и тирета), topic, title, scenario, question, options, correctOption (1-based), explanation, principle, testedDecision, keyConditions, wrongIntuition, difficulty.",
    "Близки карти:",
    family.map(describe).join("\n\n") || "Няма.",
  ].join("\n");
}

function revisionPrompt(job: FillJob, family: NeighborCard[], previous: CardCandidate | null, notes: string) {
  return [
    generatorPrompt(job, family),
    "Предишният кандидат не мина проверката.",
    `Забележка: ${notes}`,
    previous ? `Предишен JSON:\n${JSON.stringify(previous)}` : "",
    "Върни поправен JSON със същите полета.",
  ].filter(Boolean).join("\n\n");
}

function blindPrompt(card: CardCandidate) {
  const situation = card.scenario ? `Ситуация: ${card.scenario}\n` : "";
  const options = card.options.map((option, index) => `${index + 1}. ${option}`).join("\n");
  return [
    "Реши задачата само по условието и опциите. Не обяснявай.",
    "Върни JSON {\"option\": <номер от 1>} с единствения защитим отговор.",
    `${situation}Въпрос: ${card.question}`,
    options,
  ].join("\n");
}

function critiquePrompt(card: CardCandidate, blind: number | null, nearest: NeighborCard | null) {
  return [
    "Провери карта за TechTok. Първо си отговорил само по условието.",
    `Твоят избор: ${blind ?? "няма"}. Очакван отговор: ${card.correctOption}.`,
    `Обяснение на автора: ${card.explanation}`,
    `Принцип: ${card.principle}`,
    `Проверявано решение: ${card.testedDecision}`,
    `Ключови условия: ${card.keyConditions.join("; ")}`,
    nearest ? `Най-близка карта: ${nearest.question} / ${nearest.testedDecision}` : "Няма близо embedding.",
    "Одобри само ако има точно един защитим отговор, условието стига за избора и близостта до стара карта е оправдана.",
    "Върни JSON {\"verdict\":\"approve\"|\"revise\"|\"dispute\",\"notes\":\"...\"}.",
    "revise е поправим проблем. dispute е спорна вярна теза или неоправдано копие.",
  ].join("\n");
}

function describe(card: NeighborCard) {
  return [
    `Въпрос: ${card.question}`,
    `Решение: ${card.testedDecision}`,
    `Условия: ${card.keyConditions.join("; ")}`,
  ].join("\n");
}

function toStructured(card: NeighborCard | CardCandidate): StructuredCard {
  return {
    cardId: "cardId" in card ? card.cardId : "candidate",
    principle: card.principle,
    testedDecision: card.testedDecision,
    keyConditions: card.keyConditions,
    options: card.options,
    hasChallengingVariant: "hasChallengingVariant" in card ? card.hasChallengingVariant : false,
  };
}

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let pausedLogged = false;
  for (;;) {
    try {
      const result = await tick();
      if (result === "paused" && !pausedLogged) {
        console.log("GEMINI_API_KEY is unset. Fill requests stay queued.");
        pausedLogged = true;
      }
      if (result !== "paused") pausedLogged = false;
      await new Promise((resolve) => setTimeout(resolve, result === "retry" ? 20_000 : FILL_POLL_MS));
    } catch (error) {
      console.error(error);
      await new Promise((resolve) => setTimeout(resolve, FILL_POLL_MS));
    }
  }
}
