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
