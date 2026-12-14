import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { applyPaidInvoice, claimStripeEvent, markStripeEvent, syncSubscription } from "./billing-sync.ts";
import { entitlementAt } from "./interview-store.ts";
import { interviewsLeft } from "./plans.ts";
import { database } from "./pool.ts";

after(async () => {
  if (process.env.DATABASE_URL) await database().end();
});

test("paid periods survive duplicate events, upgrades, downgrades and a missed renewal", async (t) => {
  if (!process.env.DATABASE_URL) return t.skip();
  const db = database();
  const ready = await db.query<{ name: string | null }>(`SELECT to_regclass('public.paid_periods') AS name`);
  if (!ready.rows[0]?.name) return t.skip();

  const accountId = randomUUID();
  const subscriptionId = `sub_${randomUUID().slice(0, 8)}`;
  const createInvoice = `in_create_${accountId.slice(0, 8)}`;
  const upgradeInvoice = `in_upgrade_${accountId.slice(0, 8)}`;
  const cycleInvoice = `in_cycle_${accountId.slice(0, 8)}`;
  const periodStart = new Date("2026-06-01T00:00:00Z");
  const periodEnd = new Date("2026-07-01T00:00:00Z");
  const nextStart = new Date("2026-07-01T00:00:00Z");
  const nextEnd = new Date("2026-08-01T00:00:00Z");
  const caseId = randomUUID();
  const sessionIds = [randomUUID(), randomUUID(), randomUUID()];
  try {
    await db.query(`INSERT INTO accounts (id, auth_user_id) VALUES ($1, $2)`, [accountId, randomUUID()]);
    await db.query(`
      INSERT INTO interview_cases (id, slug, version, role, target_level, title, brief, probes, criteria_keys, feed_topics)
      VALUES ($1, $2, 1, 'backend', 'mid', 'План', 'Кратко.', '[]'::jsonb, ARRAY['requirements'], '{}')
    `, [caseId, `plan-${randomUUID().slice(0, 8)}`]);

    const opened = await applyPaidInvoice(db, {
      invoiceId: createInvoice,
      accountId,
      subscriptionId,
      plan: "mid",
      reason: "subscription_create",
      periodStart,
      periodEnd,
    });
    assert.equal(opened, "opened");
    const duplicate = await applyPaidInvoice(db, {
      invoiceId: createInvoice,
      accountId,
      subscriptionId,
      plan: "senior",
      reason: "subscription_create",
      periodStart,
      periodEnd,
    });
    assert.equal(duplicate, "duplicate");

    const { rows: periodRows } = await db.query<{ id: string }>(`
      SELECT id FROM paid_periods WHERE account_id = $1
    `, [accountId]);
    assert.equal(periodRows.length, 1);
    for (const sessionId of sessionIds) {
      await db.query(`
        INSERT INTO interview_sessions (
          id, account_id, kind, role, target_level, case_id, rubric_version, duration_s,
          state, active_ms, finished_at
        )
        VALUES ($1, $2, 'paid', 'backend', 'mid', $3, 1, 1200, 'finished', 0, now())
      `, [sessionId, accountId, caseId]);
      await db.query(`
        INSERT INTO interview_usage (account_id, session_id, kind, paid_period_id)
        VALUES ($1, $2, 'paid', $3)
      `, [accountId, sessionId, periodRows[0].id]);
    }

    const raised = await applyPaidInvoice(db, {
      invoiceId: upgradeInvoice,
      accountId,
      subscriptionId,
      plan: "senior",
      reason: "subscription_update",
      periodStart,
      periodEnd,
    });
    assert.equal(raised, "raised");
    const during = await entitlementAt(accountId, new Date("2026-06-15T00:00:00Z"));
    assert.equal(during.plan, "senior");
    assert.equal(during.paidLimit, 8);
    assert.equal(interviewsLeft(during.paidLimit, during.paidUsed), 5);

    await syncSubscription(db, accountId, {
      customerId: `cus_${accountId.slice(0, 8)}`,
      subscriptionId,
      status: "active",
      plan: "mid",
      periodStart,
      periodEnd,
      cancelAtPeriodEnd: false,
      pendingUpdate: { plan: "senior" },
      scheduleId: null,
    });
    const still = await entitlementAt(accountId, new Date("2026-06-16T00:00:00Z"));
    assert.equal(still.plan, "senior");
    assert.equal(still.paidUsed, 3);

    const renewed = await applyPaidInvoice(db, {
      invoiceId: cycleInvoice,
      accountId,
      subscriptionId,
      plan: "mid",
      reason: "subscription_cycle",
      periodStart: nextStart,
      periodEnd: nextEnd,
    });
    assert.equal(renewed, "opened");
    const next = await entitlementAt(accountId, new Date("2026-07-02T00:00:00Z"));
    assert.equal(next.plan, "mid");
    assert.equal(next.paidLimit, 4);
    assert.equal(next.paidUsed, 0);
    const firstStill = await db.query<{ plan: string; interview_limit: number }>(`
      SELECT plan, interview_limit FROM paid_periods
      WHERE account_id = $1 AND period_start = $2
    `, [accountId, periodStart]);
    assert.equal(firstStill.rows.length, 1);
    assert.equal(firstStill.rows[0].plan, "senior");
    assert.equal(Number(firstStill.rows[0].interview_limit), 8);

    await syncSubscription(db, accountId, {
      customerId: `cus_${accountId.slice(0, 8)}`,
      subscriptionId,
      status: "active",
      plan: "senior",
      periodStart: nextStart,
      periodEnd: nextEnd,
      cancelAtPeriodEnd: true,
      pendingUpdate: null,
      scheduleId: null,
      scheduledPlan: null,
    });
    const lapsed = await entitlementAt(accountId, new Date("2026-08-02T00:00:00Z"));
    assert.equal(lapsed.plan, "junior");
    const history = await db.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM interview_sessions WHERE account_id = $1 AND state = 'finished'
    `, [accountId]);
    assert.equal(history.rows[0].count, 3);
  } finally {
    await db.query(`DELETE FROM interview_usage WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM interview_events WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM interview_sessions WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM paid_periods WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM subscriptions WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM billing_customers WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM interview_cases WHERE id = $1`, [caseId]);
    await db.query(`DELETE FROM accounts WHERE id = $1`, [accountId]);
  }
});

test("a repeated stripe event does not run twice, and an upgrade invoice before the first one still opens one period", async (t) => {
  if (!process.env.DATABASE_URL) return t.skip();
  const db = database();
  const ready = await db.query<{ name: string | null }>(`SELECT to_regclass('public.stripe_events') AS name`);
  if (!ready.rows[0]?.name) return t.skip();

  const eventId = `evt_${randomUUID()}`;
  const accountId = randomUUID();
  const subscriptionId = `sub_${randomUUID().slice(0, 8)}`;
  const periodStart = new Date("2026-09-01T00:00:00Z");
  const periodEnd = new Date("2026-10-01T00:00:00Z");
  try {
    assert.equal(await claimStripeEvent(db, eventId, "invoice.paid"), "fresh");
    assert.equal(await claimStripeEvent(db, eventId, "invoice.paid"), "retry");
    await markStripeEvent(db, eventId);
    assert.equal(await claimStripeEvent(db, eventId, "invoice.paid"), "done");

    await db.query(`INSERT INTO accounts (id, auth_user_id) VALUES ($1, $2)`, [accountId, randomUUID()]);
    await applyPaidInvoice(db, {
      invoiceId: `in_up_${accountId.slice(0, 8)}`,
      accountId,
      subscriptionId,
      plan: "senior",
      reason: "subscription_update",
      periodStart,
      periodEnd,
    });
    const second = await applyPaidInvoice(db, {
      invoiceId: `in_new_${accountId.slice(0, 8)}`,
      accountId,
      subscriptionId,
      plan: "mid",
      reason: "subscription_create",
      periodStart,
      periodEnd,
    });
    assert.equal(second, "kept");
    const { rows } = await db.query<{ count: number; plan: string; interview_limit: number }>(`
      SELECT COUNT(*)::int AS count, MAX(plan) AS plan, MAX(interview_limit) AS interview_limit
      FROM paid_periods WHERE account_id = $1
    `, [accountId]);
    assert.equal(rows[0].count, 1);
    assert.equal(rows[0].plan, "senior");
    assert.equal(Number(rows[0].interview_limit), 8);
  } finally {
    await db.query(`DELETE FROM stripe_events WHERE id = $1`, [eventId]);
    await db.query(`DELETE FROM interview_events WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM paid_periods WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM accounts WHERE id = $1`, [accountId]);
  }
});
