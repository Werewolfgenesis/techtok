CREATE TABLE guest_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    started_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '4 hours',
    CHECK (expires_at > started_at)
);

CREATE TABLE impressions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES guest_sessions (id),
    version_id uuid NOT NULL REFERENCES card_versions (id),
    presentation integer NOT NULL CHECK (presentation > 0),
    source text NOT NULL CHECK (source IN ('feed', 'share', 'follow_up')),
    seen_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (session_id, presentation)
);

CREATE TABLE responses (
    impression_id uuid PRIMARY KEY REFERENCES impressions (id),
    kind text NOT NULL CHECK (kind IN ('answer', 'reveal')),
    selected_option smallint,
    is_correct boolean,
    responded_at timestamptz NOT NULL DEFAULT now(),
    CHECK (
        (kind = 'answer' AND selected_option IS NOT NULL AND is_correct IS NOT NULL)
        OR (kind = 'reveal' AND selected_option IS NULL AND is_correct IS NULL)
    )
);
