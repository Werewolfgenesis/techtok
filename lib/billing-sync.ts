import type { PoolClient, QueryResult, QueryResultRow } from "pg";
import { database } from "./pool.ts";
import {
  CHECKOUT_HOLD_MS,
  interviewLimit,
  invoiceEffect,
  type PlanName,
} from "./plans.ts";

export type PaidPlan = "mid" | "senior";

type Sql = {
  query<T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<T>>;
};

export type SubscriptionSnapshot = {
  customerId: string;
  subscriptionId: string | null;
  status: string;
  plan: PaidPlan | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  pendingUpdate: unknown | null;
  scheduleId: string | null;
  /** undefined keeps the stored scheduled plan. null clears it. */
  scheduledPlan?: PaidPlan | null;
};

export type PaidInvoice = {
  invoiceId: string;
  accountId: string;
  subscriptionId: string;
  plan: PaidPlan;
  reason: string | null;
  periodStart: Date;
  periodEnd: Date;
};

export async function claimStripeEvent(db: Sql, id: string, type: string) {
  const inserted = await db.query(`
    INSERT INTO stripe_events (id, type) VALUES ($1, $2)
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  `, [id, type]);
  if (inserted.rows.length) return "fresh" as const;
  const { rows } = await db.query<{ processed_at: Date | null }>(`
    SELECT processed_at FROM stripe_events WHERE id = $1
  `, [id]);
  return rows[0]?.processed_at ? "done" as const : "retry" as const;
}

export async function markStripeEvent(db: Sql, id: string) {
  await db.query(`UPDATE stripe_events SET processed_at = now() WHERE id = $1`, [id]);
}

export async function checkoutBlock(accountId: string, now = new Date()) {
  const { rows } = await database().query<{
    status: string;
    stripeSubscriptionId: string | null;
    checkoutStartedAt: Date | null;
  }>(`
    SELECT status, stripe_subscription_id AS "stripeSubscriptionId",
      checkout_started_at AS "checkoutStartedAt"
    FROM subscriptions WHERE account_id = $1
  `, [accountId]);
  const row = rows[0];
  if (!row) return "ok" as const;
  const blocking = ["active", "trialing", "past_due", "incomplete", "unpaid", "paused"];
  if (row.stripeSubscriptionId && blocking.includes(row.status)) return "portal" as const;
  if (
    row.status === "checkout"
    && row.checkoutStartedAt
    && now.getTime() - new Date(row.checkoutStartedAt).getTime() < CHECKOUT_HOLD_MS
  ) {
    return "pending" as const;
  }
  return "ok" as const;
}

export async function rememberCheckout(accountId: string, plan: PaidPlan) {
  await database().query(`
    INSERT INTO subscriptions (account_id, status, plan, checkout_started_at, synced_at)
    VALUES ($1, 'checkout', $2, now(), now())
    ON CONFLICT (account_id) DO UPDATE SET
      checkout_started_at = now(),
      synced_at = now(),
      status = CASE
        WHEN subscriptions.stripe_subscription_id IS NOT NULL
          AND subscriptions.status IN ('active', 'trialing', 'past_due', 'incomplete', 'unpaid', 'paused')
        THEN subscriptions.status
        ELSE 'checkout'
      END
  `, [accountId, plan]);
}

export async function syncSubscription(db: Sql, accountId: string, snap: SubscriptionSnapshot) {
  await db.query(`
    INSERT INTO billing_customers (account_id, stripe_customer_id)
    VALUES ($1, $2)
    ON CONFLICT (account_id) DO UPDATE SET stripe_customer_id = EXCLUDED.stripe_customer_id
  `, [accountId, snap.customerId]);

  const existing = await db.query<{ plan: string | null; scheduled_plan: PaidPlan | null }>(`
    SELECT plan, scheduled_plan FROM subscriptions WHERE account_id = $1
  `, [accountId]);
  const previous = existing.rows[0];
  const plan = snap.plan ?? (previous?.plan === "mid" || previous?.plan === "senior" ? previous.plan : null);
  let scheduled = snap.scheduledPlan === undefined ? previous?.scheduled_plan ?? null : snap.scheduledPlan;
  if (scheduled && plan && scheduled === plan) scheduled = null;

  await db.query(`
    INSERT INTO subscriptions (
      account_id, stripe_subscription_id, stripe_schedule_id, status, plan,
      current_period_start, current_period_end, cancel_at_period_end, scheduled_plan,
      pending_update, synced_at
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, now())
    ON CONFLICT (account_id) DO UPDATE SET
      stripe_subscription_id = COALESCE(EXCLUDED.stripe_subscription_id, subscriptions.stripe_subscription_id),
      stripe_schedule_id = EXCLUDED.stripe_schedule_id,
      status = EXCLUDED.status,
      plan = EXCLUDED.plan,
      current_period_start = EXCLUDED.current_period_start,
      current_period_end = EXCLUDED.current_period_end,
      cancel_at_period_end = EXCLUDED.cancel_at_period_end,
      scheduled_plan = EXCLUDED.scheduled_plan,
      pending_update = EXCLUDED.pending_update,
      synced_at = now()
  `, [
    accountId,
    snap.subscriptionId,
    snap.scheduleId,
    snap.status,
    plan,
    snap.periodStart,
    snap.periodEnd,
    snap.cancelAtPeriodEnd,
    scheduled,
    snap.pendingUpdate === null || snap.pendingUpdate === undefined ? null : JSON.stringify(snap.pendingUpdate),
  ]);
}

export async function setScheduledPlan(accountId: string, plan: PaidPlan | null, scheduleId: string | null) {
  await database().query(`
    UPDATE subscriptions
    SET scheduled_plan = $2, stripe_schedule_id = COALESCE($3, stripe_schedule_id), synced_at = now()
    WHERE account_id = $1
  `, [accountId, plan, scheduleId]);
}

/**
 * Opens a paid period or raises its limit. A repeated invoice or an older event
 * for the same period does not reset usage. A mid-cycle upgrade keeps the period
 * and only increases the limit.
 */
export async function applyPaidInvoice(db: Sql, invoice: PaidInvoice) {
  const effect = invoiceEffect(invoice.reason);
  if (effect === "ignore") return "ignored" as const;
  if (!(invoice.periodEnd > invoice.periodStart)) return "ignored" as const;

  const seen = await db.query(`SELECT 1 FROM paid_periods WHERE invoice_id = $1`, [invoice.invoiceId]);
  if (seen.rows.length) return "duplicate" as const;

  const sameStart = await db.query<{ id: string; interview_limit: number }>(`
    SELECT id, interview_limit FROM paid_periods
    WHERE account_id = $1 AND stripe_subscription_id = $2 AND period_start = $3
  `, [invoice.accountId, invoice.subscriptionId, invoice.periodStart]);
  const limit = interviewLimit(invoice.plan);

  if (effect === "raise_limit") {
    const current = sameStart.rows[0] ?? await openPeriod(db, invoice.accountId, invoice.subscriptionId);
    if (current && limit > Number(current.interview_limit)) {
      await db.query(`
        UPDATE paid_periods SET plan = $2, interview_limit = $3 WHERE id = $1
      `, [current.id, invoice.plan, limit]);
      return "raised" as const;
    }
    if (current) return "kept" as const;
  } else if (sameStart.rows.length) {
    return "kept" as const;
  }

  await db.query(`
    INSERT INTO paid_periods (
      account_id, stripe_subscription_id, plan, interview_limit, period_start, period_end, invoice_id
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7)
  `, [
    invoice.accountId,
    invoice.subscriptionId,
    invoice.plan,
    limit,
    invoice.periodStart,
    invoice.periodEnd,
    invoice.invoiceId,
  ]);
  if (invoice.reason === "subscription_create") {
    await db.query(`
      INSERT INTO interview_events (account_id, kind) VALUES ($1, 'checkout_succeeded')
    `, [invoice.accountId]);
  }
  return "opened" as const;
}

async function openPeriod(db: Sql, accountId: string, subscriptionId: string) {
  const { rows } = await db.query<{ id: string; interview_limit: number }>(`
    SELECT id, interview_limit FROM paid_periods
    WHERE account_id = $1 AND stripe_subscription_id = $2 AND period_end > now()
    ORDER BY period_start DESC
    LIMIT 1
  `, [accountId, subscriptionId]);
  return rows[0] ?? null;
}

export async function accountIdForCustomer(db: Sql, customerId: string) {
  const { rows } = await db.query<{ account_id: string }>(`
    SELECT account_id FROM billing_customers WHERE stripe_customer_id = $1
  `, [customerId]);
  return rows[0]?.account_id ?? null;
}

export async function loadBilling(accountId: string) {
  const { rows } = await database().query<{
    customerId: string | null;
    subscriptionId: string | null;
    scheduleId: string | null;
    status: string | null;
    plan: PlanName | null;
    itemReady: boolean;
  }>(`
    SELECT c.stripe_customer_id AS "customerId",
      s.stripe_subscription_id AS "subscriptionId",
      s.stripe_schedule_id AS "scheduleId",
      s.status, s.plan,
      true AS "itemReady"
    FROM accounts a
    LEFT JOIN billing_customers c ON c.account_id = a.id
    LEFT JOIN subscriptions s ON s.account_id = a.id
    WHERE a.id = $1
  `, [accountId]);
  return rows[0] ?? null;
}

export async function withBillingTransaction<T>(run: (client: PoolClient) => Promise<T>) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
