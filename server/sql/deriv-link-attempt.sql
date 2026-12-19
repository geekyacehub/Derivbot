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
