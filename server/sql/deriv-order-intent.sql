-- Candidate OAuth trading-order ledger; isolated tests only, not a production migration.
-- It records no OAuth token, OTP URL, or raw idempotency key. Submitting/uncertain
-- rows remain blocking; no reconciliation or release operation is defined here.
CREATE TABLE deriv_order_intent (
  order_id uuid PRIMARY KEY,
  account_id text COLLATE "C" NOT NULL CHECK (account_id ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'),
  mode text NOT NULL CHECK (mode IN ('demo','real')),
  state text NOT NULL CHECK (state IN ('prepared','submitting','uncertain','open','settled','cancelled')),
  idempotency_key_hash bytea NOT NULL CHECK (octet_length(idempotency_key_hash)=32),
  request_fingerprint bytea NOT NULL CHECK (octet_length(request_fingerprint)=32),
  currency text COLLATE "C" NOT NULL CHECK (currency ~ '^[A-Z0-9]{2,12}$'),
  symbol text COLLATE "C" NOT NULL CHECK (symbol ~ '^[A-Za-z0-9_.-]{1,64}$'),
  contract_type text NOT NULL CHECK (contract_type IN ('DIGITOVER','DIGITUNDER','DIGITEVEN','DIGITODD','DIGITMATCH','DIGITDIFF','CALL','PUT')),
  duration integer NOT NULL CHECK (duration BETWEEN 1 AND 1000),
  barrier smallint CHECK (barrier BETWEEN 0 AND 9),
  requested_amount numeric NOT NULL CHECK (requested_amount > 0 AND requested_amount <= 1000000),
  proposal_id text COLLATE "C" NOT NULL CHECK (length(proposal_id) BETWEEN 1 AND 256 AND proposal_id ~ '^[!-~]+$'),
  ask_price numeric NOT NULL CHECK (ask_price > 0 AND ask_price <= requested_amount),
  quote_expires_ms bigint NOT NULL CHECK (quote_expires_ms > 0),
  contract_id text COLLATE "C" CHECK (contract_id ~ '^[1-9][0-9]{0,19}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((contract_type IN ('DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF')) = (barrier IS NOT NULL)),
  CHECK ((state IN ('open','settled')) = (contract_id IS NOT NULL))
);

-- A single account cannot have two unresolved orders, even across server
-- processes or browser sessions. 'submitting' and 'uncertain' deliberately block.
CREATE UNIQUE INDEX deriv_order_one_blocking_per_account
  ON deriv_order_intent (account_id)
  WHERE state IN ('prepared','submitting','uncertain','open');
CREATE UNIQUE INDEX deriv_order_idempotency_per_account
  ON deriv_order_intent (account_id,idempotency_key_hash);
CREATE UNIQUE INDEX deriv_order_proposal_per_account
  ON deriv_order_intent (account_id,proposal_id);
CREATE UNIQUE INDEX deriv_order_contract_per_account
  ON deriv_order_intent (account_id,contract_id)
  WHERE contract_id IS NOT NULL;
CREATE INDEX deriv_order_account_history
  ON deriv_order_intent (account_id,created_at DESC);
