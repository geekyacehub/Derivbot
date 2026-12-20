-- Isolated test-only extension. Apply after order-ledger.sql. Rows created by
-- the old ledger retain NULL fields and bypass this prototype; do not deploy.
ALTER TABLE shared_order_ledger
  ADD COLUMN worker_id text CHECK (worker_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  ADD COLUMN worker_fence bigint CHECK (worker_fence > 0),
  ADD COLUMN control_generation bigint CHECK (control_generation > 0),
  ADD CHECK ((worker_id IS NULL AND worker_fence IS NULL AND control_generation IS NULL)
    OR (worker_id IS NOT NULL AND worker_fence IS NOT NULL AND control_generation IS NOT NULL));
