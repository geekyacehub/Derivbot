-- Durable main-site OAuth storage. Apply exactly once to the dedicated database
-- using an administrator/migration-owner role, never the runtime role. Create
-- the login role derivbot_main_oauth_runtime separately with LOGIN, NOSUPERUSER,
-- NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS, and no role memberships;
-- grant it CONNECT on this database. Do not give it schema/table ownership.
-- OAuth bearer tokens and PKCE verifiers are AES-256-GCM encrypted by the app;
-- cookie handles and OAuth state are stored only as SHA-256 digests. Keep this
-- DB private, TLS-only, encrypted at rest, backed up, and its owner isolated.
BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('derivbot-main-oauth-storage-migration'));

CREATE SCHEMA IF NOT EXISTS main_oauth;
REVOKE ALL ON SCHEMA main_oauth FROM PUBLIC;

CREATE TABLE main_oauth.oauth_pending (
  handle_hash bytea NOT NULL,
  state_hash bytea NOT NULL,
  status text NOT NULL,
  key_id text NOT NULL,
  created_ms bigint NOT NULL,
  expires_ms bigint NOT NULL,
  nonce bytea,
  ciphertext bytea,
  auth_tag bytea,
  CONSTRAINT oauth_pending_pkey PRIMARY KEY (handle_hash),
  CONSTRAINT oauth_pending_handle_hash_length CHECK (octet_length(handle_hash)=32),
  CONSTRAINT oauth_pending_state_hash_length CHECK (octet_length(state_hash)=32),
  CONSTRAINT oauth_pending_status_valid CHECK (status IN ('pending','exchanging','completed','cancelled','failed')),
  CONSTRAINT oauth_pending_key_id_valid CHECK (key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT oauth_pending_created_valid CHECK (created_ms >= 0),
  CONSTRAINT oauth_pending_expiry_valid CHECK (expires_ms > created_ms AND expires_ms <= created_ms + 300000),
  CONSTRAINT oauth_pending_payload_valid CHECK (
    (status IN ('pending','exchanging') AND nonce IS NOT NULL AND ciphertext IS NOT NULL AND auth_tag IS NOT NULL AND octet_length(nonce)=12 AND octet_length(ciphertext) BETWEEN 1 AND 8192 AND octet_length(auth_tag)=16)
    OR
    (status IN ('completed','cancelled','failed') AND nonce IS NULL AND ciphertext IS NULL AND auth_tag IS NULL)
  )
);
CREATE INDEX oauth_pending_expiry ON main_oauth.oauth_pending (expires_ms);

CREATE TABLE main_oauth.oauth_session (
  session_hash bytea NOT NULL,
  key_id text NOT NULL,
  created_ms bigint NOT NULL,
  expires_ms bigint NOT NULL,
  nonce bytea NOT NULL,
  ciphertext bytea NOT NULL,
  auth_tag bytea NOT NULL,
  CONSTRAINT oauth_session_pkey PRIMARY KEY (session_hash),
  CONSTRAINT oauth_session_hash_length CHECK (octet_length(session_hash)=32),
  CONSTRAINT oauth_session_key_id_valid CHECK (key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT oauth_session_created_valid CHECK (created_ms >= 0),
  CONSTRAINT oauth_session_expiry_valid CHECK (expires_ms > created_ms AND expires_ms <= created_ms + 28800000),
  CONSTRAINT oauth_session_nonce_length CHECK (octet_length(nonce)=12),
  CONSTRAINT oauth_session_ciphertext_length CHECK (octet_length(ciphertext) BETWEEN 1 AND 8192),
  CONSTRAINT oauth_session_auth_tag_length CHECK (octet_length(auth_tag)=16)
);
CREATE INDEX oauth_session_expiry ON main_oauth.oauth_session (expires_ms);

REVOKE ALL ON TABLE main_oauth.oauth_pending,main_oauth.oauth_session FROM PUBLIC;
REVOKE ALL ON TABLE main_oauth.oauth_pending,main_oauth.oauth_session FROM derivbot_main_oauth_runtime;
GRANT USAGE ON SCHEMA main_oauth TO derivbot_main_oauth_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE main_oauth.oauth_pending,main_oauth.oauth_session TO derivbot_main_oauth_runtime;

COMMIT;
