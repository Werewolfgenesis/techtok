export type Entitlement = {
  plan: "junior" | "mid" | "senior";
  planLabel: string;
  trialUsed: boolean;
  limit: number;
  used: number;
  remaining: number;
  periodEnd: string | null;
  durations: number[];
  prices: { mid: number; senior: number };
  combinations: { role: string; level: string; roleLabel: string; levelLabel: string }[];
  openSession: { id: string; state: string } | null;
  subscription: {
    status: string;
    cancelAtPeriodEnd: boolean;
    scheduledPlan: string | null;
    pendingUpdate: boolean;
  } | null;
  checkoutPending: boolean;
};

export type SkillHint = {
  topic: string;
  kind: "mismatch" | "calibrating";
  level?: string;
  message: string;
};

export type HistoryItem = {
  id: string;
  roleLabel: string;
  levelLabel: string;
  title: string;
  createdAt: string;
  overallLabel: string | null;
};

export function euro(value: number) {
  return new Intl.NumberFormat("bg-BG", { style: "currency", currency: "EUR" }).format(value);
}

export async function api<T>(url: string, options?: { method?: string; body?: unknown; headers?: HeadersInit }): Promise<T> {
  const headers = new Headers(options?.headers);
  if (options?.body !== undefined) headers.set("content-type", "application/json");
  const response = await fetch(url, {
    method: options?.method ?? (options?.body !== undefined ? "POST" : "GET"),
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Възникна проблем. Опитай отново.");
  return payload as T;
}
