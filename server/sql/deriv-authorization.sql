-- Experimental isolated test schema. Apply only after user-identity.sql and
-- only to a dedicated test database. Production key management, access
-- control, backups, migration and independent review are not implemented.
CREATE TABLE deriv_authorization (
  user_id uuid PRIMARY KEY REFERENCES app_identity(user_id),
  version uuid NOT NULL,
  key_id text NOT NULL CHECK (key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  expires_ms bigint NOT NULL CHECK (expires_ms > 0),
  nonce bytea NOT NULL CHECK (octet_length(nonce)=12),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) BETWEEN 1 AND 8192),
  auth_tag bytea NOT NULL CHECK (octet_length(auth_tag)=16)
);
