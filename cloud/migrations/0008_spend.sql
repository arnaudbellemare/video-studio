-- The spend ledger (Claudia port, M3): one row per paid video call, at the listed price before it runs and the
-- provider's own figure after. Additive: credits, prices and refunds are unchanged.
CREATE TABLE spend_ledger (
  request_id TEXT PRIMARY KEY,
  account_id TEXT,
  reel_id TEXT NOT NULL,
  scene INTEGER NOT NULL,
  take INTEGER NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('clip', 'lip_sync', 'reference', 'recast')),
  est_usd REAL,
  actual_usd REAL,
  status TEXT NOT NULL CHECK (status IN ('submitted', 'succeeded', 'failed', 'declined', 'refunded')),
  credits INTEGER NOT NULL,
  price_source TEXT,
  drift INTEGER NOT NULL DEFAULT 0,
  job_id TEXT,
  at TEXT NOT NULL,
  settled_at TEXT
);
CREATE INDEX spend_ledger_take ON spend_ledger (reel_id, scene, take);
