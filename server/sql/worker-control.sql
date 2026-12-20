-- Isolated test-only worker control. Apply after user-identity.sql in a
-- dedicated database. Does not authenticate callers, verify broker accounts,
-- start workers, fence brokers or protect direct-browser purchases.
CREATE TABLE worker_account_control (
  account_id text PRIMARY KEY CHECK (account_id ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'),
  owner_id uuid NOT NULL REFERENCES app_identity(user_id),
  mode text NOT NULL CHECK (mode IN ('demo','real')),
  state text NOT NULL DEFAULT 'stopped' CHECK (state IN ('stopped','requested')),
  generation bigint NOT NULL DEFAULT 1 CHECK (generation > 0),
  request_expires_at timestamptz,
  real_confirmed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((state='stopped' AND request_expires_at IS NULL AND NOT real_confirmed)
      OR (state='requested' AND request_expires_at IS NOT NULL AND ((mode='demo' AND NOT real_confirmed) OR (mode='real' AND real_confirmed))))
);
-- A row is never evidence that the account belongs to its owner; only a trusted
-- broker-verified process may establish that fact. Protect writes and deletion.
