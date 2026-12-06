-- Difficulty and a second live option list. A challenging row shares card_id,
-- so either variant counts as the same seen card. Slugs stay pinned to one row.
ALTER TABLE card_versions
    ADD COLUMN variant text NOT NULL DEFAULT 'basic'
        CHECK (variant IN ('basic', 'challenging')),
    ADD COLUMN difficulty text NOT NULL DEFAULT 'moderate'
        CHECK (difficulty IN ('light', 'moderate', 'challenging'));

ALTER TABLE card_versions
    DROP CONSTRAINT card_versions_card_id_version_number_key;

ALTER TABLE card_versions
    ADD CONSTRAINT card_versions_card_variant_version_key
        UNIQUE (card_id, variant, version_number);

DROP VIEW current_card_versions;

CREATE VIEW current_card_versions AS
SELECT DISTINCT ON (card_id, variant) *
FROM card_versions
ORDER BY card_id, variant, version_number DESC;

-- Hidden skill. Moved only with the first answer, in that same transaction.
CREATE TABLE topic_skill (
    session_id uuid NOT NULL REFERENCES guest_sessions (id),
    topic text NOT NULL,
    rating double precision NOT NULL DEFAULT 1000,
    observations integer NOT NULL DEFAULT 0 CHECK (observations >= 0),
    PRIMARY KEY (session_id, topic)
);

-- One manual topic tap per session per day. Prefetch does not write here.
CREATE TABLE topic_choices (
    session_id uuid NOT NULL REFERENCES guest_sessions (id),
    topic text NOT NULL,
    chosen_on date NOT NULL DEFAULT CURRENT_DATE,
    PRIMARY KEY (session_id, topic, chosen_on)
);

CREATE TABLE shares (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES guest_sessions (id),
    version_id uuid NOT NULL REFERENCES card_versions (id),
    shared_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX shares_by_session ON shares (session_id, shared_at DESC);
