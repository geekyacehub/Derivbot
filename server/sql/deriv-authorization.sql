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
