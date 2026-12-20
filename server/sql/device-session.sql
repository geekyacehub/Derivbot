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
