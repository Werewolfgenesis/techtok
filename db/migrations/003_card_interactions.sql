CREATE TABLE card_reactions (
    session_id uuid NOT NULL REFERENCES guest_sessions (id),
    version_id uuid NOT NULL REFERENCES card_versions (id),
    kind text NOT NULL CHECK (kind IN ('like', 'save')),
    active boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, version_id, kind)
);

CREATE INDEX card_reactions_by_session
    ON card_reactions (session_id, kind, updated_at DESC)
    WHERE active;

CREATE INDEX card_reactions_by_version
    ON card_reactions (version_id, kind)
    WHERE active;
