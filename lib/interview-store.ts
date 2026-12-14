import type { PoolClient, QueryResult, QueryResultRow } from "pg";
import { levelFor } from "./selection.ts";
import { database } from "./pool.ts";
import {
  canResumeSession,
  CHECKOUT_HOLD_MS,
  CONTEXT_TURNS,
  idleThresholdMs,
  interviewsLeft,
  isRole,
  isTargetLevel,
  LEVEL_LABEL,
  MAX_CANDIDATE_TURNS,
  OVERALL_LABEL,
  pickCase,
  PLAN_PRICE_EUR,
  PLANS,
  ROLE_LABEL,
  startAllowance,
  TURN_TEXT_MAX,
  usageCostEur,
  type Overall,
  type PlanName,
  type Role,
  type SessionKind,
  type TargetLevel,
} from "./plans.ts";
import { foldUntil, projectClock, type ClockSnap, type ClockState } from "./interview-clock.ts";
import {
  feedbackPrompt,
  interviewerContents,
  openingLine,
  parseFeedback,
  parseQuestion,
  type FeedbackDraft,
  type RubricCriterion,
} from "./interview-ai.ts";
import { completeChat, modelNames, ModelRequestError, type ModelUsage } from "./models.ts";

export type InterviewCode =
  | "not_found"
  | "locked"
  | "quota"
  | "invalid"
  | "forbidden"
  | "expired"
  | "unavailable";

export class InterviewError extends Error {
  code: InterviewCode;

  constructor(code: InterviewCode, message: string) {
    super(message);
    this.name = "InterviewError";
    this.code = code;
  }
}

export function interviewStatus(error: InterviewError) {
  if (error.code === "not_found") return 404;
  if (error.code === "invalid") return 400;
  if (error.code === "quota" || error.code === "forbidden") return 403;
  if (error.code === "unavailable") return 503;
  return 409;
}

type SessionRow = {
  id: string;
  account_id: string;
  kind: SessionKind;
  role: Role;
  target_level: TargetLevel;
  case_id: string;
  rubric_version: number;
  duration_s: number;
  state: ClockState;
  active_ms: number;
  active_since: Date | null;
  last_activity_at: Date;
  end_reason: "time" | "early" | null;
  created_at: Date;
  finished_at: Date | null;
};

const sessionColumns = `
  id, account_id, kind, role, target_level, case_id, rubric_version, duration_s, state,
  active_ms, active_since, last_activity_at, end_reason, created_at, finished_at
`;

type Sql = {
  query<T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<T>>;
};

export async function withTransaction<T>(run: (client: PoolClient) => Promise<T>) {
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

export async function loadEntitlement(accountId: string) {
  const now = new Date();
  const [access, open, combinations, subscription] = await Promise.all([
    entitlement(database(), accountId, now),
    database().query<{ id: string; state: ClockState }>(`
      SELECT id, state FROM interview_sessions
      WHERE account_id = $1 AND state IN ('active', 'paused', 'finalizing')
    `, [accountId]),
    database().query<{ role: string; target_level: string }>(`
      SELECT DISTINCT role, target_level
      FROM interview_cases
      WHERE active
      ORDER BY role, target_level
    `),
    database().query<{
      status: string;
      plan: string | null;
      cancelAtPeriodEnd: boolean;
      scheduledPlan: string | null;
      pending: boolean;
      checkoutStartedAt: Date | null;
    }>(`
      SELECT status, plan, cancel_at_period_end AS "cancelAtPeriodEnd",
        scheduled_plan AS "scheduledPlan", pending_update IS NOT NULL AS pending,
        checkout_started_at AS "checkoutStartedAt"
      FROM subscriptions WHERE account_id = $1
    `, [accountId]),
  ]);
  const plan = access.plan;
  const sub = subscription.rows[0] ?? null;
  const checkoutPending = Boolean(
    sub?.status === "checkout"
    && sub.checkoutStartedAt
    && now.getTime() - new Date(sub.checkoutStartedAt).getTime() < CHECKOUT_HOLD_MS,
  );
  return {
    plan,
    planLabel: plan === "junior" ? "Junior" : LEVEL_LABEL[plan],
    trialUsed: access.trialUsed,
    limit: plan === "junior" ? PLANS.junior.trial : access.paidLimit,
    used: plan === "junior" ? (access.trialUsed ? 1 : 0) : access.paidUsed,
    remaining: plan === "junior"
      ? (access.trialUsed ? 0 : 1)
      : interviewsLeft(access.paidLimit, access.paidUsed),
    periodEnd: access.periodEnd,
    durations: allowedMinutes(plan),
    prices: PLAN_PRICE_EUR,
    combinations: combinations.rows.flatMap((row) => (
      isRole(row.role) && isTargetLevel(row.target_level)
        ? [{ role: row.role, level: row.target_level, roleLabel: ROLE_LABEL[row.role], levelLabel: LEVEL_LABEL[row.target_level] }]
        : []
    )),
    openSession: open.rows[0] ? { id: open.rows[0].id, state: open.rows[0].state } : null,
    subscription: sub ? {
      status: sub.status,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      scheduledPlan: isTargetLevel(sub.scheduledPlan) ? sub.scheduledPlan : null,
      pendingUpdate: sub.pending,
    } : null,
    checkoutPending,
  };
}

function allowedMinutes(plan: PlanName) {
  const max = PLANS[plan].maxMinutes;
  return [5, 10, 20, 45].filter((minutes) => minutes <= max);
}

export async function skillHints(feedSessionId: string | null, role: Role, level: TargetLevel) {
  const { rows } = await database().query<{ topic: string }>(`
    SELECT DISTINCT topic
    FROM interview_cases, unnest(feed_topics) AS topic
    WHERE active AND role = $1
    ORDER BY topic
  `, [role]);
  if (!feedSessionId || !rows.length) return [];
  const skills = await database().query<{ topic: string; rating: number; observations: number }>(`
    SELECT topic, rating, observations FROM topic_skill
    WHERE session_id = $1 AND topic = ANY($2::text[])
  `, [feedSessionId, rows.map((row) => row.topic)]);
  const byTopic = new Map(skills.rows.map((row) => [row.topic, row]));
  const chosen = LEVEL_LABEL[level];
  const hints = [];
  for (const { topic } of rows) {
    const skill = byTopic.get(topic);
    const observations = skill ? Number(skill.observations) : 0;
    if (!skill || observations <= 0) continue;
    const shown = levelFor({ rating: Number(skill.rating), observations });
    if (shown.kind === "calibrating") {
      hints.push({
        topic,
        kind: "calibrating" as const,
        message: `По „${topic}“ оценката още се калибрира.`,
      });
      continue;
    }
    if (shown.label !== chosen) {
      hints.push({
        topic,
        kind: "mismatch" as const,
        level: shown.label,
        message: `Избра ${chosen} ${ROLE_LABEL[role]}. По „${topic}“ текущите ти отговори сочат ${shown.label}.`,
      });
    }
  }
  return hints;
}

export async function startSession(accountId: string, input: {
  role: Role;
  level: TargetLevel;
  durationMinutes: number;
}) {
  const result = await withTransaction<{
    id: string;
    existing: boolean;
  } | {
    error: "duration" | "quota";
    plan: PlanName;
  }>(async (client) => {
    await lockAccount(client, accountId);
    const access = await entitlement(client, accountId, new Date());
    const allowance = startAllowance({
      plan: access.plan,
      trialUsed: access.trialUsed,
      paidLimit: access.paidLimit,
      paidUsed: access.paidUsed,
      durationMinutes: input.durationMinutes,
    });
    const open = await lockOpenSession(client, accountId);
    if (open) {
      const counted = await hasUsage(client, open.id);
      if (counted || open.state === "finalizing") return { id: open.id, existing: true as const };
      const same = open.role === input.role
        && open.target_level === input.level
        && open.duration_s === input.durationMinutes * 60;
      if (!allowance.ok) {
        if (allowance.reason === "quota") await closeEmpty(client, open, "early");
        return { error: allowance.reason, plan: access.plan };
      }
      if (same) return { id: open.id, existing: true as const };
      await closeEmpty(client, open, "early");
    }
    if (!allowance.ok) return { error: allowance.reason, plan: access.plan };

    const chosen = await chooseCase(client, accountId, input.role, input.level);
    if (!chosen) throw new InterviewError("invalid", "Няма казус за тази комбинация.");
    const rubric = await latestRubric(client, input.role, input.level);
    if (!rubric) throw new InterviewError("invalid", "Няма критерии за тази комбинация.");

    await client.query("SAVEPOINT interview_session");
    try {
      const { rows } = await client.query<{ id: string }>(`
        INSERT INTO interview_sessions (
          account_id, kind, role, target_level, case_id, rubric_version, duration_s,
          state, active_since, last_activity_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', now(), now())
        RETURNING id
      `, [
        accountId,
        allowance.kind,
        input.role,
        input.level,
        chosen.id,
        rubric.version,
        input.durationMinutes * 60,
      ]);
      await client.query(`
        INSERT INTO interview_turns (session_id, seq, author, input, content, status)
        VALUES ($1, 0, 'interviewer', 'text', $2, 'accepted')
      `, [rows[0].id, openingLine(chosen.brief)]);
      await client.query("RELEASE SAVEPOINT interview_session");
      return { id: rows[0].id, existing: false as const };
    } catch (error) {
      await client.query("ROLLBACK TO SAVEPOINT interview_session");
      if (isUnique(error) && uniqueName(error) === "interview_sessions_one_open") {
        const winner = await lockOpenSession(client, accountId);
        if (winner) return { id: winner.id, existing: true as const };
      }
      throw error;
    }
  });
  if ("error" in result) {
    throw result.error === "duration"
      ? new InterviewError("invalid", "Тази продължителност не е в плана.")
      : quotaError(result.plan);
  }
  return result;
}

export async function acceptCandidateTurn(accountId: string, sessionId: string, input: {
  text: string;
  idempotencyKey: string;
  source: "text" | "voice";
}) {
  return withTransaction(async (client) => {
    await lockAccount(client, accountId);
    const session = await lockSession(client, accountId, sessionId);
    if (!session) throw new InterviewError("not_found", "Интервюто не е намерено.");
    if (session.state === "finalizing" || session.state === "finished") {
      throw new InterviewError("locked", "Интервюто е приключено.");
    }

    const prior = await turnByKey(client, sessionId, input.idempotencyKey);
    if (prior?.status === "accepted") {
      const follow = await client.query(`
        SELECT 1 FROM interview_turns
        WHERE session_id = $1 AND seq = $2 AND author = 'interviewer' AND status = 'accepted'
      `, [sessionId, prior.seq + 1]);
      return { turnId: prior.id, seq: prior.seq, duplicate: true, needsReply: follow.rowCount === 0, expired: false };
    }
    if (prior?.status === "failed") {
      await client.query(`DELETE FROM interview_turns WHERE id = $1`, [prior.id]);
    }

    const text = input.text.trim();
    if (!text || text.length > TURN_TEXT_MAX) {
      throw new InterviewError("invalid", "Отговорът е празен или е твърде дълъг.");
    }
    const accepted = await acceptedCount(client, sessionId);
    if (accepted >= MAX_CANDIDATE_TURNS) {
      throw new InterviewError("invalid", "Достигна максималния брой отговори. Приключи, за да видиш обратната връзка.");
    }

    const now = Date.now();
    const clock = await syncClock(client, session, now);
    if (clock.timedOut) {
      await finishLocked(client, session, "time", clock.activeMs);
      return { turnId: "", seq: -1, duplicate: false, needsReply: false, expired: true };
    }
    if (session.state === "paused") {
      await resumeLocked(client, session, new Date(now));
    }

    if (accepted === 0) await consumeQuota(client, session);

    const seq = await nextSeq(client, sessionId);
    const inserted = await client.query<{ id: string }>(`
      INSERT INTO interview_turns (session_id, seq, author, input, content, idempotency_key, status)
      VALUES ($1, $2, 'candidate', $3, $4, $5, 'accepted')
      RETURNING id
    `, [sessionId, seq, input.source, text, input.idempotencyKey]);
    await client.query(`
      UPDATE interview_sessions
      SET last_activity_at = now(),
          active_since = COALESCE(active_since, now()),
          state = 'active'
      WHERE id = $1
    `, [sessionId]);
    return { turnId: inserted.rows[0].id, seq, duplicate: false, needsReply: true, expired: false };
  });
}

export async function recordFailedTurn(accountId: string, sessionId: string, idempotencyKey: string) {
  await withTransaction(async (client) => {
    const session = await lockSession(client, accountId, sessionId);
    if (!session || session.state === "finished" || session.state === "finalizing") return;
    const prior = await turnByKey(client, sessionId, idempotencyKey);
    if (prior) return;
    const seq = await nextSeq(client, sessionId);
    await client.query(`
      INSERT INTO interview_turns (session_id, seq, author, input, content, idempotency_key, status)
      VALUES ($1, $2, 'candidate', 'voice', '', $3, 'failed')
    `, [sessionId, seq, idempotencyKey]);
  });
}

export async function ensureInterviewerReply(sessionId: string) {
  const context = await loadAiContext(sessionId);
  if (!context || context.state === "finished" || context.state === "finalizing") return;
  if (context.turns.at(-1)?.author === "interviewer") return;
  await pauseForModel(sessionId);
  try {
    const names = modelNames();
    const result = await completeChat(names.interviewer, interviewerContents({
      roleLabel: ROLE_LABEL[context.role],
      levelLabel: LEVEL_LABEL[context.level],
      title: context.title,
      brief: context.brief,
      probes: context.probes,
      criteria: context.criteria,
      turns: context.turns.slice(-CONTEXT_TURNS),
    }), 0.4);
    const parsed = parseQuestion(result.json);
    if ("error" in parsed) throw new InterviewError("unavailable", "Не успях да задам следващия въпрос. Опитай пак.");
    await recordAiUsage(sessionId, "turn", names.interviewer, result.usage, null);
    await appendInterviewerTurn(sessionId, parsed.question);
  } catch (error) {
    if (error instanceof InterviewError) throw error;
    if (error instanceof ModelRequestError) {
      throw new InterviewError("unavailable", "Не успях да задам следващия въпрос. Опитай пак.");
    }
    throw error;
  } finally {
    await resumeAfterModel(sessionId);
  }
}

export async function finishSession(accountId: string, sessionId: string, reason: "time" | "early") {
  return withTransaction(async (client) => {
    await lockAccount(client, accountId);
    const session = await lockSession(client, accountId, sessionId);
    if (!session) throw new InterviewError("not_found", "Интервюто не е намерено.");
    const clock = await syncClock(client, session, Date.now());
    if (session.state === "finalizing" || session.state === "finished") {
      await requeueFailed(client, session);
      return;
    }
    const accepted = await acceptedCount(client, sessionId);
    if (accepted === 0 && reason === "early" && !clock.timedOut) {
      throw new InterviewError("invalid", "Приключването е достъпно след първия отговор.");
    }
    await finishLocked(client, session, reason === "time" || clock.timedOut ? "time" : "early", clock.activeMs);
  });
}

export async function heartbeat(accountId: string, sessionId: string) {
  return withTransaction(async (client) => {
    const session = await lockSession(client, accountId, sessionId);
    if (!session) throw new InterviewError("not_found", "Интервюто не е намерено.");
    const clock = await syncClock(client, session, Date.now());
    if (clock.timedOut && (session.state === "active" || session.state === "paused")) {
      await finishLocked(client, session, "time", clock.activeMs);
      return clockView(session, 0);
    }
    if (session.state === "finished" || session.state === "finalizing") return clockView(session, clock.remainingMs);
    if (session.state === "paused") {
      await resumeLocked(client, session, new Date());
    } else if (session.active_since) {
      await client.query(`UPDATE interview_sessions SET last_activity_at = now() WHERE id = $1`, [sessionId]);
    }
    const fresh = await lockSession(client, accountId, sessionId);
    const next = projectClock(toSnap(fresh ?? session), Date.now(), idleThresholdMs());
    return clockView(fresh ?? session, next.remainingMs);
  });
}

export async function pauseSession(accountId: string, sessionId: string) {
  await withTransaction(async (client) => {
    const session = await lockSession(client, accountId, sessionId);
    if (!session || session.state !== "active") return;
    const activeMs = foldUntil(toSnap(session), Date.now());
    await client.query(`
      UPDATE interview_sessions
      SET state = 'paused', active_ms = $2, active_since = NULL, last_activity_at = now()
      WHERE id = $1 AND state = 'active'
    `, [sessionId, activeMs]);
  });
}

export async function resumeSession(accountId: string, sessionId: string) {
  const result = await withTransaction(async (client) => {
    await lockAccount(client, accountId);
    const session = await lockSession(client, accountId, sessionId);
    if (!session) throw new InterviewError("not_found", "Интервюто не е намерено.");
    if (session.state === "finished" || session.state === "finalizing") {
      throw new InterviewError("locked", "Интервюто е приключено.");
    }
    const clock = await syncClock(client, session, Date.now());
    if (clock.timedOut) {
      await finishLocked(client, session, "time", clock.activeMs);
      return { id: sessionId, expired: true };
    }
    await resumeLocked(client, session, new Date());
    return { id: sessionId, expired: false };
  });
  if (result.expired) throw new InterviewError("expired", "Времето на интервюто изтече.");
  return { id: result.id };
}

export async function loadHistory(accountId: string) {
  const { rows } = await database().query<{
    id: string;
    role: string;
    targetLevel: string;
    title: string;
    state: string;
    createdAt: Date;
    finishedAt: Date | null;
    overall: Overall | null;
  }>(`
    SELECT s.id, s.role, s.target_level AS "targetLevel", c.title, s.state,
      s.created_at AS "createdAt", s.finished_at AS "finishedAt", f.overall
    FROM interview_sessions s
    JOIN interview_cases c ON c.id = s.case_id
    LEFT JOIN interview_feedback f ON f.session_id = s.id AND f.status = 'done'
    WHERE s.account_id = $1 AND s.state = 'finished'
      AND EXISTS (
        SELECT 1 FROM interview_turns t
        WHERE t.session_id = s.id AND t.author = 'candidate' AND t.status = 'accepted'
      )
    ORDER BY s.created_at DESC
    LIMIT 50
  `, [accountId]);
  return rows.flatMap((row) => {
    if (!isRole(row.role) || !isTargetLevel(row.targetLevel)) return [];
    return [{
      id: row.id,
      role: row.role,
      roleLabel: ROLE_LABEL[row.role],
      targetLevel: row.targetLevel,
      levelLabel: LEVEL_LABEL[row.targetLevel],
      title: row.title,
      state: row.state,
      createdAt: row.createdAt,
      finishedAt: row.finishedAt,
      overall: row.overall,
      overallLabel: row.overall ? OVERALL_LABEL[row.overall] : null,
    }];
  });
}

export async function loadSessionView(accountId: string, sessionId: string) {
  const session = await readSession(database(), accountId, sessionId);
  if (!session) return null;
  let clock = projectClock(toSnap(session), Date.now(), idleThresholdMs());
  if (clock.changed) {
    await database().query(`
      UPDATE interview_sessions
      SET state = $2, active_ms = $3, active_since = NULL
      WHERE id = $1 AND state = 'active'
    `, [sessionId, clock.state, clock.activeMs]);
    session.state = clock.state;
    session.active_ms = clock.activeMs;
    session.active_since = null;
    clock = projectClock(toSnap(session), Date.now(), idleThresholdMs());
  }
  const [turns, feedback, caseRow, access] = await Promise.all([
    database().query<{
      id: string;
      seq: number;
      author: "interviewer" | "candidate";
      input: "text" | "voice";
      content: string;
      status: "accepted" | "failed";
    }>(`
      SELECT id, seq, author, input, content, status
      FROM interview_turns WHERE session_id = $1 ORDER BY seq
    `, [sessionId]),
    database().query<{
      status: string;
      overall: Overall | null;
      coverage: { key: string; covered: boolean }[] | null;
      criteria: { key: string; title: string; assessment: string; examples: string[] }[] | null;
      strengths: string | null;
      gaps: string | null;
      nextSteps: string | null;
    }>(`
      SELECT status, overall, coverage, criteria, strengths, gaps, next_steps AS "nextSteps"
      FROM interview_feedback WHERE session_id = $1
    `, [sessionId]),
    database().query<{ title: string; criteriaKeys: string[] }>(`
      SELECT title, criteria_keys AS "criteriaKeys" FROM interview_cases WHERE id = $1
    `, [session.case_id]),
    entitlement(database(), accountId, new Date()),
  ]);
  const score = feedback.rows[0] ?? null;
  const comparison = score?.status === "done"
    ? await loadComparison(accountId, session, caseRow.rows[0]?.criteriaKeys ?? [], score.criteria ?? [])
    : null;
  const acceptedAnswers = turns.rows.filter((turn) => turn.author === "candidate" && turn.status === "accepted").length;
  return {
    id: session.id,
    role: session.role,
    roleLabel: ROLE_LABEL[session.role],
    targetLevel: session.target_level,
    levelLabel: LEVEL_LABEL[session.target_level],
    kind: session.kind,
    state: session.state,
    title: caseRow.rows[0]?.title ?? "",
    durationMinutes: session.duration_s / 60,
    remainingMs: clock.remainingMs,
    serverNow: new Date().toISOString(),
    endReason: session.end_reason,
    turns: turns.rows,
    acceptedAnswers,
    canAnswer: (session.state === "active" || session.state === "paused") && !clock.timedOut,
    canFinish: acceptedAnswers > 0 && (session.state === "active" || session.state === "paused"),
    canResume: canResumeSession(access.plan, { kind: session.kind, durationMinutes: session.duration_s / 60 }),
    feedback: score ? {
      status: score.status,
      overall: score.overall,
      overallLabel: score.overall ? OVERALL_LABEL[score.overall] : null,
      coverage: score.coverage,
      criteria: score.criteria,
      strengths: score.strengths,
      gaps: score.gaps,
      nextSteps: score.nextSteps,
    } : null,
    comparison,
  };
}

export async function recordEvent(accountId: string, sessionId: string | null, kind: "feedback_seen" | "offer_seen" | "checkout_succeeded" | "trial_started") {
  await database().query(`
    INSERT INTO interview_events (account_id, session_id, kind)
    SELECT $1, $2, $3
    WHERE NOT EXISTS (
      SELECT 1 FROM interview_events
      WHERE account_id = $1 AND kind = $3 AND session_id IS NOT DISTINCT FROM $2::uuid
    )
  `, [accountId, sessionId, kind]);
}

export async function recordAiUsage(
  sessionId: string,
  operation: "turn" | "transcribe" | "feedback" | "retry",
  model: string,
  usage: ModelUsage,
  audioMs: number | null,
) {
  await database().query(`
    INSERT INTO ai_usage (session_id, operation, model, input_tokens, output_tokens, audio_ms, cost_eur)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
  `, [sessionId, operation, model, usage.inputTokens, usage.outputTokens, audioMs, usageCostEur(usage)]);
}

export async function sweepExpired() {
  const { rows } = await database().query<{ id: string; account_id: string }>(`
    SELECT id, account_id FROM interview_sessions WHERE state IN ('active', 'paused')
  `);
  let finished = 0;
  for (const row of rows) {
    const did = await finishIfTimedOut(row.account_id, row.id);
    if (did) finished += 1;
  }
  return finished;
}

export async function reclaimStuckFeedback() {
  await database().query(`
    UPDATE interview_feedback
    SET status = 'queued', updated_at = now()
    WHERE status = 'processing' AND updated_at < now() - interval '10 minutes'
  `);
}

export async function claimFeedbackJob() {
  const { rows } = await database().query<{ sessionId: string; attempt: number }>(`
    WITH picked AS (
      SELECT session_id FROM interview_feedback
      WHERE status = 'queued'
      ORDER BY updated_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE interview_feedback
    SET status = 'processing', attempt = interview_feedback.attempt + 1, updated_at = now()
    FROM picked
    WHERE interview_feedback.session_id = picked.session_id
    RETURNING interview_feedback.session_id AS "sessionId", interview_feedback.attempt
  `);
  return rows[0] ?? null;
}

export async function scoreFeedbackJob(sessionId: string, attempt: number) {
  const context = await loadAiContext(sessionId);
  if (!context) {
    await markFeedbackFailed(sessionId);
    return;
  }
  const names = modelNames();
  try {
    const result = await completeChat(names.feedback, [{
      role: "user",
      parts: [{ text: feedbackPrompt({
        roleLabel: ROLE_LABEL[context.role],
        levelLabel: LEVEL_LABEL[context.level],
        title: context.title,
        brief: context.brief,
        criteria: context.criteria,
        turns: context.turns,
        early: context.endReason === "early",
      }) }],
    }], 0);
    const parsed = parseFeedback(result.json, context.criteria);
    if ("error" in parsed) throw new ModelRequestError(parsed.error, attempt < 3);
    await recordAiUsage(sessionId, "feedback", names.feedback, result.usage, null);
    await saveFeedback(sessionId, parsed);
  } catch (error) {
    const retryable = error instanceof ModelRequestError && error.retryable && attempt < 3;
    if (retryable) {
      await database().query(`
        UPDATE interview_feedback SET status = 'queued', updated_at = now() WHERE session_id = $1
      `, [sessionId]);
      return "retry" as const;
    }
    await markFeedbackFailed(sessionId);
    return "failed" as const;
  }
  return "done" as const;
}

async function saveFeedback(sessionId: string, draft: FeedbackDraft) {
  await database().query(`
    UPDATE interview_feedback
    SET status = 'done', coverage = $2::jsonb, criteria = $3::jsonb, overall = $4,
        strengths = $5, gaps = $6, next_steps = $7, updated_at = now()
    WHERE session_id = $1
  `, [
    sessionId,
    JSON.stringify(draft.coverage),
    JSON.stringify(draft.criteria),
    draft.overall,
    draft.strengths,
    draft.gaps,
    draft.nextSteps,
  ]);
  await database().query(`
    UPDATE interview_sessions
    SET state = 'finished', finished_at = COALESCE(finished_at, now())
    WHERE id = $1 AND state = 'finalizing'
  `, [sessionId]);
}

async function markFeedbackFailed(sessionId: string) {
  await database().query(`
    UPDATE interview_feedback SET status = 'failed', updated_at = now() WHERE session_id = $1
  `, [sessionId]);
  await database().query(`
    UPDATE interview_sessions
    SET state = 'finished', finished_at = COALESCE(finished_at, now())
    WHERE id = $1 AND state = 'finalizing'
  `, [sessionId]);
}

async function finishIfTimedOut(accountId: string, sessionId: string) {
  return withTransaction(async (client) => {
    const session = await lockSession(client, accountId, sessionId);
    if (!session || (session.state !== "active" && session.state !== "paused")) return false;
    const clock = await syncClock(client, session, Date.now());
    if (!clock.timedOut) return false;
    await finishLocked(client, session, "time", clock.activeMs);
    return true;
  });
}

type Access = {
  plan: PlanName;
  trialUsed: boolean;
  periodId: string | null;
  periodEnd: string | null;
  paidLimit: number;
  paidUsed: number;
};

async function entitlement(db: Sql, accountId: string, now: Date): Promise<Access> {
  const [trial, paid] = await Promise.all([
    db.query<{ used: boolean }>(`
      SELECT EXISTS (
        SELECT 1 FROM interview_usage WHERE account_id = $1 AND kind = 'trial'
      ) AS used
    `, [accountId]),
    db.query<{ id: string; plan: string; interviewLimit: number; used: number; periodEnd: Date }>(`
      SELECT p.id, p.plan, p.interview_limit AS "interviewLimit", p.period_end AS "periodEnd",
        (SELECT COUNT(*)::int FROM interview_usage u WHERE u.paid_period_id = p.id) AS used
      FROM paid_periods p
      WHERE p.account_id = $1 AND p.period_start <= $2 AND p.period_end > $2
      ORDER BY p.period_start DESC
      LIMIT 1
    `, [accountId, now]),
  ]);
  const period = paid.rows[0];
  const plan = period && (period.plan === "mid" || period.plan === "senior") ? period.plan : "junior";
  return {
    plan,
    trialUsed: trial.rows[0]?.used ?? false,
    periodId: period?.id ?? null,
    periodEnd: period ? new Date(period.periodEnd).toISOString() : null,
    paidLimit: period ? Number(period.interviewLimit) : 0,
    paidUsed: period ? Number(period.used) : 0,
  };
}

async function consumeQuota(client: PoolClient, session: SessionRow) {
  if (session.kind === "trial") {
    try {
      await client.query(`
        INSERT INTO interview_usage (account_id, session_id, kind) VALUES ($1, $2, 'trial')
      `, [session.account_id, session.id]);
    } catch (error) {
      if (!isUnique(error)) throw error;
      if (uniqueName(error) === "interview_usage_session_id_key") return;
      throw new InterviewError("quota", "Безплатното интервю вече е използвано.");
    }
    await client.query(`
      INSERT INTO interview_events (account_id, session_id, kind)
      SELECT $1, $2, 'trial_started'
      WHERE NOT EXISTS (
        SELECT 1 FROM interview_events
        WHERE account_id = $1 AND session_id = $2 AND kind = 'trial_started'
      )
    `, [session.account_id, session.id]);
    return;
  }

  const access = await entitlement(client, session.account_id, new Date());
  if (!access.periodId || access.plan === "junior") {
    throw new InterviewError("quota", "Няма активен платен период за това интервю.");
  }
  if (!canResumeSession(access.plan, { kind: "paid", durationMinutes: session.duration_s / 60 })) {
    throw new InterviewError("forbidden", "Текущият план не покрива продължителността на това интервю.");
  }
  if (access.paidUsed >= access.paidLimit) {
    throw new InterviewError("quota", "Няма оставащи интервюта за този период.");
  }
  try {
    await client.query(`
      INSERT INTO interview_usage (account_id, session_id, kind, paid_period_id)
      VALUES ($1, $2, 'paid', $3)
    `, [session.account_id, session.id, access.periodId]);
  } catch (error) {
    if (isUnique(error) && uniqueName(error) === "interview_usage_session_id_key") return;
    throw error;
  }
}

async function resumeLocked(client: PoolClient, session: SessionRow, now: Date) {
  const access = await entitlement(client, session.account_id, now);
  if (!canResumeSession(access.plan, { kind: session.kind, durationMinutes: session.duration_s / 60 })) {
    throw new InterviewError("forbidden", "Текущият план не покрива продължителността на това интервю.");
  }
  await client.query(`
    UPDATE interview_sessions
    SET state = 'active', active_since = now(), last_activity_at = now()
    WHERE id = $1 AND state IN ('active', 'paused')
  `, [session.id]);
  session.state = "active";
  session.active_since = now;
}

async function finishLocked(client: PoolClient, session: SessionRow, reason: "time" | "early", activeMs: number) {
  const accepted = await acceptedCount(client, session.id);
  if (accepted === 0) {
    await client.query(`
      UPDATE interview_sessions
      SET state = 'finished', end_reason = $2, active_ms = $3, active_since = NULL, finished_at = now()
      WHERE id = $1 AND state IN ('active', 'paused')
    `, [session.id, reason, activeMs]);
    session.state = "finished";
    return;
  }
  await client.query(`
    UPDATE interview_sessions
    SET state = 'finalizing', end_reason = COALESCE(end_reason, $2), active_ms = $3,
        active_since = NULL, finished_at = COALESCE(finished_at, now())
    WHERE id = $1 AND state IN ('active', 'paused')
  `, [session.id, reason, activeMs]);
  await client.query(`
    INSERT INTO interview_feedback (session_id, status, rubric_version)
    VALUES ($1, 'queued', $2)
    ON CONFLICT (session_id) DO NOTHING
  `, [session.id, session.rubric_version]);
  session.state = "finalizing";
}

async function requeueFailed(client: PoolClient, session: SessionRow) {
  const { rowCount } = await client.query(`
    UPDATE interview_feedback
    SET status = 'queued', updated_at = now()
    WHERE session_id = $1 AND status = 'failed'
  `, [session.id]);
  if (!rowCount) return;
  await client.query(`
    UPDATE interview_sessions
    SET state = 'finalizing'
    WHERE id = $1 AND state = 'finished'
  `, [session.id]);
}

async function syncClock(client: PoolClient, session: SessionRow, now: number) {
  const clock = projectClock(toSnap(session), now, idleThresholdMs());
  if (!clock.changed) return clock;
  await client.query(`
    UPDATE interview_sessions
    SET state = $2, active_ms = $3, active_since = NULL
    WHERE id = $1 AND state = 'active'
  `, [session.id, clock.state, clock.activeMs]);
  session.state = clock.state;
  session.active_ms = clock.activeMs;
  session.active_since = null;
  return clock;
}

async function chooseCase(client: PoolClient, accountId: string, role: Role, level: TargetLevel) {
  const cases = await client.query<{ id: string; brief: string; criteriaKeys: string[] }>(`
    SELECT id, brief, criteria_keys AS "criteriaKeys"
    FROM interview_cases
    WHERE active AND role = $1 AND target_level = $2
    ORDER BY slug
  `, [role, level]);
  const past = await client.query<{ caseId: string; coverage: { key: string; covered: boolean }[] | null }>(`
    SELECT s.case_id AS "caseId", f.coverage
    FROM interview_sessions s
    JOIN interview_feedback f ON f.session_id = s.id AND f.status = 'done'
    WHERE s.account_id = $1 AND s.role = $2 AND s.target_level = $3
    ORDER BY s.created_at DESC
    LIMIT 8
  `, [accountId, role, level]);
  const history = past.rows.map((row) => ({
    caseId: row.caseId,
    weakKeys: (row.coverage ?? []).filter((item) => !item.covered).map((item) => item.key),
  }));
  return pickCase(cases.rows, history);
}

async function latestRubric(client: PoolClient, role: Role, level: TargetLevel) {
  const { rows } = await client.query<{ version: number }>(`
    SELECT version FROM interview_rubrics
    WHERE role = $1 AND target_level = $2
    ORDER BY version DESC
    LIMIT 1
  `, [role, level]);
  return rows[0] ?? null;
}

async function loadComparison(
  accountId: string,
  session: SessionRow,
  keys: string[],
  current: { key: string; title: string; assessment: string }[],
) {
  const { rows } = await database().query<{
    id: string;
    overall: Overall;
    criteria: { key: string; title: string; assessment: string }[];
  }>(`
    SELECT s.id, f.overall, f.criteria
    FROM interview_sessions s
    JOIN interview_feedback f ON f.session_id = s.id AND f.status = 'done'
    JOIN interview_cases c ON c.id = s.case_id
    WHERE s.account_id = $1 AND s.id <> $2 AND s.role = $3 AND s.created_at < $4
      AND c.criteria_keys && $5::text[]
    ORDER BY s.created_at DESC
    LIMIT 1
  `, [accountId, session.id, session.role, session.created_at, keys]);
  const previous = rows[0];
  if (!previous) return null;
  const prior = new Map(previous.criteria.map((item) => [item.key, item.assessment]));
  const shared = current.filter((item) => prior.has(item.key)).map((item) => ({
    key: item.key,
    title: item.title,
    previous: prior.get(item.key) ?? "",
    current: item.assessment,
  }));
  if (!shared.length) return null;
  return { sessionId: previous.id, overall: previous.overall, overallLabel: OVERALL_LABEL[previous.overall], criteria: shared };
}

type AiContext = {
  role: Role;
  level: TargetLevel;
  state: ClockState;
  endReason: "time" | "early" | null;
  title: string;
  brief: string;
  probes: string[];
  criteria: RubricCriterion[];
  turns: { author: "interviewer" | "candidate"; content: string }[];
};

async function loadAiContext(sessionId: string): Promise<AiContext | null> {
  const { rows } = await database().query<{
    role: string;
    level: string;
    state: ClockState;
    endReason: "time" | "early" | null;
    title: string;
    brief: string;
    probes: unknown;
    criteria: unknown;
    rubricVersion: number;
  }>(`
    SELECT s.role, s.target_level AS level, s.state, s.end_reason AS "endReason",
      c.title, c.brief, c.probes, r.criteria, s.rubric_version AS "rubricVersion"
    FROM interview_sessions s
    JOIN interview_cases c ON c.id = s.case_id
    JOIN interview_rubrics r
      ON r.role = s.role AND r.target_level = s.target_level AND r.version = s.rubric_version
    WHERE s.id = $1
  `, [sessionId]);
  const row = rows[0];
  if (!row || !isRole(row.role) || !isTargetLevel(row.level)) return null;
  const turns = await database().query<{ author: "interviewer" | "candidate"; content: string }>(`
    SELECT author, content FROM interview_turns
    WHERE session_id = $1 AND status = 'accepted'
    ORDER BY seq
  `, [sessionId]);
  return {
    role: row.role,
    level: row.level,
    state: row.state,
    endReason: row.endReason,
    title: row.title,
    brief: row.brief,
    probes: stringList(row.probes),
    criteria: rubricList(row.criteria),
    turns: turns.rows,
  };
}

async function pauseForModel(sessionId: string) {
  await withTransaction(async (client) => {
    const { rows } = await client.query<SessionRow>(`
      SELECT ${sessionColumns} FROM interview_sessions WHERE id = $1 FOR UPDATE
    `, [sessionId]);
    const session = rows[0];
    if (!session || session.state !== "active") return;
    const activeMs = foldUntil(toSnap(normalizeSession(session)), Date.now());
    await client.query(`
      UPDATE interview_sessions SET active_ms = $2, active_since = NULL WHERE id = $1 AND state = 'active'
    `, [sessionId, activeMs]);
  });
}

async function resumeAfterModel(sessionId: string) {
  await database().query(`
    UPDATE interview_sessions
    SET active_since = now(), last_activity_at = now()
    WHERE id = $1 AND state = 'active' AND active_since IS NULL
  `, [sessionId]);
}

async function appendInterviewerTurn(sessionId: string, question: string) {
  await withTransaction(async (client) => {
    const { rows } = await client.query<{ state: string }>(`
      SELECT state FROM interview_sessions WHERE id = $1 FOR UPDATE
    `, [sessionId]);
    if (!rows[0] || (rows[0].state !== "active" && rows[0].state !== "paused")) return;
    const seq = await nextSeq(client, sessionId);
    const last = await client.query<{ author: string }>(`
      SELECT author FROM interview_turns WHERE session_id = $1 ORDER BY seq DESC LIMIT 1
    `, [sessionId]);
    if (last.rows[0]?.author === "interviewer") return;
    await client.query(`
      INSERT INTO interview_turns (session_id, seq, author, input, content, status)
      VALUES ($1, $2, 'interviewer', 'text', $3, 'accepted')
    `, [sessionId, seq, question]);
  });
}

async function closeEmpty(client: PoolClient, session: SessionRow, reason: "early") {
  await client.query(`DELETE FROM interview_turns WHERE session_id = $1`, [session.id]);
  await client.query(`
    UPDATE interview_sessions
    SET state = 'finished', end_reason = $2, active_since = NULL, finished_at = now()
    WHERE id = $1 AND state IN ('active', 'paused')
  `, [session.id, reason]);
}

function quotaError(plan: PlanName) {
  return new InterviewError(
    "quota",
    plan === "junior"
      ? "Безплатното интервю вече е използвано."
      : "Няма оставащи интервюта за този период.",
  );
}

function clockView(session: SessionRow, remainingMs: number) {
  return { id: session.id, state: session.state, remainingMs };
}

function toSnap(session: SessionRow): ClockSnap {
  return {
    state: session.state,
    durationMs: Number(session.duration_s) * 1000,
    activeMs: Number(session.active_ms),
    activeSince: session.active_since ? new Date(session.active_since).getTime() : null,
    lastActivityAt: new Date(session.last_activity_at).getTime(),
  };
}

function normalizeSession(row: SessionRow): SessionRow {
  return { ...row, duration_s: Number(row.duration_s), active_ms: Number(row.active_ms) };
}

async function lockAccount(client: PoolClient, accountId: string) {
  const { rowCount } = await client.query(`SELECT id FROM accounts WHERE id = $1 FOR UPDATE`, [accountId]);
  if (!rowCount) throw new InterviewError("not_found", "Акаунтът не е намерен.");
}

async function lockSession(client: PoolClient, accountId: string, sessionId: string) {
  const { rows } = await client.query<SessionRow>(`
    SELECT ${sessionColumns} FROM interview_sessions
    WHERE id = $1 AND account_id = $2
    FOR UPDATE
  `, [sessionId, accountId]);
  return rows[0] ? normalizeSession(rows[0]) : null;
}

async function lockOpenSession(client: PoolClient, accountId: string) {
  const { rows } = await client.query<SessionRow>(`
    SELECT ${sessionColumns} FROM interview_sessions
    WHERE account_id = $1 AND state IN ('active', 'paused', 'finalizing')
    FOR UPDATE
  `, [accountId]);
  return rows[0] ? normalizeSession(rows[0]) : null;
}

async function readSession(db: Sql, accountId: string, sessionId: string) {
  const { rows } = await db.query<SessionRow>(`
    SELECT ${sessionColumns} FROM interview_sessions WHERE id = $1 AND account_id = $2
  `, [sessionId, accountId]);
  return rows[0] ? normalizeSession(rows[0]) : null;
}

async function hasUsage(client: PoolClient, sessionId: string) {
  const { rows } = await client.query(`SELECT 1 FROM interview_usage WHERE session_id = $1`, [sessionId]);
  return rows.length > 0;
}

async function acceptedCount(client: PoolClient, sessionId: string) {
  const { rows } = await client.query<{ count: number }>(`
    SELECT COUNT(*)::int AS count FROM interview_turns
    WHERE session_id = $1 AND author = 'candidate' AND status = 'accepted'
  `, [sessionId]);
  return rows[0]?.count ?? 0;
}

async function nextSeq(client: PoolClient, sessionId: string) {
  const { rows } = await client.query<{ seq: number }>(`
    SELECT COALESCE(MAX(seq), -1)::int + 1 AS seq FROM interview_turns WHERE session_id = $1
  `, [sessionId]);
  return rows[0]?.seq ?? 0;
}

async function turnByKey(client: PoolClient, sessionId: string, key: string) {
  const { rows } = await client.query<{ id: string; seq: number; status: "accepted" | "failed" }>(`
    SELECT id, seq, status FROM interview_turns
    WHERE session_id = $1 AND idempotency_key = $2
  `, [sessionId, key]);
  return rows[0] ?? null;
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function rubricList(value: unknown): RubricCriterion[] {
  if (!Array.isArray(value)) return [];
  const criteria: RubricCriterion[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.key === "string" && typeof record.title === "string" && typeof record.expect === "string") {
      criteria.push({ key: record.key, title: record.title, expect: record.expect });
    }
  }
  return criteria;
}

function isUnique(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

function uniqueName(error: unknown) {
  return typeof error === "object" && error !== null && "constraint" in error && typeof error.constraint === "string"
    ? error.constraint
    : "";
}

export async function takeCandidateTurn(accountId: string, sessionId: string, input: {
  text: string;
  idempotencyKey: string;
  source: "text" | "voice";
}) {
  const accepted = await acceptCandidateTurn(accountId, sessionId, input);
  if (accepted.expired) throw new InterviewError("expired", "Времето на интервюто изтече.");
  if (accepted.needsReply) await ensureInterviewerReply(sessionId);
  return accepted;
}

export async function entitlementAt(accountId: string, now: Date) {
  const access = await entitlement(database(), accountId, now);
  return {
    ...access,
    remaining: access.plan === "junior"
      ? (access.trialUsed ? 0 : 1)
      : interviewsLeft(access.paidLimit, access.paidUsed),
    limitFor: access.plan === "junior" ? 1 : access.paidLimit,
  };
}
