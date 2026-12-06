CREATE TABLE accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id uuid NOT NULL UNIQUE,
    email text,
    display_name text,
    avatar_url text,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE guest_sessions
    ADD COLUMN account_id uuid REFERENCES accounts (id),
    ADD COLUMN merged_into_account_id uuid REFERENCES accounts (id),
    ADD COLUMN merged_at timestamptz,
    ADD CONSTRAINT guest_sessions_merged_pair CHECK (
        (merged_into_account_id IS NULL) = (merged_at IS NULL)
    ),
    ADD CONSTRAINT guest_sessions_account_not_merged CHECK (
        account_id IS NULL OR merged_into_account_id IS NULL
    );

CREATE UNIQUE INDEX guest_sessions_one_open_account
    ON guest_sessions (account_id)
    WHERE account_id IS NOT NULL AND merged_into_account_id IS NULL;
