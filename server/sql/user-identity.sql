-- Isolated test schema for a future identity-provider integration. Unmounted.
-- This table does not authenticate callers or store tokens or passwords.
CREATE TABLE app_identity (
  user_id uuid PRIMARY KEY,
  issuer text COLLATE "C" NOT NULL CHECK (octet_length(issuer) BETWEEN 1 AND 512),
  subject text COLLATE "C" NOT NULL CHECK (octet_length(subject) BETWEEN 1 AND 255),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject)
);
-- Identity rows must not be deleted/reassigned on logout; production requires
-- a reviewed deletion policy and controls preventing identity recycling.
