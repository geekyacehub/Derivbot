-- Experimental, unmounted schema. Apply only to an isolated test database.
-- It does not authenticate users, validate broker responses, send orders, or
-- protect purchases made through the existing browser-direct app.
CREATE TABLE shared_order_ledger (
  order_id text PRIMARY KEY CHECK (order_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  owner_id text NOT NULL CHECK (owner_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  account_id text NOT NULL CHECK (account_id ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'),
  mode text NOT NULL CHECK (mode IN ('demo', 'real')),
  state text NOT NULL CHECK (state IN ('prepared', 'sending', 'uncertain', 'open', 'settled', 'cancelled')),
  contract_id text CHECK (contract_id ~ '^[1-9][0-9]{0,19}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state IN ('open','settled')) = (contract_id IS NOT NULL))
);
-- Global across owners and modes: a verified broker account has at most one
-- blocking order in this ledger. Requires canonical verified account IDs.
CREATE UNIQUE INDEX shared_order_one_active_per_account ON shared_order_ledger (account_id)
  WHERE state IN ('prepared', 'sending', 'uncertain', 'open');
CREATE UNIQUE INDEX shared_order_contract_per_account ON shared_order_ledger (account_id, contract_id)
  WHERE contract_id IS NOT NULL;
