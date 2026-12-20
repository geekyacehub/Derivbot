-- Candidate shared-account baseline. Review before any real use.
-- This file is immutable once applied; a future change requires a new migration.

-- Source: user-identity.sql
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

-- Source: device-session.sql
-- Experimental test-only schema. Apply after user-identity.sql only in an
-- isolated test database. No broker credentials or raw session tokens stored.
CREATE TABLE app_device_session (
  session_digest bytea PRIMARY KEY CHECK (octet_length(session_digest)=32),
  user_id uuid NOT NULL REFERENCES app_identity(user_id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX app_device_session_user_id ON app_device_session(user_id);

-- Source: login-attempt.sql
-- Experimental isolated-test schema; not a complete OAuth transaction store.
-- Only digests of the browser-bound handle and any issued session are stored.
CREATE TABLE app_login_attempt (
  handle_digest bytea PRIMARY KEY CHECK (octet_length(handle_digest)=32),
  status text NOT NULL CHECK (status IN ('pending','claimed','cancelled','finished')),
  issued_session_digest bytea CHECK (issued_session_digest IS NULL OR octet_length(issued_session_digest)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX app_login_attempt_expiry ON app_login_attempt(expires_at);

-- Source: oidc-transaction.sql
-- Isolated tests only. Apply after login-attempt.sql. Claimed encrypted OIDC
-- transactions are deleted on claim; abandoned ones still require cleanup.
-- Never use with real credentials.
CREATE TABLE app_oidc_transaction (
  handle_digest bytea PRIMARY KEY REFERENCES app_login_attempt(handle_digest) ON DELETE CASCADE,
  key_id text NOT NULL,
  expires_ms bigint NOT NULL,
  nonce bytea NOT NULL CHECK (octet_length(nonce)=12),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) BETWEEN 1 AND 2048),
  auth_tag bytea NOT NULL CHECK (octet_length(auth_tag)=16)
);

-- Source: deriv-link-attempt.sql
-- Isolated tests only. Apply after device-session.sql and oidc-transaction.sql.
-- Deleting a device session removes its binding, but does not recall a claimed
-- transaction or a broker request. Expired attempts still require cleanup.
CREATE TABLE deriv_link_attempt (
  handle_digest bytea PRIMARY KEY REFERENCES app_login_attempt(handle_digest) ON DELETE CASCADE,
  session_digest bytea NOT NULL REFERENCES app_device_session(session_digest) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES app_identity(user_id),
  expected_version uuid
);
CREATE INDEX deriv_link_attempt_session ON deriv_link_attempt(session_digest);

-- Source: deriv-authorization.sql
-- Experimental isolated test schema. Apply only after user-identity.sql and
-- only to a dedicated test database. Not a production credential vault.
CREATE TABLE deriv_authorization (
  user_id uuid PRIMARY KEY REFERENCES app_identity(user_id),
  version uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('active','unlinked')),
  key_id text CHECK (key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  expires_ms bigint CHECK (expires_ms > 0),
  nonce bytea CHECK (octet_length(nonce)=12),
  ciphertext bytea CHECK (octet_length(ciphertext) BETWEEN 1 AND 8192),
  auth_tag bytea CHECK (octet_length(auth_tag)=16),
  CHECK ((state='active' AND key_id IS NOT NULL AND expires_ms IS NOT NULL AND nonce IS NOT NULL AND ciphertext IS NOT NULL AND auth_tag IS NOT NULL)
      OR (state='unlinked' AND key_id IS NULL AND expires_ms IS NULL AND nonce IS NULL AND ciphertext IS NULL AND auth_tag IS NULL))
);
-- Retain unlinked tombstones so an earlier callback cannot resurrect a link.
-- Direct row deletion, restore/rollback, and alternate write paths break this
-- invariant; production needs restricted DB roles and a migration strategy.
