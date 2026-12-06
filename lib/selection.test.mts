import assert from "node:assert/strict";
import test from "node:test";
import {
  selectFeed,
  skillAfterResponse,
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
