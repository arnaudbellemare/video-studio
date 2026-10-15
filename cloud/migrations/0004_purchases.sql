-- Credit packs bought through Stripe Checkout. A purchase row is written when the checkout is created and is
-- the only source of what a payment is worth: the webhook pays out the row's credits, never the event's.
-- Refunds and disputes take credits back ('clawback'), so credit_events is rebuilt to allow that reason.

CREATE TABLE purchases (
  session_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  pack TEXT NOT NULL,
  credits INTEGER NOT NULL,
  cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid')),
  payment_intent TEXT,
  clawed_credits INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE INDEX purchases_by_account ON purchases (account_id, created_at);
CREATE INDEX purchases_by_intent ON purchases (payment_intent);

PRAGMA defer_foreign_keys = true;

CREATE TABLE credit_events_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('purchase', 'grant', 'spend', 'refund', 'clawback')),
  ref TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (reason, ref)
);
INSERT INTO credit_events_next (id, account_id, delta, reason, ref, created_at) SELECT id, account_id, delta, reason, ref, created_at FROM credit_events;
DROP TABLE credit_events;
ALTER TABLE credit_events_next RENAME TO credit_events;
CREATE INDEX credit_events_by_account ON credit_events (account_id, created_at);

