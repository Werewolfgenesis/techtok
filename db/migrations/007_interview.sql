-- Interview Mode. Separate from the feed skill index: a session, its turns,
-- the one-time trial or paid usage row, and the rubric score.

CREATE TABLE interview_rubrics (
    role text NOT NULL CHECK (role IN ('backend', 'frontend', 'fullstack')),
    target_level text NOT NULL CHECK (target_level IN ('junior', 'mid', 'senior')),
    version integer NOT NULL CHECK (version > 0),
    criteria jsonb NOT NULL CHECK (jsonb_typeof(criteria) = 'array'),
    PRIMARY KEY (role, target_level, version)
);

CREATE TABLE interview_cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    role text NOT NULL CHECK (role IN ('backend', 'frontend', 'fullstack')),
    target_level text NOT NULL CHECK (target_level IN ('junior', 'mid', 'senior')),
    title text NOT NULL,
    brief text NOT NULL,
    probes jsonb NOT NULL CHECK (jsonb_typeof(probes) = 'array'),
    criteria_keys text[] NOT NULL CHECK (
        cardinality(criteria_keys) > 0
        AND array_position(criteria_keys, NULL) IS NULL
    ),
    feed_topics text[] NOT NULL DEFAULT '{}' CHECK (array_position(feed_topics, NULL) IS NULL),
    active boolean NOT NULL DEFAULT true,
    UNIQUE (slug, version)
);

CREATE INDEX interview_cases_active ON interview_cases (role, target_level)
    WHERE active;

CREATE TABLE interview_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL REFERENCES accounts (id),
    kind text NOT NULL CHECK (kind IN ('trial', 'paid')),
    role text NOT NULL CHECK (role IN ('backend', 'frontend', 'fullstack')),
    target_level text NOT NULL CHECK (target_level IN ('junior', 'mid', 'senior')),
    case_id uuid NOT NULL REFERENCES interview_cases (id),
    rubric_version integer NOT NULL CHECK (rubric_version > 0),
    duration_s integer NOT NULL CHECK (duration_s IN (300, 600, 1200, 2700)),
    state text NOT NULL CHECK (state IN ('active', 'paused', 'finalizing', 'finished')),
    active_ms integer NOT NULL DEFAULT 0 CHECK (active_ms >= 0),
    active_since timestamptz,
    last_activity_at timestamptz NOT NULL DEFAULT now(),
    end_reason text CHECK (end_reason IN ('time', 'early')),
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    CHECK (state <> 'finished' OR finished_at IS NOT NULL),
    CHECK (active_ms <= duration_s * 1000)
);

CREATE INDEX interview_sessions_by_account ON interview_sessions (account_id, created_at DESC);

CREATE UNIQUE INDEX interview_sessions_one_open ON interview_sessions (account_id)
    WHERE state IN ('active', 'paused', 'finalizing');

CREATE TABLE interview_turns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES interview_sessions (id),
    seq integer NOT NULL CHECK (seq >= 0),
    author text NOT NULL CHECK (author IN ('interviewer', 'candidate')),
    input text NOT NULL CHECK (input IN ('text', 'voice')),
    content text NOT NULL,
    idempotency_key text,
    status text NOT NULL CHECK (status IN ('accepted', 'failed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (session_id, seq),
    CHECK (
        (status = 'failed' AND author = 'candidate')
        OR char_length(content) > 0
    ),
    CHECK (author = 'interviewer' OR idempotency_key IS NOT NULL)
);

CREATE UNIQUE INDEX interview_turns_idempotency ON interview_turns (session_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE interview_usage (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL REFERENCES accounts (id),
    session_id uuid NOT NULL UNIQUE REFERENCES interview_sessions (id),
    kind text NOT NULL CHECK (kind IN ('trial', 'paid')),
    paid_period_id uuid,
    counted_at timestamptz NOT NULL DEFAULT now(),
    CHECK (
        (kind = 'trial' AND paid_period_id IS NULL)
        OR (kind = 'paid' AND paid_period_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX interview_usage_one_trial ON interview_usage (account_id)
    WHERE kind = 'trial';

CREATE INDEX interview_usage_by_period ON interview_usage (paid_period_id)
    WHERE paid_period_id IS NOT NULL;

CREATE TABLE interview_feedback (
    session_id uuid PRIMARY KEY REFERENCES interview_sessions (id),
    status text NOT NULL CHECK (status IN ('queued', 'processing', 'done', 'failed')),
    attempt smallint NOT NULL DEFAULT 0 CHECK (attempt >= 0),
    rubric_version integer NOT NULL CHECK (rubric_version > 0),
    coverage jsonb,
    criteria jsonb,
    overall text CHECK (overall IN ('meets', 'partial', 'insufficient')),
    strengths text,
    gaps text,
    next_steps text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (
        status <> 'done'
        OR (coverage IS NOT NULL AND criteria IS NOT NULL AND overall IS NOT NULL)
    )
);

CREATE INDEX interview_feedback_queue ON interview_feedback (updated_at)
    WHERE status IN ('queued', 'processing');

CREATE TABLE ai_usage (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES interview_sessions (id),
    operation text NOT NULL CHECK (operation IN ('turn', 'transcribe', 'feedback', 'retry')),
    model text NOT NULL,
    input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    audio_ms integer CHECK (audio_ms IS NULL OR audio_ms >= 0),
    cost_eur numeric(12, 6) NOT NULL DEFAULT 0 CHECK (cost_eur >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ai_usage_by_session ON ai_usage (session_id, created_at);

CREATE TABLE interview_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid REFERENCES accounts (id),
    session_id uuid REFERENCES interview_sessions (id),
    kind text NOT NULL CHECK (kind IN (
        'trial_started', 'feedback_seen', 'offer_seen', 'checkout_succeeded'
    )),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX interview_events_by_kind ON interview_events (kind, created_at);
