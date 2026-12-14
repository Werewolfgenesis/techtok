import assert from "node:assert/strict";
import test from "node:test";
import { parseFeedback, parseQuestion } from "./interview-ai.ts";

const rubric = [
  { key: "requirements", title: "Изясняване на изискванията", expect: "Пита." },
  { key: "depth", title: "Техническа дълбочина", expect: "Назовава механизъм." },
];

test("interviewer reply must be one question", () => {
  assert.equal("question" in parseQuestion({ question: "Какво пращаш при повторение?" }), true);
  assert.equal("error" in parseQuestion({ question: "  " }), true);
  assert.equal("error" in parseQuestion({ note: "липсва" }), true);
});

test("feedback keeps concrete notes and refuses an overall without coverage", () => {
  const parsed = parseFeedback({
    coverage: [{ key: "requirements", covered: false }, { key: "depth", covered: false }],
    criteria: [{ key: "requirements", assessment: "Няма конкретен отговор.", examples: [] }],
    overall: "meets",
    strengths: "Зададе един въпрос.",
    gaps: "Не стигна до механизъм.",
    nextSteps: "Повтори казуса и назови ключа.",
  }, rubric);
  assert.equal("overall" in parsed && parsed.overall, "insufficient");
  if ("criteria" in parsed) assert.equal(parsed.criteria[0]?.title, "Изясняване на изискванията");
});
