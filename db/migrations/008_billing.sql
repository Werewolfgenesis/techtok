-- Stripe customers, the local subscription mirror, and paid interview periods.
-- Entitlement is the paid period that contains "now", not the subscription status.

CREATE TABLE billing_customers (
    account_id uuid PRIMARY KEY REFERENCES accounts (id),
    stripe_customer_id text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscriptions (
    account_id uuid PRIMARY KEY REFERENCES accounts (id),
    stripe_subscription_id text UNIQUE,
    stripe_schedule_id text,
    status text NOT NULL,
    plan text CHECK (plan IN ('mid', 'senior')),
    current_period_start timestamptz,
    current_period_end timestamptz,
    cancel_at_period_end boolean NOT NULL DEFAULT false,
    scheduled_plan text CHECK (scheduled_plan IN ('mid', 'senior')),
    pending_update jsonb,
    checkout_started_at timestamptz,
    synced_at timestamptz NOT NULL DEFAULT now(),
    CHECK (current_period_end IS NULL OR current_period_start IS NULL OR current_period_end > current_period_start)
);

CREATE TABLE paid_periods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL REFERENCES accounts (id),
    stripe_subscription_id text NOT NULL,
    plan text NOT NULL CHECK (plan IN ('mid', 'senior')),
    interview_limit integer NOT NULL CHECK (interview_limit > 0),
    period_start timestamptz NOT NULL,
    period_end timestamptz NOT NULL,
    invoice_id text NOT NULL UNIQUE,
    CHECK (period_end > period_start)
);

CREATE INDEX paid_periods_by_account ON paid_periods (account_id, period_start DESC);

ALTER TABLE interview_usage
    ADD CONSTRAINT interview_usage_paid_period_fk
    FOREIGN KEY (paid_period_id) REFERENCES paid_periods (id);

CREATE TABLE stripe_events (
    id text PRIMARY KEY,
    type text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    processed_at timestamptz
);
