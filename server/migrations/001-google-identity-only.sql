-- Candidate Google identity-only baseline for an isolated, pre-created
-- dbx_google_identity schema. Apply only after a separate migration/role review.
-- This file contains no Deriv authorization, broker credentials, account links,
-- orders, or trading objects. It is not wired into startup and has not been
-- applied to Render or production.
--
-- The service pool must use a fixed search_path ending with dbx_google_identity
-- before these unqualified tables are used. Do not run in dbx_shared or an
-- application schema containing real account data.

-- A verified issuer/subject maps to a stable random internal user ID. Email is
-- intentionally not used for identity and no Google profile fields are stored.
CREATE TABLE app_identity (
  user_id uuid PRIMARY KEY,
  issuer text COLLATE "C" NOT NULL CHECK (octet_length(issuer) BETWEEN 1 AND 512),
  subject text COLLATE "C" NOT NULL CHECK (octet_length(subject) BETWEEN 1 AND 255),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject)
);

-- Each browser/device has its own opaque, eight-hour session. Only a SHA-256
-- digest is persisted; the bearer token is returned once in a Secure cookie.
CREATE TABLE app_device_session (
  session_digest bytea PRIMARY KEY CHECK (octet_length(session_digest)=32),
  user_id uuid NOT NULL REFERENCES app_identity(user_id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX app_device_session_user_id ON app_device_session(user_id);

-- Browser-bound pending attempt and cancellation state. The cookie handle is
-- represented only by its digest; OIDC transaction data is encrypted separately.
CREATE TABLE app_login_attempt (
  handle_digest bytea PRIMARY KEY CHECK (octet_length(handle_digest)=32),
  status text NOT NULL CHECK (status IN ('pending','claimed','cancelled','finished')),
  issued_session_digest bytea CHECK (issued_session_digest IS NULL OR octet_length(issued_session_digest)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX app_login_attempt_expiry ON app_login_attempt(expires_at);

-- State, nonce and PKCE verifier are encrypted with a separately supplied
-- 32-byte AES-256-GCM key. They are atomically claimed/deleted on callback.
CREATE TABLE app_oidc_transaction (
  handle_digest bytea PRIMARY KEY REFERENCES app_login_attempt(handle_digest) ON DELETE CASCADE,
  key_id text NOT NULL,
  expires_ms bigint NOT NULL,
  nonce bytea NOT NULL CHECK (octet_length(nonce)=12),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) BETWEEN 1 AND 2048),
  auth_tag bytea NOT NULL CHECK (octet_length(auth_tag)=16)
);
