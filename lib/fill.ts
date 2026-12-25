// Thresholds for library fill. Calibrate here, not in the queries.
export const FILL_WINDOW_DAYS = 7;
export const MIN_DISTINCT_ACCOUNTS = 3;
export const MIN_UNSEEN = 2;
export const STRONG_REPEAT = 2;
export const NEAR_COSINE = 0.82;
export const EMBEDDING_DIM = 768;
export const FILL_POLL_MS = 4000;
export const STALE_MINUTES = 15;
export const EXHAUSTION_UNSEEN = 3;
export const EXHAUSTION_ACTIVE_HOURS = 2;
export const MAX_ACTIVE_FILLS = 3;
export const MAX_NEEDS_PER_SESSION = 2;

export const ACTIVE_STATUSES = [
  "queued",
  "generating",
  "reviewing",
  "revising",
  "needs_review",
] as const;

const DIFFICULTIES = ["light", "moderate", "challenging"] as const;
const FORMATS = ["case", "question"] as const;
const NEED_KINDS = ["same_principle", "deeper"] as const;
const RELATIONS = ["duplicate", "variant", "follow_up", "same_principle", "distinct"] as const;

export type Difficulty = (typeof DIFFICULTIES)[number];
export type Format = (typeof FORMATS)[number];
export type NeedKind = (typeof NEED_KINDS)[number];
export type NeighborRelation = (typeof RELATIONS)[number];
export type SignalKind = "answer" | "save" | "follow_up";
export type ReviewVerdict = "approve" | "revise" | "dispute";

export type CatalogSignal = {
  id: string;
  sessionId: string;
  accountId: string | null;
  cardId: string;
  topic: string;
  principle: string;
  difficulty: Difficulty;
  kind: SignalKind;
  correct: boolean | null;
  parent: {
    cardId: string;
    topic: string;
    principle: string;
    difficulty: Difficulty;
  } | null;
};

export type SessionNeed = {
  key: string;
  topic: string;
  principle: string;
  difficulty: Difficulty;
  kind: NeedKind;
  sourceCardId: string;
  sessionId: string;
  accountId: string | null;
  signalIds: string[];
  strong: number;
  opened: boolean;
};

export type ExhaustionSeen = {
  cardId: string;
  topic: string;
  principle: string;
  difficulty: Difficulty;
  wrong: boolean;
  saved: boolean;
  seenAt: number;
};

export type UnseenByScope = {
  overall: number;
  topics: Record<string, number>;
};

export type StructuredCard = {
  cardId: string;
  principle: string;
  testedDecision: string;
  keyConditions: string[];
  options: string[];
  hasChallengingVariant: boolean;
};

export type CardCandidate = {
  format: Format;
  slug: string;
  topic: string;
  title: string;
  scenario: string | null;
  question: string;
  options: string[];
  correctOption: number;
  explanation: string;
  principle: string;
  testedDecision: string;
  keyConditions: string[];
  wrongIntuition: string;
  difficulty: Difficulty;
};

export function isDifficulty(value: string): value is Difficulty {
  return (DIFFICULTIES as readonly string[]).includes(value);
}

export function harder(difficulty: Difficulty): Difficulty {
  if (difficulty === "light") return "moderate";
  if (difficulty === "moderate") return "challenging";
  return "challenging";
}

export function sameText(left: string, right: string) {
  const fold = (value: string) => value.trim().toLocaleLowerCase("bg").replace(/\s+/g, " ").replace(/[.!?]+$/g, "");
  return fold(left) === fold(right);
}

export function needKey(topic: string, principle: string, difficulty: Difficulty, kind: NeedKind) {
  return [topic, principle, difficulty, kind].join("\u001f");
}

export function embeddingDocument(card: {
  principle: string;
  testedDecision: string;
  keyConditions: string[];
  wrongIntuition: string;
}) {
  return [
    card.principle,
    card.testedDecision,
    card.keyConditions.join("; "),
    card.wrongIntuition,
  ].join("\n");
}

export function normalize(values: number[]) {
  const length = Math.hypot(...values);
  if (length === 0) return values.slice();
  return values.map((value) => value / length);
}

export function vectorLiteral(values: number[]) {
  return `[${values.join(",")}]`;
}

export function collectOpenNeeds(signals: readonly CatalogSignal[]): SessionNeed[] {
  const bySession = new Map<string, CatalogSignal[]>();
  for (const signal of signals) {
    const group = bySession.get(signal.sessionId) ?? [];
    group.push(signal);
    bySession.set(signal.sessionId, group);
  }

  const needs: SessionNeed[] = [];
  for (const [sessionId, group] of bySession) {
    const buckets = new Map<string, SessionNeed>();
    const touch = (
      topic: string,
      principle: string,
      difficulty: Difficulty,
      kind: NeedKind,
      sourceCardId: string,
      signalId: string,
      strong: number,
      opened: boolean,
    ) => {
      if (!principle) return;
      const key = needKey(topic, principle, difficulty, kind);
      const current = buckets.get(key) ?? {
        key,
        topic,
        principle,
        difficulty,
        kind,
        sourceCardId,
        sessionId,
        accountId: group.find((item) => item.accountId)?.accountId ?? null,
        signalIds: [],
        strong: 0,
        opened: false,
      };
      if (!current.signalIds.includes(signalId)) current.signalIds.push(signalId);
      current.strong += strong;
      current.opened = current.opened || opened;
      buckets.set(key, current);
    };

    for (const signal of group) {
      if (signal.kind === "answer" && signal.correct === false) {
        touch(signal.topic, signal.principle, signal.difficulty, "same_principle", signal.cardId, signal.id, 0, true);
      }
      if (signal.kind === "save") {
        touch(signal.topic, signal.principle, signal.difficulty, "same_principle", signal.cardId, signal.id, 1, false);
      }
      if (signal.kind === "follow_up") {
        const parent = signal.parent;
        const source = parent ?? signal;
        const opened = group.some((item) =>
          item.kind === "answer" && item.correct === true && item.cardId === source.cardId);
        const answer = group.find((item) =>
          item.kind === "answer" && item.correct === true && item.cardId === source.cardId);
        touch(
          source.topic,
          source.principle,
          harder(source.difficulty),
          "deeper",
          source.cardId,
          signal.id,
          1,
          opened,
        );
        if (answer) {
          const bucket = buckets.get(needKey(source.topic, source.principle, harder(source.difficulty), "deeper"));
          if (bucket && !bucket.signalIds.includes(answer.id)) bucket.signalIds.push(answer.id);
        }
      }
    }
    needs.push(...buckets.values());
  }
  return needs;
}

export function openedAccounts(rows: readonly SessionNeed[]) {
  return [...new Set(rows.flatMap((row) => row.opened && row.accountId ? [row.accountId] : []))];
}

export function decideFill(input: {
  active: boolean;
  accounts: readonly { unseen: number }[];
  sessions: readonly { strong: number; unseen: number }[];
}) {
  if (input.active) return false;
  const short = input.accounts.filter((account) => account.unseen < MIN_UNSEEN).length;
  if (short >= MIN_DISTINCT_ACCOUNTS) return true;
  return input.sessions.some((session) => session.strong >= STRONG_REPEAT && session.unseen < MIN_UNSEEN);
}

export function pickExhaustionNeeds(
  seen: readonly ExhaustionSeen[],
  unseenByScope: UnseenByScope,
  session: { sessionId: string; accountId: string | null },
): SessionNeed[] {
  const shortOverall = unseenByScope.overall < EXHAUSTION_UNSEEN;
  const shortTopics = new Set(
    Object.entries(unseenByScope.topics)
      .filter(([, unseen]) => unseen < EXHAUSTION_UNSEEN)
      .map(([topic]) => topic),
  );
  if (!shortOverall && shortTopics.size === 0) return [];

  const ranked = [...seen]
    .filter((card) => card.principle && (shortOverall || shortTopics.has(card.topic)))
    .sort((left, right) => {
      if (left.wrong !== right.wrong) return left.wrong ? -1 : 1;
      if (left.saved !== right.saved) return left.saved ? -1 : 1;
      return right.seenAt - left.seenAt;
    });

  const needs: SessionNeed[] = [];
  const keys = new Set<string>();
  for (const card of ranked) {
    const key = needKey(card.topic, card.principle, card.difficulty, "same_principle");
    if (keys.has(key)) continue;
    keys.add(key);
    needs.push({
      key,
      topic: card.topic,
      principle: card.principle,
      difficulty: card.difficulty,
      kind: "same_principle",
      sourceCardId: card.cardId,
      sessionId: session.sessionId,
      accountId: session.accountId,
      signalIds: [],
      strong: 0,
      opened: false,
    });
    if (needs.length >= MAX_NEEDS_PER_SESSION) break;
  }
  return needs;
}

export function classifyNeighbor(candidate: StructuredCard, nearest: StructuredCard): NeighborRelation {
  const samePrinciple = sameText(candidate.principle, nearest.principle);
  const sameDecision = sameText(candidate.testedDecision, nearest.testedDecision);
  const sameConditions = sameList(candidate.keyConditions, nearest.keyConditions);
  const sameOptions = sameList(candidate.options, nearest.options);
  if (sameDecision && sameConditions && sameOptions) return "duplicate";
  if (sameDecision && sameConditions) return nearest.hasChallengingVariant ? "duplicate" : "variant";
  if (samePrinciple && !sameConditions && sameDecision) return "same_principle";
  if (samePrinciple && !sameConditions && !sameDecision) return "follow_up";
  return "distinct";
}

export function chooseNeighbor(items: readonly { cardId: string; relation: NeighborRelation }[]) {
  return items.reduce<{ cardId: string; relation: NeighborRelation } | null>((best, item) => {
    if (!best || relationRank(item.relation) < relationRank(best.relation)) return item;
    return best;
  }, null);
}

export function resolveRelation(input: {
  candidate: StructuredCard;
  family: readonly StructuredCard[];
  nearest: StructuredCard | null;
}) {
  const seen = new Map<string, { card: StructuredCard; nearest: boolean }>();
  for (const card of input.family) seen.set(card.cardId, { card, nearest: false });
  if (input.nearest) {
    const current = seen.get(input.nearest.cardId);
    seen.set(input.nearest.cardId, { card: input.nearest, nearest: true });
    if (current?.nearest) seen.get(input.nearest.cardId)!.nearest = true;
  }
  let variantId: string | null = null;
  let nearestRelation: NeighborRelation | null = null;
  for (const { card, nearest } of seen.values()) {
    const relation = classifyNeighbor(input.candidate, card);
    if (relation === "duplicate") return { cardId: card.cardId, relation };
    if (relation === "variant") variantId = card.cardId;
    if (nearest) nearestRelation = relation;
  }
  if (variantId) return { cardId: variantId, relation: "variant" as const };
  if (input.nearest && nearestRelation) return { cardId: input.nearest.cardId, relation: nearestRelation };
  return { cardId: null, relation: "distinct" as const };
}

export function publishShape(need: NeedKind, relation: NeighborRelation): "reject" | "variant" | "follow_up" | "feed_card" {
  if (relation === "duplicate") return "reject";
  if (relation === "variant") return "variant";
  if (need === "deeper") return "follow_up";
  return "feed_card";
}

export function validateCandidate(value: unknown): { card: CardCandidate } | { error: string } {
  if (!value || typeof value !== "object") return { error: "Кандидатът не е обект." };
  const raw = value as Record<string, unknown>;
  const format = raw.format;
  const difficulty = typeof raw.difficulty === "string" && isDifficulty(raw.difficulty) ? raw.difficulty : null;
  const options = raw.options;
  const keyConditions = raw.keyConditions;
  if (format !== "case" && format !== "question") return { error: "Форматът трябва да е case или question." };
  if (!difficulty) return { error: "Трудността е light, moderate или challenging." };
  if (typeof raw.slug !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(raw.slug)) {
    return { error: "Slug е на латиница, с тирета." };
  }
  if (typeof raw.topic !== "string" || !raw.topic.trim()) return { error: "Липсва тема." };
  if (typeof raw.title !== "string" || raw.title.trim().length < 2 || raw.title.length > 80) {
    return { error: "Заглавието е между 2 и 80 знака." };
  }
  const scenario = raw.scenario;
  if (format === "case" && (typeof scenario !== "string" || !scenario.trim() || !hasCyrillic(scenario))) {
    return { error: "Бизнес казусът има ситуация на български." };
  }
  if (scenario !== null && scenario !== undefined && typeof scenario !== "string") return { error: "Ситуацията е текст." };
  if (typeof scenario === "string" && scenario.length > 400) return { error: "Ситуацията е до 400 знака." };
  if (typeof raw.question !== "string" || raw.question.length > 280 || !hasCyrillic(raw.question)) {
    return { error: "Въпросът е на български и до 280 знака." };
  }
  if (!Array.isArray(options) || options.length < 2 || options.length > 6 || options.some((option) => typeof option !== "string" || !option.trim() || option.length > 180)) {
    return { error: "Опциите са между 2 и 6 кратки текста." };
  }
  if (typeof raw.correctOption !== "number" || !Number.isInteger(raw.correctOption) || raw.correctOption < 1 || raw.correctOption > options.length) {
    return { error: "Верният отговор сочи една от опциите." };
  }
  if (typeof raw.explanation !== "string" || raw.explanation.length > 400 || !hasCyrillic(raw.explanation)) {
    return { error: "Обяснението е на български и до 400 знака." };
  }
  if (typeof raw.principle !== "string" || !raw.principle.trim() || raw.principle.length > 160) {
    return { error: "Принципът е кратък текст." };
  }
  if (typeof raw.testedDecision !== "string" || !raw.testedDecision.trim() || raw.testedDecision.length > 200) {
    return { error: "Проверяваното решение е кратък текст." };
  }
  if (typeof raw.wrongIntuition !== "string" || !raw.wrongIntuition.trim() || raw.wrongIntuition.length > 200) {
    return { error: "Грешната интуиция е кратък текст." };
  }
  if (!Array.isArray(keyConditions) || keyConditions.length < 1 || keyConditions.length > 4
    || keyConditions.some((item) => typeof item !== "string" || !item.trim() || item.length > 160)) {
    return { error: "Ключовите условия са от 1 до 4 кратки текста." };
  }
  return {
    card: {
      format,
      slug: raw.slug,
      topic: raw.topic.trim(),
      title: raw.title.trim(),
      scenario: typeof scenario === "string" && scenario.trim() ? scenario.trim() : null,
      question: raw.question.trim(),
      options: options.map((option) => option.trim()),
      correctOption: raw.correctOption,
      explanation: raw.explanation.trim(),
      principle: raw.principle.trim(),
      testedDecision: raw.testedDecision.trim(),
      keyConditions: keyConditions.map((item) => item.trim()),
      wrongIntuition: raw.wrongIntuition.trim(),
      difficulty,
    },
  };
}

export function readOption(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const option = (value as { option?: unknown }).option;
  return typeof option === "number" && Number.isInteger(option) ? option : null;
}

export function readVerdict(value: unknown): { verdict: ReviewVerdict; notes: string } | null {
  if (!value || typeof value !== "object") return null;
  const verdict = (value as { verdict?: unknown }).verdict;
  const notes = (value as { notes?: unknown }).notes;
  if (verdict !== "approve" && verdict !== "revise" && verdict !== "dispute") return null;
  return { verdict, notes: typeof notes === "string" ? notes.trim() : "" };
}

export function gapMatches(card: CardCandidate, gap: { topic: string; principle: string; difficulty: Difficulty; format: Format }) {
  if (card.format !== gap.format) return "Запази формата на изходната карта.";
  if (card.topic !== gap.topic) return `Темата остава „${gap.topic}“.`;
  if (card.difficulty !== gap.difficulty) return `Трудността остава ${gap.difficulty}.`;
  if (!sameText(card.principle, gap.principle)) return `Принципът остава: ${gap.principle}`;
  return null;
}

function sameList(left: readonly string[], right: readonly string[]) {
  const fold = (values: readonly string[]) => values.map((value) => value.trim().toLocaleLowerCase("bg").replace(/\s+/g, " ")).sort();
  const a = fold(left);
  const b = fold(right);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function relationRank(relation: NeighborRelation) {
  return RELATIONS.indexOf(relation);
}

function hasCyrillic(value: string) {
  return /[А-Яа-я]/.test(value);
}
