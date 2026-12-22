-- Durable OAuth terminal order/risk ledger. Apply with the migration-owner role
-- only after main-oauth-storage.sql. The app runtime remains a non-owner.
BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('derivbot-main-oauth-trading-orders-v1'));

CREATE TABLE main_oauth.deriv_order_intent (
  order_id uuid NOT NULL,
  account_id text COLLATE "C" NOT NULL,
  mode text NOT NULL,
  state text NOT NULL,
  idempotency_key_hash bytea NOT NULL,
  request_fingerprint bytea NOT NULL,
  currency text COLLATE "C" NOT NULL,
  symbol text COLLATE "C" NOT NULL,
  contract_type text NOT NULL,
  duration integer NOT NULL,
  barrier smallint,
  requested_amount numeric NOT NULL,
  proposal_id text COLLATE "C" NOT NULL,
  ask_price numeric NOT NULL,
  quote_expires_ms bigint NOT NULL,
  contract_id text COLLATE "C",
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  settled_at timestamptz,
  CONSTRAINT deriv_order_intent_pkey PRIMARY KEY (order_id),
  CONSTRAINT deriv_order_account_id_valid CHECK (account_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  CONSTRAINT deriv_order_mode_valid CHECK (mode IN ('demo','real')),
  CONSTRAINT deriv_order_state_valid CHECK (state IN ('prepared','submitting','uncertain','open','settled','cancelled')),
  CONSTRAINT deriv_order_idempotency_hash_length CHECK (octet_length(idempotency_key_hash)=32),
  CONSTRAINT deriv_order_fingerprint_length CHECK (octet_length(request_fingerprint)=32),
  CONSTRAINT deriv_order_currency_valid CHECK (currency ~ '^[A-Z0-9]{2,12}$'),
  CONSTRAINT deriv_order_symbol_valid CHECK (symbol ~ '^[A-Za-z0-9_.-]{1,64}$'),
  CONSTRAINT deriv_order_contract_valid CHECK (contract_type IN ('DIGITOVER','DIGITUNDER','DIGITEVEN','DIGITODD','DIGITMATCH','DIGITDIFF','CALL','PUT')),
  CONSTRAINT deriv_order_duration_valid CHECK (duration BETWEEN 1 AND 1000),
  CONSTRAINT deriv_order_barrier_valid CHECK (barrier IS NULL OR barrier BETWEEN 0 AND 9),
  CONSTRAINT deriv_order_requested_amount_valid CHECK (requested_amount > 0 AND requested_amount <= 1),
  CONSTRAINT deriv_order_proposal_valid CHECK (length(proposal_id) BETWEEN 1 AND 256 AND proposal_id ~ '^[!-~]+$'),
  CONSTRAINT deriv_order_ask_price_valid CHECK (ask_price > 0 AND ask_price <= requested_amount AND ask_price <= 1),
  CONSTRAINT deriv_order_quote_expiry_valid CHECK (quote_expires_ms > 0),
  CONSTRAINT deriv_order_contract_id_valid CHECK (contract_id IS NULL OR contract_id ~ '^[1-9][0-9]{0,19}$'),
  CONSTRAINT deriv_order_barrier_matches_contract CHECK ((contract_type IN ('DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF')) = (barrier IS NOT NULL)),
  CONSTRAINT deriv_order_contract_state_matches CHECK ((state IN ('open','settled')) = (contract_id IS NOT NULL)),
  CONSTRAINT deriv_order_settlement_state_matches CHECK ((state='settled') = (settled_at IS NOT NULL))
);

CREATE UNIQUE INDEX deriv_order_one_blocking_per_account
  ON main_oauth.deriv_order_intent (account_id)
  WHERE state IN ('prepared','submitting','uncertain','open');
CREATE UNIQUE INDEX deriv_order_idempotency_per_account
  ON main_oauth.deriv_order_intent (account_id,idempotency_key_hash);
CREATE UNIQUE INDEX deriv_order_proposal_per_account
  ON main_oauth.deriv_order_intent (account_id,proposal_id);
CREATE UNIQUE INDEX deriv_order_contract_per_account
  ON main_oauth.deriv_order_intent (account_id,contract_id)
  WHERE contract_id IS NOT NULL;
CREATE INDEX deriv_order_account_history
  ON main_oauth.deriv_order_intent (account_id,created_at DESC);

REVOKE ALL ON TABLE main_oauth.deriv_order_intent FROM PUBLIC;
REVOKE ALL ON TABLE main_oauth.deriv_order_intent FROM derivbot_main_oauth_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE main_oauth.deriv_order_intent TO derivbot_main_oauth_runtime;
COMMIT;
