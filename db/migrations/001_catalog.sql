CREATE TABLE cards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    format text NOT NULL CHECK (format IN ('case', 'question')),
    feed_position integer UNIQUE CHECK (feed_position > 0)
);

CREATE TABLE card_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    card_id uuid NOT NULL REFERENCES cards (id),
    version_number integer NOT NULL CHECK (version_number > 0),
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    topic text NOT NULL,
    title text NOT NULL,
    scenario text,
    question text NOT NULL,
    options text[] NOT NULL CHECK (
        array_ndims(options) = 1 AND array_lower(options, 1) = 1
        AND cardinality(options) BETWEEN 2 AND 6
        AND array_position(options, NULL) IS NULL
    ),
    correct_option smallint NOT NULL CHECK (correct_option BETWEEN 1 AND cardinality(options)),
    explanation text NOT NULL,
    follow_up_card_id uuid REFERENCES cards (id) CHECK (follow_up_card_id <> card_id),
    published_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (card_id, version_number)
);

-- Slugs, question text and option positions are permanent once published.
CREATE FUNCTION refuse_published_version_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Publish a new card version instead of changing an existing one';
END;
$$;

CREATE TRIGGER card_versions_are_immutable
BEFORE UPDATE OR DELETE ON card_versions
FOR EACH ROW EXECUTE FUNCTION refuse_published_version_changes();

CREATE VIEW current_card_versions AS
SELECT DISTINCT ON (card_id) *
FROM card_versions
ORDER BY card_id, version_number DESC;
