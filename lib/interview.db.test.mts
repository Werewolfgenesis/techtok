import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { acceptCandidateTurn, recordFailedTurn } from "./interview-store.ts";
import { database } from "./pool.ts";

after(async () => {
  if (process.env.DATABASE_URL) await database().end();
});

test("one account can spend the free interview once, and a retry does not spend it again", async (t) => {
  if (!process.env.DATABASE_URL) return t.skip();
  const db = database();
  const ready = await db.query<{ name: string | null }>(`SELECT to_regclass('public.interview_usage') AS name`);
  if (!ready.rows[0]?.name) return t.skip();

  const accountId = randomUUID();
  const caseId = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  const slug = `quota-${randomUUID().slice(0, 8)}`;
  try {
    await db.query(`INSERT INTO accounts (id, auth_user_id) VALUES ($1, $2)`, [accountId, randomUUID()]);
    await db.query(`
      INSERT INTO interview_rubrics (role, target_level, version, criteria)
      VALUES ('backend', 'junior', 1, '[{"key":"requirements","title":"Изясняване","expect":"Пита."}]'::jsonb)
      ON CONFLICT DO NOTHING
    `);
    await db.query(`
      INSERT INTO interview_cases (id, slug, version, role, target_level, title, brief, probes, criteria_keys, feed_topics)
      VALUES ($1, $2, 1, 'backend', 'junior', 'Квота', 'Кратко.', '[]'::jsonb, ARRAY['requirements'], ARRAY['Бази данни'])
    `, [caseId, slug]);
    await db.query(`
      INSERT INTO interview_sessions (
        id, account_id, kind, role, target_level, case_id, rubric_version, duration_s, state, active_since
      )
      VALUES ($1, $2, 'trial', 'backend', 'junior', $3, 1, 300, 'active', now())
    `, [first, accountId, caseId]);

    const raced = await Promise.allSettled([
      acceptCandidateTurn(accountId, first, { text: "Ползвам същия ключ за идемпотентност.", idempotencyKey: "first", source: "text" }),
      acceptCandidateTurn(accountId, first, { text: "Втори отговор от същото интервю.", idempotencyKey: "second", source: "text" }),
    ]);
    assert.equal(raced.filter((result) => result.status === "fulfilled").length, 2);
    const usage = await db.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM interview_usage WHERE account_id = $1
    `, [accountId]);
    assert.equal(usage.rows[0].count, 1);

    const again = await acceptCandidateTurn(accountId, first, {
      text: "Друг текст със същия ключ.",
      idempotencyKey: "first",
      source: "text",
    });
    assert.equal(again.duplicate, true);
    const turns = await db.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM interview_turns
      WHERE session_id = $1 AND author = 'candidate' AND status = 'accepted'
    `, [first]);
    assert.equal(turns.rows[0].count, 2);

    await db.query(`
      UPDATE interview_sessions
      SET state = 'finished', active_since = NULL, finished_at = now(), end_reason = 'early'
      WHERE id = $1
    `, [first]);
    await db.query(`
      INSERT INTO interview_sessions (
        id, account_id, kind, role, target_level, case_id, rubric_version, duration_s, state, active_since
      )
      VALUES ($1, $2, 'trial', 'backend', 'junior', $3, 1, 300, 'active', now())
    `, [second, accountId, caseId]);
    await assert.rejects(
      () => acceptCandidateTurn(accountId, second, { text: "Нова сесия след използвана проба.", idempotencyKey: "third", source: "text" }),
      (error: unknown) => error instanceof Error && error.name === "InterviewError",
    );
    const still = await db.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM interview_usage WHERE account_id = $1
    `, [accountId]);
    assert.equal(still.rows[0].count, 1);
  } finally {
    await db.query(`DELETE FROM interview_turns WHERE session_id IN ($1, $2)`, [first, second]);
    await db.query(`DELETE FROM interview_usage WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM interview_events WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM interview_sessions WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM interview_cases WHERE id = $1`, [caseId]);
    await db.query(`DELETE FROM accounts WHERE id = $1`, [accountId]);
  }
});

test("a failed voice turn does not spend the trial, and the following text does", async (t) => {
  if (!process.env.DATABASE_URL) return t.skip();
  const db = database();
  const ready = await db.query<{ name: string | null }>(`SELECT to_regclass('public.interview_usage') AS name`);
  if (!ready.rows[0]?.name) return t.skip();

  const accountId = randomUUID();
  const caseId = randomUUID();
  const sessionId = randomUUID();
  const slug = `voice-${randomUUID().slice(0, 8)}`;
  try {
    await db.query(`INSERT INTO accounts (id, auth_user_id) VALUES ($1, $2)`, [accountId, randomUUID()]);
    await db.query(`
      INSERT INTO interview_cases (id, slug, version, role, target_level, title, brief, probes, criteria_keys, feed_topics)
      VALUES ($1, $2, 1, 'backend', 'junior', 'Глас', 'Кратко.', '[]'::jsonb, ARRAY['requirements'], ARRAY['Бази данни'])
    `, [caseId, slug]);
    await db.query(`
      INSERT INTO interview_sessions (
        id, account_id, kind, role, target_level, case_id, rubric_version, duration_s, state, active_since
      )
      VALUES ($1, $2, 'trial', 'backend', 'junior', $3, 1, 300, 'active', now())
    `, [sessionId, accountId, caseId]);
    await recordFailedTurn(accountId, sessionId, "voice-1");
    const before = await db.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM interview_usage WHERE account_id = $1
    `, [accountId]);
    assert.equal(before.rows[0].count, 0);
    await acceptCandidateTurn(accountId, sessionId, {
      text: "Същият ключ за идемпотентност пази повторението.",
      idempotencyKey: "text-1",
      source: "text",
    });
    const after = await db.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count FROM interview_usage WHERE account_id = $1 AND kind = 'trial'
    `, [accountId]);
    assert.equal(after.rows[0].count, 1);
  } finally {
    await db.query(`DELETE FROM interview_turns WHERE session_id = $1`, [sessionId]);
    await db.query(`DELETE FROM interview_usage WHERE session_id = $1`, [sessionId]);
    await db.query(`DELETE FROM interview_events WHERE account_id = $1`, [accountId]);
    await db.query(`DELETE FROM interview_sessions WHERE id = $1`, [sessionId]);
    await db.query(`DELETE FROM interview_cases WHERE id = $1`, [caseId]);
    await db.query(`DELETE FROM accounts WHERE id = $1`, [accountId]);
  }
});
