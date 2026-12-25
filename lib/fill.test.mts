import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseNeighbor,
  classifyNeighbor,
  resolveRelation,
  collectOpenNeeds,
  decideFill,
  embeddingDocument,
  gapMatches,
  harder,
  MAX_NEEDS_PER_SESSION,
  needKey,
  normalize,
  openedAccounts,
  pickExhaustionNeeds,
  publishShape,
  readOption,
  readVerdict,
  validateCandidate,
  vectorLiteral,
  type CatalogSignal,
  type ExhaustionSeen,
  type StructuredCard,
} from "./fill.ts";

const principle = "Идемпотентният ключ отличава повторение на същия опит от нов опит";

function signal(fields: Partial<CatalogSignal> & Pick<CatalogSignal, "id" | "kind">): CatalogSignal {
  return {
    sessionId: "session",
    accountId: null,
    cardId: "card",
    topic: "Плащания",
    principle,
    difficulty: "moderate",
    correct: null,
    parent: null,
    ...fields,
  };
}

function exhaustionSeen(fields: Partial<ExhaustionSeen> & Pick<ExhaustionSeen, "cardId">): ExhaustionSeen {
  return {
    topic: "Плащания",
    principle,
    difficulty: "moderate",
    wrong: false,
    saved: false,
    seenAt: 0,
    ...fields,
  };
}

function structured(fields: Partial<StructuredCard> = {}): StructuredCard {
  return {
    cardId: "near",
    principle,
    testedDecision: "Повторение със същия ключ не таксува втори път",
    keyConditions: ["Повторената заявка е за същия опит"],
    options: ["Едно", "Две"],
    hasChallengingVariant: false,
    ...fields,
  };
}

const validCandidate = {
  format: "question",
  slug: "payment-repeat-v2",
  topic: "Плащания",
  title: "Нов опит",
  scenario: null,
  question: "Кога ключът за идемпотентност трябва да е нов?",
  options: ["При повторение на същия опит.", "При нов опит с друга карта."],
  correctOption: 2,
  explanation: "Нов опит е нова операция и носи нов ключ.",
  principle,
  testedDecision: "Нов опит изисква нов ключ",
  keyConditions: ["Клиентът избира друга карта"],
  wrongIntuition: "Номерът на поръчката стига",
  difficulty: "moderate",
};

test("a wrong answer opens a same-principle need and a correct one does not", () => {
  const needs = collectOpenNeeds([
    signal({ id: "wrong", kind: "answer", correct: false, accountId: "account-1" }),
    signal({ id: "right", kind: "answer", correct: true, cardId: "other", sessionId: "other-session" }),
  ]);
  assert.equal(needs.length, 1);
  assert.equal(needs[0].kind, "same_principle");
  assert.equal(needs[0].opened, true);
  assert.equal(needs[0].strong, 0);
  assert.equal(needs[0].key, needKey("Плащания", principle, "moderate", "same_principle"));
  assert.deepEqual(openedAccounts(needs), ["account-1"]);
});

test("a correct answer followed by a follow-up opens a deeper need", () => {
  const needs = collectOpenNeeds([
    signal({ id: "right", kind: "answer", correct: true, accountId: "account-1" }),
    signal({
      id: "next",
      kind: "follow_up",
      cardId: "child",
      parent: { cardId: "card", topic: "Плащания", principle, difficulty: "moderate" },
    }),
  ]);
  assert.equal(needs.length, 1);
  assert.equal(needs[0].kind, "deeper");
  assert.equal(needs[0].difficulty, "challenging");
  assert.equal(needs[0].opened, true);
  assert.equal(needs[0].strong, 1);
  assert.equal(needs[0].sourceCardId, "card");
  assert.deepEqual(needs[0].signalIds.sort(), ["next", "right"]);
});

test("two saves are a strong signal and do not open the three-account need", () => {
  const needs = collectOpenNeeds([
    signal({ id: "save-1", kind: "save", cardId: "card-a" }),
    signal({ id: "save-2", kind: "save", cardId: "card-b" }),
  ]);
  assert.equal(needs.length, 1);
  assert.equal(needs[0].opened, false);
  assert.equal(needs[0].strong, 2);
  assert.deepEqual(openedAccounts(needs), []);
});

test("three short accounts enqueue, guests do not count, and one active request blocks", () => {
  const accounts = [{ unseen: 0 }, { unseen: 1 }, { unseen: 0 }];
  assert.equal(decideFill({ active: false, accounts, sessions: [] }), true);
  assert.equal(decideFill({ active: false, accounts: [{ unseen: 0 }, { unseen: 1 }, { unseen: 2 }], sessions: [] }), false);
  assert.equal(decideFill({ active: false, accounts: [], sessions: [] }), false);
  assert.equal(decideFill({ active: true, accounts, sessions: [] }), false);
});

test("one session with two strong signals and a short stock enqueues alone", () => {
  assert.equal(decideFill({
    active: false,
    accounts: [],
    sessions: [{ strong: 2, unseen: 1 }],
  }), true);
  assert.equal(decideFill({
    active: false,
    accounts: [],
    sessions: [{ strong: 1, unseen: 0 }],
  }), false);
});

test("exhaustion fill ranks a wrong answer, then a save, then the latest card", () => {
  const session = { sessionId: "session", accountId: "account-1" };
  const seen: ExhaustionSeen[] = [
    exhaustionSeen({ cardId: "recent", principle: "Скорошен принцип", seenAt: 30 }),
    exhaustionSeen({ cardId: "saved", principle: "Запазен принцип", saved: true, seenAt: 10 }),
    exhaustionSeen({ cardId: "wrong", principle: "Грешен принцип", wrong: true, seenAt: 5 }),
    exhaustionSeen({ cardId: "older", principle: "По-стар принцип", seenAt: 1 }),
  ];
  assert.deepEqual(pickExhaustionNeeds(seen, { overall: 3, topics: { Плащания: 3 } }, session), []);
  const needs = pickExhaustionNeeds(seen, { overall: 2, topics: { Плащания: 4 } }, session);
  assert.equal(needs.length, MAX_NEEDS_PER_SESSION);
  assert.deepEqual(needs.map((need) => need.sourceCardId), ["wrong", "saved"]);
  assert.equal(needs[0].kind, "same_principle");
  assert.equal(needs[0].difficulty, "moderate");
  assert.equal(needs[0].key, needKey("Плащания", "Грешен принцип", "moderate", "same_principle"));
});

test("a short topic fills from that topic even when the whole feed still has cards", () => {
  const session = { sessionId: "session", accountId: null };
  const seen: ExhaustionSeen[] = [
    exhaustionSeen({ cardId: "pay", topic: "Плащания", principle: "Плащане", seenAt: 2 }),
    exhaustionSeen({ cardId: "java", topic: "Java", principle: "Java принцип", difficulty: "light", seenAt: 9 }),
  ];
  const needs = pickExhaustionNeeds(seen, { overall: 8, topics: { Плащания: 1, Java: 6 } }, session);
  assert.equal(needs.length, 1);
  assert.equal(needs[0].sourceCardId, "pay");
  assert.equal(needs[0].topic, "Плащания");
});

test("the same account in two sessions counts once", () => {
  const needs = collectOpenNeeds([
    signal({ id: "a", kind: "answer", correct: false, sessionId: "s1", accountId: "account-1" }),
    signal({ id: "b", kind: "answer", correct: false, sessionId: "s2", accountId: "account-1", cardId: "other" }),
  ]);
  assert.deepEqual(openedAccounts(needs), ["account-1"]);
});

test("neighbor comparison follows the four catalog outcomes", () => {
  const base = structured();
  assert.equal(classifyNeighbor(base, base), "duplicate");
  assert.equal(classifyNeighbor(structured({ options: ["Друго", "Нещо"] }), base), "variant");
  assert.equal(classifyNeighbor(
    structured({ options: ["Друго", "Нещо"], hasChallengingVariant: true }),
    structured({ hasChallengingVariant: true }),
  ), "duplicate");
  assert.equal(classifyNeighbor(structured({
    keyConditions: ["Клиентът плаща с друга карта"],
  }), base), "same_principle");
  assert.equal(classifyNeighbor(structured({
    testedDecision: "Нов опит изисква нов ключ",
    keyConditions: ["Първият опит е отказан"],
  }), base), "follow_up");
  assert.equal(classifyNeighbor(structured({
    cardId: "far",
    principle: "Друг принцип",
    testedDecision: "Друго решение",
    keyConditions: ["Друго условие"],
  }), base), "distinct");
});

test("publish shape keeps a deeper need on the follow-up chain", () => {
  const base = structured();
  assert.equal(publishShape("same_principle", "duplicate"), "reject");
  assert.equal(publishShape("same_principle", "variant"), "variant");
  assert.equal(publishShape("same_principle", "follow_up"), "feed_card");
  assert.equal(publishShape("same_principle", "distinct"), "feed_card");
  assert.equal(publishShape("deeper", "same_principle"), "follow_up");
  assert.equal(publishShape("deeper", "follow_up"), "follow_up");
  assert.equal(chooseNeighbor([
    { cardId: "a", relation: "same_principle" },
    { cardId: "b", relation: "duplicate" },
  ])?.cardId, "b");
  assert.equal(resolveRelation({
    candidate: structured({ options: ["Друго", "Нещо"] }),
    family: [base],
    nearest: structured({ cardId: "far", principle: "Друг принцип", testedDecision: "Друго", keyConditions: ["Друго"] }),
  }).relation, "variant");
  assert.equal(resolveRelation({
    candidate: structured({ keyConditions: ["Нова ситуация"] }),
    family: [base],
    nearest: null,
  }).relation, "distinct");
});

test("candidate validation accepts a Bulgarian card and rejects a copy of the gap", () => {
  const parsed = validateCandidate(validCandidate);
  assert.equal("card" in parsed, true);
  const english = validateCandidate({ ...validCandidate, question: "When is the key new?" });
  const short = validateCandidate({ ...validCandidate, options: ["Само една."] });
  assert.equal("error" in english && english.error.length > 0, true);
  assert.equal("error" in short && short.error.length > 0, true);
  if ("card" in parsed) {
    assert.equal(gapMatches(parsed.card, {
      topic: "Плащания",
      principle,
      difficulty: "moderate",
      format: "question",
    }), null);
    assert.equal(gapMatches({ ...parsed.card, difficulty: "light" }, {
      topic: "Плащания",
      principle,
      difficulty: "challenging",
      format: "question",
    })?.includes("challenging"), true);
    assert.equal(gapMatches({ ...parsed.card, principle: `${principle}.` }, {
      topic: "Плащания",
      principle,
      difficulty: "moderate",
      format: "question",
    }), null);
  }
  assert.equal(harder("light"), "moderate");
  assert.equal(harder("challenging"), "challenging");
  assert.deepEqual(readOption({ option: 2 }), 2);
  assert.equal(readVerdict({ verdict: "revise", notes: "уточни условието" })?.verdict, "revise");
  assert.equal(readVerdict({ verdict: "maybe" }), null);
});

test("embeddings use the structured description and a normalized vector literal", () => {
  const document = embeddingDocument({
    principle,
    testedDecision: "Решение",
    keyConditions: ["Едно", "Две"],
    wrongIntuition: "Грешка",
  });
  assert.equal(document.includes(principle), true);
  assert.equal(document.includes("Едно; Две"), true);
  const vector = normalize([3, 4]);
  assert.equal(Math.hypot(...vector).toFixed(5), "1.00000");
  assert.equal(vectorLiteral(vector), "[0.6,0.8]");
});
