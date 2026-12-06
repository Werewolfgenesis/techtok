CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE cards
    ADD COLUMN principle text,
    ADD COLUMN tested_decision text,
    ADD COLUMN key_conditions text[] NOT NULL DEFAULT '{}',
    ADD COLUMN wrong_intuition text,
    ADD COLUMN embedding vector(768),
    ADD CONSTRAINT cards_key_conditions_ok CHECK (
        cardinality(key_conditions) = 0
        OR (
            array_ndims(key_conditions) = 1
            AND array_lower(key_conditions, 1) = 1
            AND array_position(key_conditions, NULL) IS NULL
        )
    );

CREATE INDEX cards_by_principle ON cards (principle) WHERE principle IS NOT NULL;

-- Mutable links. Published card_versions cannot be updated, so a new
-- follow-up is attached here instead of rewriting follow_up_card_id.
CREATE TABLE card_links (
    parent_card_id uuid NOT NULL REFERENCES cards (id),
    child_card_id uuid NOT NULL REFERENCES cards (id),
    kind text NOT NULL CHECK (kind IN ('follow_up', 'same_principle')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (parent_card_id, child_card_id),
    CHECK (parent_card_id <> child_card_id)
);

CREATE TABLE fill_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    need_key text NOT NULL,
    topic text NOT NULL,
    principle text NOT NULL,
    difficulty text NOT NULL CHECK (difficulty IN ('light', 'moderate', 'challenging')),
    need_kind text NOT NULL CHECK (need_kind IN ('same_principle', 'deeper')),
    status text NOT NULL CHECK (status IN (
        'queued', 'generating', 'reviewing', 'revising', 'needs_review', 'published', 'rejected'
    )),
    source_card_id uuid REFERENCES cards (id),
    attempt smallint NOT NULL DEFAULT 0 CHECK (attempt >= 0),
    candidate jsonb,
    review jsonb,
    published_card_id uuid REFERENCES cards (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX fill_requests_one_active ON fill_requests (need_key)
    WHERE status IN ('queued', 'generating', 'reviewing', 'revising', 'needs_review');

CREATE TABLE content_signals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES guest_sessions (id),
    card_id uuid NOT NULL REFERENCES cards (id),
    kind text NOT NULL CHECK (kind IN ('answer', 'save', 'follow_up')),
    correct boolean,
    difficulty text NOT NULL CHECK (difficulty IN ('light', 'moderate', 'challenging')),
    request_id uuid REFERENCES fill_requests (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (
        (kind = 'answer' AND correct IS NOT NULL)
        OR (kind IN ('save', 'follow_up') AND correct IS NULL)
    )
);

CREATE INDEX content_signals_open ON content_signals (created_at)
    WHERE request_id IS NULL;
