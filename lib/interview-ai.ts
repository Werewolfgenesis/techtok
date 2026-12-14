import { CRITERIA_KEYS, OVERALL_LABEL, type Overall } from "./plans.ts";

export type RubricCriterion = { key: string; title: string; expect: string };

export type FeedbackDraft = {
  coverage: { key: string; covered: boolean }[];
  criteria: { key: string; title: string; assessment: string; examples: string[] }[];
  overall: Overall;
  strengths: string;
  gaps: string;
  nextSteps: string;
};

const OVERALLS = new Set<string>(Object.keys(OVERALL_LABEL));

export function openingLine(brief: string) {
  return `${brief}\n\nКак би подходил и какво трябва да уточниш, преди да предложиш решение?`;
}

export function parseQuestion(raw: unknown): { question: string } | { error: string } {
  const record = asRecord(raw);
  const question = typeof record?.question === "string" ? record.question.trim() : "";
  if (!question || question.length > 2000) return { error: "Липсва един въпрос от интервюиращия." };
  return { question };
}

export function parseFeedback(raw: unknown, rubric: readonly RubricCriterion[]): FeedbackDraft | { error: string } {
  const record = asRecord(raw);
  if (!record) return { error: "Оценката не е обект." };
  const known = new Map(rubric.map((item) => [item.key, item]));
  if (!known.size) return { error: "Няма критерии за оценката." };

  const coverage = readCoverage(record.coverage, known);
  const criteria = readCriteria(record.criteria, known);
  if (!coverage || !criteria) return { error: "Оценката няма покритие или критерии." };
  const overallRaw = typeof record.overall === "string" ? record.overall : "";
  if (!OVERALLS.has(overallRaw)) return { error: "Общият резултат е невалиден." };
  const strengths = textField(record.strengths);
  const gaps = textField(record.gaps);
  const nextSteps = textField(record.nextSteps ?? record.next_steps);
  if (!strengths || !gaps || !nextSteps) return { error: "Липсват силни страни, пропуски или следващи стъпки." };

  const covered = coverage.filter((item) => item.covered).length;
  const overall: Overall = covered === 0 ? "insufficient" : overallRaw as Overall;
  return { coverage, criteria, overall, strengths, gaps, nextSteps };
}

export function interviewerContents(input: {
  roleLabel: string;
  levelLabel: string;
  title: string;
  brief: string;
  probes: string[];
  criteria: RubricCriterion[];
  turns: { author: "interviewer" | "candidate"; content: string }[];
}) {
  const instructions = [
    "Ти си интервюиращ в TechTok. Говори на български.",
    `Симулация: ${input.roleLabel}, целево ниво ${input.levelLabel}.`,
    `Казус: ${input.title}`,
    input.brief,
    "Възможни посоки, не ги чети на глас като списък:",
    input.probes.map((probe) => `- ${probe}`).join("\n") || "- Няма.",
    "Критерии, които можеш да провериш с въпросите си:",
    input.criteria.map((item) => `- ${item.title}: ${item.expect}`).join("\n"),
    "Задавай по един свързан въпрос. Не оценявай и не давай решението.",
    "Ако отговорът е тънък, поискай конкретика. Ако е пълен, смени условието.",
    'Върни само JSON {"question":"..."}',
  ].join("\n");

  const contents: { role: "user" | "model"; parts: { text: string }[] }[] = [
    { role: "user", parts: [{ text: instructions }] },
  ];
  for (const turn of input.turns) {
    contents.push({
      role: turn.author === "interviewer" ? "model" : "user",
      parts: [{ text: turn.content }],
    });
  }
  if (contents[contents.length - 1]?.role !== "user") {
    contents.push({ role: "user", parts: [{ text: "Продължи с един следващ въпрос." }] });
  }
  return contents;
}

export function feedbackPrompt(input: {
  roleLabel: string;
  levelLabel: string;
  title: string;
  brief: string;
  criteria: RubricCriterion[];
  turns: { author: "interviewer" | "candidate"; content: string }[];
  early: boolean;
}) {
  const transcript = input.turns
    .map((turn) => `${turn.author === "interviewer" ? "Интервюиращ" : "Кандидат"}: ${turn.content}`)
    .join("\n\n");
  return [
    "Оцени симулация на техническо интервю. Пиши на български.",
    `Роля: ${input.roleLabel}. Целево ниво: ${input.levelLabel}. Казус: ${input.title}.`,
    input.brief,
    input.early ? "Сесията е приключена рано. Оцени само покритото и кажи кое е останало неизследвано." : "Сесията стигна планирания край.",
    "Оценявай само критерии, за които има конкретен отговор. Не измисляй примери.",
    "overall е meets, partial или insufficient. insufficient, когато материалът не стига за обща оценка. Тогава пак дай обратна връзка по оценените отговори.",
    "Критерии:",
    input.criteria.map((item) => `- ${item.key} | ${item.title} | ${item.expect}`).join("\n"),
    "Върни само JSON с полета: coverage (масив от {key, covered}), criteria (масив от {key, assessment, examples}), overall, strengths, gaps, nextSteps.",
    "examples са кратки цитати или преразкази от разговора. Празен масив, ако критерият не е покрит.",
    "Разговор:",
    transcript || "Няма реплики.",
  ].join("\n\n");
}

export function isCriterionKey(value: string) {
  return (CRITERIA_KEYS as readonly string[]).includes(value);
}

function readCoverage(value: unknown, known: Map<string, RubricCriterion>) {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const coverage: { key: string; covered: boolean }[] = [];
  for (const item of value) {
    const record = asRecord(item);
    const key = typeof record?.key === "string" ? record.key : "";
    if (!known.has(key) || seen.has(key) || typeof record?.covered !== "boolean") continue;
    seen.add(key);
    coverage.push({ key, covered: record.covered });
  }
  for (const key of known.keys()) {
    if (!seen.has(key)) coverage.push({ key, covered: false });
  }
  return coverage;
}

function readCriteria(value: unknown, known: Map<string, RubricCriterion>) {
  if (!Array.isArray(value)) return null;
  const criteria: FeedbackDraft["criteria"] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const record = asRecord(item);
    const key = typeof record?.key === "string" ? record.key : "";
    const rubric = known.get(key);
    const assessment = typeof record?.assessment === "string" ? record.assessment.trim() : "";
    if (!rubric || !assessment || seen.has(key)) continue;
    seen.add(key);
    const examples = Array.isArray(record?.examples)
      ? record.examples.filter((example): example is string => typeof example === "string" && example.trim().length > 0).map((example) => example.trim()).slice(0, 4)
      : [];
    criteria.push({ key, title: rubric.title, assessment, examples });
  }
  if (!criteria.length) return null;
  return criteria;
}

function textField(value: unknown) {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    const parts = value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    if (parts.length) return parts.map((item) => item.trim()).join("\n");
  }
  return "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
