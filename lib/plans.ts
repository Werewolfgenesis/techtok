// Plan limits, prices, and quota rules. Calibrate the euro rates from measured sessions.

export const ROLES = ["backend", "frontend", "fullstack"] as const;
export const TARGET_LEVELS = ["junior", "mid", "senior"] as const;
export const PLAN_NAMES = ["junior", "mid", "senior"] as const;
export const DURATIONS_MIN = [5, 10, 20, 45] as const;
export const CRITERIA_KEYS = ["requirements", "depth", "reasoning", "tradeoffs", "follow_ups"] as const;

export const TURN_TEXT_MAX = 4000;
export const TURN_AUDIO_MAX_BYTES = 4 * 1024 * 1024;
export const TURN_AUDIO_MAX_MS = 120_000;
export const MAX_CANDIDATE_TURNS = 40;
export const CONTEXT_TURNS = 24;
export const DEFAULT_IDLE_MS = 60_000;
export const CHECKOUT_HOLD_MS = 30 * 60 * 1000;

export const ROLE_LABEL: Record<Role, string> = {
  backend: "Backend",
  frontend: "Frontend",
  fullstack: "Fullstack",
};

export const LEVEL_LABEL: Record<TargetLevel, string> = {
  junior: "Junior",
  mid: "Mid",
  senior: "Senior",
};

export const OVERALL_LABEL = {
  meets: "Покриваш критериите в тази симулация",
  partial: "Частично покриваш критериите",
  insufficient: "Недостатъчно материал за обща оценка",
} as const;

/** Consumer prices for the first test. Stripe Price IDs are the charge. VAT-inclusive. */
export const PLAN_PRICE_EUR = { mid: 9.9, senior: 24.9 } as const;

/**
 * Paid Gemini Flash rates in EUR, used for the session cost report.
 * Audio shows up as tokens on the transcribe row, so there is no extra per-minute charge.
 */
export const AI_RATES_EUR = {
  inputPerMillion: 0.27,
  outputPerMillion: 2.3,
} as const;

/** Assumptions for the price check: 20% VAT inside the sticker price, card fee 1.5% + €0.25. */
export const FEE_ASSUMPTIONS = { vatRate: 0.2, stripePercent: 0.015, stripeFixedEur: 0.25 } as const;

export type Role = (typeof ROLES)[number];
export type TargetLevel = (typeof TARGET_LEVELS)[number];
export type PlanName = (typeof PLAN_NAMES)[number];
export type SessionKind = "trial" | "paid";
export type Overall = keyof typeof OVERALL_LABEL;
export type CriterionKey = (typeof CRITERIA_KEYS)[number];

export type PlanConfig = {
  trial: number;
  perPeriod: number;
  maxMinutes: number;
};

export const PLANS: Record<PlanName, PlanConfig> = {
  junior: { trial: 1, perPeriod: 0, maxMinutes: 5 },
  mid: { trial: 1, perPeriod: 4, maxMinutes: 20 },
  senior: { trial: 1, perPeriod: 8, maxMinutes: 45 },
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && ROLES.includes(value as Role);
}

export function isTargetLevel(value: unknown): value is TargetLevel {
  return typeof value === "string" && TARGET_LEVELS.includes(value as TargetLevel);
}

export function isPlan(value: unknown): value is PlanName {
  return typeof value === "string" && PLAN_NAMES.includes(value as PlanName);
}

export function idleThresholdMs() {
  const raw = Number(process.env.INTERVIEW_IDLE_MS);
  return Number.isFinite(raw) && raw >= 5_000 ? raw : DEFAULT_IDLE_MS;
}

export function allowedDurations(plan: PlanName) {
  const max = PLANS[plan].maxMinutes;
  return DURATIONS_MIN.filter((minutes) => minutes <= max);
}

export function durationAllowed(plan: PlanName, minutes: number) {
  return allowedDurations(plan).includes(minutes as (typeof DURATIONS_MIN)[number]);
}

export function interviewLimit(plan: "mid" | "senior") {
  return PLANS[plan].perPeriod;
}

export function interviewsLeft(limit: number, used: number) {
  return Math.max(0, limit - used);
}

export type StartAllowance =
  | { ok: true; kind: SessionKind }
  | { ok: false; reason: "duration" | "quota" };

export function startAllowance(input: {
  plan: PlanName;
  trialUsed: boolean;
  paidLimit: number;
  paidUsed: number;
  durationMinutes: number;
}): StartAllowance {
  if (!durationAllowed(input.plan, input.durationMinutes)) return { ok: false, reason: "duration" };
  if (input.plan === "junior") {
    return input.trialUsed ? { ok: false, reason: "quota" } : { ok: true, kind: "trial" };
  }
  if (input.paidUsed < input.paidLimit) return { ok: true, kind: "paid" };
  return { ok: false, reason: "quota" };
}

/** A paid session resumes only while the current plan still covers its chosen length. */
export function canResumeSession(plan: PlanName, session: { kind: SessionKind; durationMinutes: number }) {
  if (session.kind === "trial") return true;
  return PLANS[plan].maxMinutes >= session.durationMinutes;
}

export type CaseOption = { id: string; criteriaKeys: readonly string[] };
export type CaseHistory = { caseId: string; weakKeys: readonly string[] };

export function pickCase<T extends CaseOption>(cases: readonly T[], history: readonly CaseHistory[]): T | null {
  if (!cases.length) return null;
  const used = new Set(history.map((item) => item.caseId));
  const fresh = cases.filter((item) => !used.has(item.id));
  if (!fresh.length) {
    const latest = history[0]?.caseId;
    return cases.find((item) => item.id !== latest) ?? cases[0];
  }
  const weak = new Set(history[0]?.weakKeys ?? []);
  return fresh.find((item) => item.criteriaKeys.some((key) => weak.has(key))) ?? fresh[0];
}

export function usageCostEur(input: { inputTokens: number; outputTokens: number }) {
  const cost = (input.inputTokens / 1_000_000) * AI_RATES_EUR.inputPerMillion
    + (input.outputTokens / 1_000_000) * AI_RATES_EUR.outputPerMillion;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function netRevenueEur(grossEur: number) {
  const exVat = grossEur / (1 + FEE_ASSUMPTIONS.vatRate);
  const fee = grossEur * FEE_ASSUMPTIONS.stripePercent + FEE_ASSUMPTIONS.stripeFixedEur;
  return Math.round((exVat - fee) * 100) / 100;
}

export type InvoiceEffect = "open_period" | "raise_limit" | "ignore";

export function invoiceEffect(reason: string | null): InvoiceEffect {
  if (reason === "subscription_create" || reason === "subscription_cycle") return "open_period";
  if (reason === "subscription_update") return "raise_limit";
  return "ignore";
}

export function priceIds() {
  return {
    mid: process.env.STRIPE_PRICE_MID ?? "",
    senior: process.env.STRIPE_PRICE_SENIOR ?? "",
  };
}

export function planForPrice(priceId: string | null | undefined, prices = priceIds()): "mid" | "senior" | null {
  if (!priceId) return null;
  if (prices.mid && priceId === prices.mid) return "mid";
  if (prices.senior && priceId === prices.senior) return "senior";
  return null;
}

export function priceForPlan(plan: "mid" | "senior", prices = priceIds()) {
  const price = prices[plan];
  return price || null;
}
