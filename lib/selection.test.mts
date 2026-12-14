import assert from "node:assert/strict";
import test from "node:test";
import {
  levelFor,
  overallLevel,
  selectFeed,
  skillAfterResponse,
  sofiaToday,
  streakFrom,
  summarizeStats,
  topicLevels,
  type FeedCandidate,
  type FeedImpression,
  type SelectFeedInput,
} from "./selection.ts";

const blank: Omit<SelectFeedInput, "sessionId" | "candidates" | "topic" | "seenFeed"> = {
  signals: [],
  topicChoices: [],
  skills: {},
  boost: null,
  exclude: [],
  queued: [],
};

function card(fields: Partial<FeedCandidate> & Pick<FeedCandidate, "cardId" | "topic">): FeedCandidate {
  return {
    versionId: fields.versionId ?? fields.cardId,
    format: fields.format ?? "question",
    variant: fields.variant ?? "basic",
    difficulty: fields.difficulty ?? "moderate",
    feedPosition: fields.feedPosition ?? 1,
    ...fields,
  };
}

function seen(topic: string, presentation: number, responded = false): FeedImpression {
  return {
    cardId: `seen-${presentation}`,
    topic,
    format: "question",
    difficulty: "moderate",
    presentation,
    responded,
  };
}

test("first three cards include both formats and stay on the basic variant", () => {
  const basic = card({ cardId: "case", versionId: "case-basic", topic: "Плащания", format: "case", variant: "basic", difficulty: "light", feedPosition: 1 });
  const hard = card({ cardId: "case", versionId: "case-hard", topic: "Плащания", format: "case", variant: "challenging", difficulty: "challenging", feedPosition: 1 });
  const questions = [2, 3, 4, 5].map((position) => card({
    cardId: `q${position}`,
    topic: "Java",
    format: "question",
    feedPosition: position,
  }));
  const result = selectFeed({
    ...blank,
    sessionId: "11111111-1111-4111-8111-111111111111",
    topic: null,
    seenFeed: [],
    candidates: [basic, hard, ...questions],
    limit: 3,
  });
  const chosen = result.versionIds.map((id) => [basic, hard, ...questions].find((item) => item.versionId === id)!);
  assert.equal(new Set(chosen.map((item) => item.format)).size, 2);
  assert.equal(result.versionIds.includes("case-basic"), true);
  assert.equal(result.versionIds.includes("case-hard"), false);
  assert.equal(result.suggestion, null);
});

test("reveal and a repeated answer leave the skill score unchanged", () => {
  const start = { rating: 1000, observations: 0 };
  assert.deepEqual(skillAfterResponse(start, { kind: "reveal", inserted: true }), start);
  assert.deepEqual(skillAfterResponse(start, {
    kind: "answer",
    inserted: false,
    correct: true,
    difficulty: "light",
  }), start);
  const moved = skillAfterResponse(start, {
    kind: "answer",
    inserted: true,
    correct: true,
    difficulty: "challenging",
  });
  assert.ok(moved.rating > start.rating);
  assert.equal(moved.observations, 1);
  const missed = skillAfterResponse(start, {
    kind: "answer",
    inserted: true,
    correct: false,
    difficulty: "light",
  });
  assert.ok(missed.rating < start.rating);
});

test("a save or follow-up boost puts that topic first", () => {
  const result = selectFeed({
    ...blank,
    sessionId: "session-boost",
    topic: null,
    seenFeed: [1, 2, 3, 4].map((presentation) => seen("Java", presentation, true)),
    boost: { topic: "Бази данни", feedCardsAfter: 0 },
    candidates: [
      card({ cardId: "java", topic: "Java", feedPosition: 2 }),
      card({ cardId: "db", topic: "Бази данни", feedPosition: 9 }),
    ],
    limit: 1,
  });
  assert.deepEqual(result.versionIds, ["db"]);
});

test("three skips leave that topic when a neighbor difficulty exists", () => {
  const result = selectFeed({
    ...blank,
    sessionId: "session-skip",
    topic: null,
    seenFeed: [1, 2, 3, 4].map((presentation) => seen("Spring", presentation, false)),
    candidates: [
      card({ cardId: "spring", topic: "Spring", difficulty: "moderate", feedPosition: 1 }),
      card({ cardId: "java", topic: "Java", difficulty: "moderate", feedPosition: 2 }),
    ],
    limit: 1,
  });
  assert.deepEqual(result.versionIds, ["java"]);
});

test("the fourth pick can leave a topic the person already engaged with", () => {
  const result = selectFeed({
    ...blank,
    sessionId: "session-outside",
    topic: null,
    seenFeed: [1, 2, 3].map((presentation) => seen("Java", presentation, true)),
    signals: [
      { cardId: "answered-1", topic: "Бази данни", format: "question", kind: "answer", correct: true },
      { cardId: "answered-2", topic: "Бази данни", format: "question", kind: "answer", correct: true },
    ],
    candidates: [
      card({ cardId: "db", topic: "Бази данни", feedPosition: 1 }),
      card({ cardId: "spring", topic: "Spring", feedPosition: 2 }),
    ],
    limit: 1,
  });
  assert.deepEqual(result.versionIds, ["spring"]);
});

test("a high rating selects the challenging variant of a case", () => {
  const result = selectFeed({
    ...blank,
    sessionId: "session-skill",
    topic: null,
    seenFeed: [1, 2, 3, 4].map((presentation) => seen("Java", presentation, true)),
    skills: { "Плащания": { rating: 1400, observations: 4 } },
    candidates: [
      card({ cardId: "pay", versionId: "pay-basic", topic: "Плащания", format: "case", variant: "basic", difficulty: "light" }),
      card({ cardId: "pay", versionId: "pay-hard", topic: "Плащания", format: "case", variant: "challenging", difficulty: "challenging" }),
    ],
    limit: 1,
  });
  assert.deepEqual(result.versionIds, ["pay-hard"]);
});

test("the picker never reads a share slug", () => {
  const published = card({ cardId: "pay", versionId: "pay-basic", topic: "Плащания", format: "case" });
  const withSlug = { ...published, slug: "payment-retry-v1" };
  const result = selectFeed({
    ...blank,
    sessionId: "session-slug",
    topic: null,
    seenFeed: [],
    candidates: [withSlug],
    limit: 1,
  });
  assert.deepEqual(result.versionIds, ["pay-basic"]);
});

test("an exhausted topic suggests the closest neighbor that still has a card", () => {
  const candidates = [
    card({ cardId: "lock", topic: "Конкурентност", format: "case" }),
    card({ cardId: "cache", topic: "Hibernate" }),
  ];
  const empty = selectFeed({
    ...blank,
    sessionId: "session-neighbor",
    topic: "Бази данни",
    seenFeed: [],
    candidates,
  });
  assert.deepEqual(empty.versionIds, []);
  assert.deepEqual(empty.suggestion, { topic: "Конкурентност" });

  const remaining = selectFeed({
    ...blank,
    sessionId: "session-neighbor",
    topic: "Конкурентност",
    seenFeed: [],
    candidates,
    limit: 1,
  });
  assert.deepEqual(remaining.versionIds, ["lock"]);
  assert.equal(remaining.suggestion, null);
});

test("level bands and the calibrating threshold", () => {
  assert.deepEqual(levelFor({ rating: 949, observations: 3 }), { kind: "level", label: "Начинаещ" });
  assert.deepEqual(levelFor({ rating: 950, observations: 3 }), { kind: "level", label: "Junior" });
  assert.deepEqual(levelFor({ rating: 1049, observations: 3 }), { kind: "level", label: "Junior" });
  assert.deepEqual(levelFor({ rating: 1050, observations: 3 }), { kind: "level", label: "Mid" });
  assert.deepEqual(levelFor({ rating: 1149, observations: 3 }), { kind: "level", label: "Mid" });
  assert.deepEqual(levelFor({ rating: 1150, observations: 3 }), { kind: "level", label: "Senior" });
  assert.deepEqual(levelFor({ rating: 1000, observations: 2 }), { kind: "calibrating", remaining: 1 });
  assert.deepEqual(levelFor({ rating: 1000, observations: 0 }), { kind: "calibrating", remaining: 3 });
});

test("overall level weights calibrated topics and ignores the rest", () => {
  assert.deepEqual(overallLevel({}), { kind: "calibrating", remaining: 3 });
  assert.deepEqual(overallLevel({
    Java: { rating: 1400, observations: 2 },
    Spring: { rating: 800, observations: 1 },
  }), { kind: "calibrating", remaining: 1 });
  assert.deepEqual(overallLevel({
    Java: { rating: 1200, observations: 6 },
    Spring: { rating: 900, observations: 3 },
    Hibernate: { rating: 800, observations: 1 },
  }), { kind: "level", label: "Mid" });
  assert.deepEqual(overallLevel({
    Java: { rating: 1200, observations: 6 },
    Spring: { rating: 800, observations: 1 },
  }), { kind: "level", label: "Senior" });
});

test("topic levels put calibrated topics first, then the busiest", () => {
  const topics = topicLevels(
    {
      "Бази данни": { rating: 1000, observations: 1 },
      Java: { rating: 1200, observations: 6 },
      Spring: { rating: 1000, observations: 3 },
    },
    new Map([
      ["Бази данни", { answered: 1, correct: 1 }],
      ["Java", { answered: 6, correct: 5 }],
      ["Spring", { answered: 10, correct: 6 }],
    ]),
  );
  assert.deepEqual(topics.map((topic) => topic.topic), ["Spring", "Java", "Бази данни"]);
  assert.equal(topics[0].level.kind, "level");
  assert.equal(topics[2].level.kind, "calibrating");
  assert.equal(topics[1].correct, 5);
});

test("answer totals add up across topics and difficulties", () => {
  const summary = summarizeStats([
    { topic: "Java", difficulty: "light", answered: 2, correct: 2 },
    { topic: "Java", difficulty: "challenging", answered: 2, correct: 1 },
    { topic: "Spring", difficulty: "moderate", answered: 3, correct: 1 },
  ]);
  assert.equal(summary.answered, 7);
  assert.equal(summary.correct, 4);
  assert.deepEqual(summary.byDifficulty.light, { answered: 2, correct: 2 });
  assert.deepEqual(summary.byDifficulty.moderate, { answered: 3, correct: 1 });
  assert.deepEqual(summary.byDifficulty.challenging, { answered: 2, correct: 1 });
  assert.deepEqual(summary.byTopic.get("Java"), { answered: 4, correct: 3 });
  const empty = summarizeStats([]);
  assert.equal(empty.answered, 0);
  assert.equal(empty.correct, 0);
  assert.deepEqual(empty.byDifficulty.moderate, { answered: 0, correct: 0 });
});

test("streak counts today or yesterday and remembers the best run", () => {
  assert.deepEqual(streakFrom([], "2026-12-13"), { streak: 0, bestStreak: 0 });
  assert.deepEqual(streakFrom(["2026-12-13", "2026-12-13"], "2026-12-13"), { streak: 1, bestStreak: 1 });
  assert.deepEqual(streakFrom(["2026-12-12"], "2026-12-13"), { streak: 1, bestStreak: 1 });
  assert.deepEqual(streakFrom(
    ["2026-12-07", "2026-12-01", "2026-12-03", "2026-12-02", "2026-12-06"],
    "2026-12-07",
  ), { streak: 2, bestStreak: 3 });
  assert.deepEqual(streakFrom(
    ["2026-12-01", "2026-12-02", "2026-12-03"],
    "2026-12-08",
  ), { streak: 0, bestStreak: 3 });
  assert.deepEqual(streakFrom(["2026-12-06", "2026-12-07"], "2026-12-08"), { streak: 2, bestStreak: 2 });
});

test("sofia today follows the Europe/Sofia calendar", () => {
  assert.equal(sofiaToday(new Date("2026-12-13T21:30:00Z")), "2026-12-13");
  assert.equal(sofiaToday(new Date("2026-12-13T22:30:00Z")), "2026-12-14");
});
