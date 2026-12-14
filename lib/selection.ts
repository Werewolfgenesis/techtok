import type { ProfileStats, ShownLevel, TopicLevel } from "./types";

// Coefficients for the feed picker. Calibrate here, not in the queries.
export const OPENING_SEEN = 4;
export const OUTSIDE_EVERY = 4;
export const BOOST_WINDOW = 3;
export const SKIP_STREAK = 3;
export const SKILL_START = 1000;
export const SKILL_K = 24;
export const SKILL_SCALE = 400;
export const LEVEL_MIN_OBSERVATIONS = 3;
export const LEVEL_JUNIOR = 950;
export const LEVEL_MID = 1050;
export const LEVEL_SENIOR = 1150;
export const TOPIC_CHOICE_WEIGHT = 3;
export const FORMAT_ENGAGED_MIN = 2;

export const DIFFICULTY_RATING = {
  light: 900,
  moderate: 1000,
  challenging: 1150,
} as const;

export const SIGNAL_WEIGHT = {
  follow_up: 3,
  save: 3,
  like: 2,
  share: 2,
  answer: 1,
  reveal: 1,
} as const;

const INTRO_MIX = { light: 0.5, moderate: 0.4, challenging: 0.1 };
const CONFIDENT_MIX = { light: 0.3, moderate: 0.45, challenging: 0.25 };
const STRUGGLING_MIX = { light: 0.55, moderate: 0.4, challenging: 0.05 };

const DIFFICULTIES = ["light", "moderate", "challenging"] as const;

export type Difficulty = (typeof DIFFICULTIES)[number];
export type Format = "case" | "question";
export type Variant = "basic" | "challenging";
export type SignalKind = keyof typeof SIGNAL_WEIGHT;

export const TOPIC_NEIGHBORS: Record<string, readonly string[]> = {
  "Бази данни": ["Конкурентност", "Hibernate"],
  "Конкурентност": ["Бази данни", "Плащания"],
  "Hibernate": ["Бази данни", "Spring"],
  "Spring": ["Java", "Hibernate"],
  "Java": ["OOP", "Колекции", "Spring"],
  "OOP": ["Дизайн патерни", "Java"],
  "Колекции": ["Java", "Алгоритми"],
  "Алгоритми": ["Колекции"],
  "REST": ["Архитектура", "Плащания"],
  "Архитектура": ["REST", "Spring"],
  "Плащания": ["REST", "Конкурентност"],
  "Дизайн патерни": ["OOP", "Архитектура"],
};

export type FeedCandidate = {
  cardId: string;
  versionId: string;
  format: Format;
  topic: string;
  variant: Variant;
  difficulty: Difficulty;
  feedPosition: number;
};

export type FeedSignal = {
  cardId: string;
  topic: string;
  format: Format;
  kind: SignalKind;
  correct?: boolean;
};

export type FeedImpression = {
  cardId: string;
  topic: string;
  format: Format;
  difficulty: Difficulty;
  presentation: number;
  responded: boolean;
};

export type SkillState = {
  rating: number;
  observations: number;
};

export type SelectFeedInput = {
  sessionId: string;
  candidates: FeedCandidate[];
  exclude?: string[];
  queued?: { cardId: string; format: Format }[];
  topic: string | null;
  seenFeed: FeedImpression[];
  signals: FeedSignal[];
  topicChoices: { topic: string }[];
  skills: Record<string, SkillState>;
  boost: { topic: string; feedCardsAfter: number } | null;
  limit?: number;
};

export type SelectFeedResult = {
  versionIds: string[];
  suggestion: { topic: string } | null;
};

type CardFacts = {
  topic: string;
  format: Format;
  weight: number;
  answer: boolean;
  correct: boolean;
  followUp: boolean;
};

type Group = {
  cardId: string;
  format: Format;
  topic: string;
  feedPosition: number;
  variants: FeedCandidate[];
};

export function isDifficulty(value: string): value is Difficulty {
  return value === "light" || value === "moderate" || value === "challenging";
}

export function expectedScore(rating: number, opponent: number) {
  return 1 / (1 + 10 ** ((opponent - rating) / SKILL_SCALE));
}

export function nextRating(rating: number, opponent: number, actual: 0 | 1) {
  return rating + SKILL_K * (actual - expectedScore(rating, opponent));
}

export function skillAfterResponse(
  current: SkillState,
  action: { kind: "answer" | "reveal"; inserted: boolean; correct?: boolean; difficulty?: Difficulty },
): SkillState {
  if (action.kind !== "answer" || !action.inserted || !action.difficulty || action.correct === undefined) {
    return current;
  }
  return {
    rating: nextRating(current.rating, DIFFICULTY_RATING[action.difficulty], action.correct ? 1 : 0),
    observations: current.observations + 1,
  };
}

export function levelFor(skill: SkillState): ShownLevel {
  if (skill.observations < LEVEL_MIN_OBSERVATIONS) {
    return { kind: "calibrating", remaining: LEVEL_MIN_OBSERVATIONS - skill.observations };
  }
  if (skill.rating >= LEVEL_SENIOR) return { kind: "level", label: "Senior" };
  if (skill.rating >= LEVEL_MID) return { kind: "level", label: "Mid" };
  if (skill.rating >= LEVEL_JUNIOR) return { kind: "level", label: "Junior" };
  return { kind: "level", label: "Начинаещ" };
}

export function overallLevel(skills: Record<string, SkillState>): ShownLevel {
  const values = Object.values(skills);
  const calibrated = values.filter((skill) => skill.observations >= LEVEL_MIN_OBSERVATIONS);
  if (!calibrated.length) {
    const remaining = values.reduce(
      (gap, skill) => Math.min(gap, LEVEL_MIN_OBSERVATIONS - skill.observations),
      LEVEL_MIN_OBSERVATIONS,
    );
    return { kind: "calibrating", remaining };
  }
  let weight = 0;
  let total = 0;
  for (const skill of calibrated) {
    weight += skill.observations;
    total += skill.rating * skill.observations;
  }
  return levelFor({ rating: total / weight, observations: LEVEL_MIN_OBSERVATIONS });
}

export function topicLevels(
  skills: Record<string, SkillState>,
  byTopic: ReadonlyMap<string, { answered: number; correct: number }>,
): TopicLevel[] {
  const names = new Set<string>([...Object.keys(skills), ...byTopic.keys()]);
  const topics: TopicLevel[] = [];
  for (const topic of names) {
    const counts = byTopic.get(topic) ?? { answered: 0, correct: 0 };
    const stored = skills[topic];
    const skill = stored && stored.observations > 0
      ? stored
      : { rating: stored?.rating ?? SKILL_START, observations: counts.answered };
    if (skill.observations <= 0 && counts.answered <= 0) continue;
    topics.push({
      topic,
      level: levelFor(skill),
      answered: counts.answered,
      correct: counts.correct,
    });
  }
  topics.sort((a, b) => {
    const rank = (level: ShownLevel) => level.kind === "level" ? 0 : 1;
    const levelDelta = rank(a.level) - rank(b.level);
    if (levelDelta !== 0) return levelDelta;
    if (a.answered !== b.answered) return b.answered - a.answered;
    return a.topic.localeCompare(b.topic, "bg");
  });
  return topics;
}

export type AnswerBucket = {
  topic: string;
  difficulty: Difficulty;
  answered: number;
  correct: number;
};

export function summarizeStats(rows: readonly AnswerBucket[]) {
  const byDifficulty: ProfileStats["byDifficulty"] = {
    light: { answered: 0, correct: 0 },
    moderate: { answered: 0, correct: 0 },
    challenging: { answered: 0, correct: 0 },
  };
  const byTopic = new Map<string, { answered: number; correct: number }>();
  let answered = 0;
  let correct = 0;
  for (const row of rows) {
    answered += row.answered;
    correct += row.correct;
    byDifficulty[row.difficulty].answered += row.answered;
    byDifficulty[row.difficulty].correct += row.correct;
    const topic = byTopic.get(row.topic) ?? { answered: 0, correct: 0 };
    topic.answered += row.answered;
    topic.correct += row.correct;
    byTopic.set(row.topic, topic);
  }
  return { answered, correct, byDifficulty, byTopic };
}

export function streakFrom(days: readonly string[], today: string) {
  const todayNumber = dayNumber(today);
  if (todayNumber === null) return { streak: 0, bestStreak: 0 };
  const unique = [...new Set(days)]
    .map(dayNumber)
    .filter((day): day is number => day !== null && day <= todayNumber)
    .sort((a, b) => a - b);
  if (!unique.length) return { streak: 0, bestStreak: 0 };

  let bestStreak = 1;
  let run = 1;
  for (let index = 1; index < unique.length; index += 1) {
    run = unique[index] - unique[index - 1] === 1 ? run + 1 : 1;
    if (run > bestStreak) bestStreak = run;
  }

  const last = unique[unique.length - 1];
  if (last !== todayNumber && last !== todayNumber - 1) return { streak: 0, bestStreak };
  let streak = 1;
  for (let index = unique.length - 1; index > 0; index -= 1) {
    if (unique[index] - unique[index - 1] !== 1) break;
    streak += 1;
  }
  return { streak, bestStreak: Math.max(bestStreak, streak) };
}

export function sofiaToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Sofia",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function dayNumber(iso: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000;
}

export function pickVariant(variants: FeedCandidate[], skill: SkillState | undefined, opening: boolean) {
  const basic = variants.find((variant) => variant.variant === "basic") ?? variants[0];
  if (opening || (skill?.observations ?? 0) < 2) return basic;
  const rating = skill?.rating ?? SKILL_START;
  return [...variants].sort((a, b) => {
    const distance = Math.abs(DIFFICULTY_RATING[a.difficulty] - rating) - Math.abs(DIFFICULTY_RATING[b.difficulty] - rating);
    if (distance !== 0) return distance;
    if (a.variant !== b.variant) return a.variant === "basic" ? -1 : 1;
    return a.feedPosition - b.feedPosition;
  })[0];
}

export function selectFeed(input: SelectFeedInput): SelectFeedResult {
  const limit = input.limit ?? 3;
  const exclude = new Set(input.exclude ?? []);
  const groups = groupCandidates(input.candidates.filter((candidate) => !exclude.has(candidate.cardId)));
  if (input.topic) {
    const pool = groups.filter((group) => group.topic === input.topic);
    if (!pool.length) return { versionIds: [], suggestion: neighborSuggestion(input.topic, groups) };
    return { versionIds: takeAdaptive(pool, input, limit, true), suggestion: null };
  }
  return { versionIds: takeSequence(groups, input, limit), suggestion: null };
}

function neighborSuggestion(topic: string, groups: Group[]) {
  const available = new Set(groups.map((group) => group.topic));
  const neighbor = (TOPIC_NEIGHBORS[topic] ?? []).find((item) => available.has(item));
  return neighbor ? { topic: neighbor } : null;
}

function takeSequence(groups: Group[], input: SelectFeedInput, limit: number) {
  const seen = [...input.seenFeed].sort((a, b) => a.presentation - b.presentation);
  const prefix = prefixOf(seen, input.queued ?? []);
  const facts = cardFacts(input.signals);
  const taste = [...topicCounts(facts).values()].some((count) => count >= 2);
  const preferred = new Set([...topicCounts(facts)].filter(([, count]) => count >= 2).map(([topic]) => topic));
  const skip = skipTarget(seen);
  const boost = input.boost && input.boost.feedCardsAfter < BOOST_WINDOW ? input.boost.topic : null;
  let pool = [...groups];
  let formats = [...prefix.formats];
  let recent = [...seen];
  const ids: string[] = [];

  for (let slot = 0; slot < limit && pool.length; slot += 1) {
    const position = prefix.count + slot + 1;
    const opening = seen.length < OPENING_SEEN;
    const outside = taste && position % OUTSIDE_EVERY === 0 && pool.some((group) => !preferred.has(group.topic));
    let source = pool;
    let mode: "boost" | "outside" | "opening" | "shuffle" | "score" = opening ? "opening" : taste ? "score" : "shuffle";

    if (slot === 0 && boost && pool.some((group) => group.topic === boost)) {
      source = pool.filter((group) => group.topic === boost);
      mode = opening ? "opening" : taste ? "score" : "shuffle";
    } else if (outside) {
      source = pool.filter((group) => !preferred.has(group.topic));
      mode = "score";
    } else if (skip) {
      const alternatives = pool.filter((group) => group.topic !== skip.topic
        && difficultyDistance(shownDifficulty(group, input, opening), skip.difficulty) <= 1);
      if (alternatives.length) source = alternatives;
    }

    const choice = mode === "opening"
      ? chooseOpening(source, formats, input.sessionId)
      : mode === "score"
        ? chooseScored(source, input, recent, facts, true)
        : sortShuffle(source, input.sessionId)[0];
    const variant = pickVariant(choice.variants, input.skills[choice.topic], mode === "opening");
    ids.push(variant.versionId);
    pool = pool.filter((group) => group.cardId !== choice.cardId);
    formats.push(choice.format);
    recent.push({
      cardId: choice.cardId,
      topic: choice.topic,
      format: choice.format,
      difficulty: variant.difficulty,
      presentation: position,
      responded: false,
    });
  }
  return ids;
}

function takeAdaptive(pool: Group[], input: SelectFeedInput, limit: number, explicit: boolean) {
  const facts = cardFacts(input.signals);
  let remaining = [...pool];
  let recent = [...input.seenFeed];
  const ids: string[] = [];
  for (let slot = 0; slot < limit && remaining.length; slot += 1) {
    const choice = chooseScored(remaining, input, recent, facts, explicit);
    const variant = pickVariant(choice.variants, input.skills[choice.topic], false);
    ids.push(variant.versionId);
    remaining = remaining.filter((group) => group.cardId !== choice.cardId);
    recent.push({
      cardId: choice.cardId,
      topic: choice.topic,
      format: choice.format,
      difficulty: variant.difficulty,
      presentation: recent.length + 1,
      responded: false,
    });
  }
  return ids;
}

function chooseOpening(pool: Group[], formats: Format[], sessionId: string) {
  const ordered = sortShuffle(pool, sessionId);
  if (formats.length === 2 && formats[0] === formats[1]) {
    const missing: Format = formats[0] === "case" ? "question" : "case";
    const found = ordered.find((group) => group.format === missing);
    if (found) return found;
  }
  return ordered[0];
}

function chooseScored(
  pool: Group[],
  input: SelectFeedInput,
  recent: FeedImpression[],
  facts: Map<string, CardFacts>,
  useTaste: boolean,
) {
  const taste = useTaste && [...topicCounts(facts).values()].some((count) => count >= 2);
  return [...pool].sort((a, b) => {
    const delta = scoreGroup(b, input, recent, facts, taste) - scoreGroup(a, input, recent, facts, taste);
    if (Math.abs(delta) > 1e-9) return delta;
    return shuffleCompare(a, b, input.sessionId);
  })[0];
}

function scoreGroup(
  group: Group,
  input: SelectFeedInput,
  recent: FeedImpression[],
  facts: Map<string, CardFacts>,
  taste: boolean,
) {
  const variant = pickVariant(group.variants, input.skills[group.topic], false);
  const target = targetDifficulty(group.topic, recent, facts);
  let score = -difficultyDistance(variant.difficulty, target);
  if (taste) {
    score += topicWeight(group.topic, facts, input.topicChoices) * 2;
    score += formatAffinity(group.format, facts, input.seenFeed) * 1.5;
  }
  return score;
}

function targetDifficulty(topic: string, recent: FeedImpression[], facts: Map<string, CardFacts>): Difficulty {
  const mix = mixFor(topicStats(topic, facts));
  const served = recent.filter((item) => item.topic === topic);
  let best: Difficulty = "light";
  let bestGap = Number.NEGATIVE_INFINITY;
  for (const bucket of DIFFICULTIES) {
    const actual = served.length ? served.filter((item) => item.difficulty === bucket).length / served.length : 0;
    const gap = mix[bucket] - actual;
    if (gap > bestGap) {
      bestGap = gap;
      best = bucket;
    }
  }
  return best;
}

function mixFor(stats: { answers: number; correct: number; followUps: number }) {
  if (stats.answers < 3) return INTRO_MIX;
  const rate = stats.correct / stats.answers;
  if (rate >= 0.7 && stats.followUps >= 1) return CONFIDENT_MIX;
  if (rate < 0.5 && stats.followUps === 0) return STRUGGLING_MIX;
  return INTRO_MIX;
}

function topicStats(topic: string, facts: Map<string, CardFacts>) {
  const stats = { answers: 0, correct: 0, followUps: 0 };
  for (const card of facts.values()) {
    if (card.topic !== topic) continue;
    if (card.answer) {
      stats.answers += 1;
      if (card.correct) stats.correct += 1;
    }
    if (card.followUp) stats.followUps += 1;
  }
  return stats;
}

function topicWeight(topic: string, facts: Map<string, CardFacts>, choices: { topic: string }[]) {
  let weight = choices.filter((choice) => choice.topic === topic).length * TOPIC_CHOICE_WEIGHT;
  for (const card of facts.values()) if (card.topic === topic) weight += card.weight;
  return weight;
}

function formatAffinity(format: Format, facts: Map<string, CardFacts>, seenFeed: FeedImpression[]) {
  const engaged = { case: 0, question: 0 };
  for (const card of facts.values()) engaged[card.format] += 1;
  if (engaged.case < FORMAT_ENGAGED_MIN || engaged.question < FORMAT_ENGAGED_MIN) return 0;
  const seen = { case: 0, question: 0 };
  for (const item of seenFeed) seen[item.format] += 1;
  const rate = (item: Format) => engaged[item] / Math.max(seen[item], 1);
  const other: Format = format === "case" ? "question" : "case";
  return rate(format) - rate(other);
}

function topicCounts(facts: Map<string, CardFacts>) {
  const counts = new Map<string, number>();
  for (const card of facts.values()) counts.set(card.topic, (counts.get(card.topic) ?? 0) + 1);
  return counts;
}

function cardFacts(signals: FeedSignal[]) {
  const facts = new Map<string, CardFacts>();
  for (const signal of signals) {
    const current = facts.get(signal.cardId);
    const weight = SIGNAL_WEIGHT[signal.kind];
    if (!current) {
      facts.set(signal.cardId, {
        topic: signal.topic,
        format: signal.format,
        weight,
        answer: signal.kind === "answer",
        correct: signal.kind === "answer" && signal.correct === true,
        followUp: signal.kind === "follow_up",
      });
      continue;
    }
    current.weight = Math.max(current.weight, weight);
    if (signal.kind === "answer") {
      current.answer = true;
      current.correct = signal.correct === true;
    }
    if (signal.kind === "follow_up") current.followUp = true;
  }
  return facts;
}

function skipTarget(seen: FeedImpression[]) {
  if (seen.length < SKIP_STREAK) return null;
  const last = seen.slice(-SKIP_STREAK);
  if (last.some((item) => item.responded)) return null;
  return { topic: last[last.length - 1].topic, difficulty: last[last.length - 1].difficulty };
}

function shownDifficulty(group: Group, input: SelectFeedInput, opening: boolean) {
  return pickVariant(group.variants, input.skills[group.topic], opening).difficulty;
}

function difficultyDistance(a: Difficulty, b: Difficulty) {
  return Math.abs(DIFFICULTIES.indexOf(a) - DIFFICULTIES.indexOf(b));
}

function prefixOf(seen: FeedImpression[], queued: { cardId: string; format: Format }[]) {
  const seenIds = new Set(seen.map((item) => item.cardId));
  const extra = queued.filter((item) => !seenIds.has(item.cardId));
  return {
    formats: [...seen.map((item) => item.format), ...extra.map((item) => item.format)],
    count: seen.length + extra.length,
  };
}

function groupCandidates(candidates: FeedCandidate[]) {
  const groups = new Map<string, Group>();
  for (const candidate of candidates) {
    const group = groups.get(candidate.cardId);
    if (group) group.variants.push(candidate);
    else groups.set(candidate.cardId, {
      cardId: candidate.cardId,
      format: candidate.format,
      topic: candidate.topic,
      feedPosition: candidate.feedPosition,
      variants: [candidate],
    });
  }
  return [...groups.values()];
}

function sortShuffle(pool: Group[], sessionId: string) {
  return [...pool].sort((a, b) => shuffleCompare(a, b, sessionId));
}

function shuffleCompare(a: Group, b: Group, sessionId: string) {
  const delta = hashString(`${sessionId}:${a.cardId}`) - hashString(`${sessionId}:${b.cardId}`);
  if (delta !== 0) return delta;
  if (a.feedPosition !== b.feedPosition) return a.feedPosition - b.feedPosition;
  return a.cardId < b.cardId ? -1 : 1;
}

function hashString(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
