-- Experimental isolated-test schema; not a complete OAuth transaction store.
-- Only a digest of the browser-bound handle and its lifecycle are stored.
CREATE TABLE app_login_attempt (
  handle_digest bytea PRIMARY KEY CHECK (octet_length(handle_digest)=32),
  status text NOT NULL CHECK (status IN ('pending','claimed','cancelled','finished')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX app_login_attempt_expiry ON app_login_attempt(expires_at);
