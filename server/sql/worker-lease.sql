-- Experimental, unmounted schema for isolated test databases only.
-- This is not an authenticated API, worker, broker fence or trading service.
CREATE TABLE worker_account_lease (
  account_id text PRIMARY KEY CHECK (account_id ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'),
  worker_id text NOT NULL CHECK (worker_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  fence bigint NOT NULL CHECK (fence > 0),
  expires_at timestamptz NOT NULL
);
-- Never delete/reset these rows during normal operation: generation must remain
-- monotonic for each account. Production requires restricted DB privileges,
-- backups/restore precautions and an independently reviewed migration plan.
