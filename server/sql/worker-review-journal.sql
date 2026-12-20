-- Isolated synthetic-test journal only. Does not verify broker settlements,
-- authenticate callers, start a worker, authorize orders or track outside trades.
-- Apply after worker-control.sql in a dedicated test database.
CREATE TABLE worker_review_run (
  run_id uuid PRIMARY KEY,
  account_id text NOT NULL REFERENCES worker_account_control(account_id),
  owner_id uuid NOT NULL REFERENCES app_identity(user_id),
  currency text NOT NULL CHECK (currency='USD'),
  next_sequence integer NOT NULL DEFAULT 1 CHECK (next_sequence BETWEEN 1 AND 1000001),
  pnl_cents bigint NOT NULL DEFAULT 0 CHECK (pnl_cents BETWEEN -1000000000 AND 1000000000),
  loss_streak integer NOT NULL DEFAULT 0 CHECK (loss_streak BETWEEN 0 AND 1000000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE worker_review_settlement (
  run_id uuid NOT NULL REFERENCES worker_review_run(run_id),
  account_id text NOT NULL REFERENCES worker_account_control(account_id),
  sequence integer NOT NULL CHECK (sequence BETWEEN 1 AND 1000000),
  contract_id text NOT NULL CHECK (contract_id ~ '^[1-9][0-9]{0,19}$'),
  profit_cents bigint NOT NULL CHECK (profit_cents BETWEEN -1000000000 AND 1000000000),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(run_id,sequence),
  UNIQUE(account_id,contract_id)
);
-- Ownership, outcome and ordering must be broker-verified by a trusted caller.
-- Restricted DB privileges, immutable audit and recovery remain necessary.
