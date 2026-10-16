-- A refund or dispute Stripe delivers before the payout it undoes (Stripe does not order events): kept here by
-- payment intent and applied the moment that payout lands, instead of being acknowledged and lost.
CREATE TABLE pending_clawbacks (
  payment_intent TEXT NOT NULL,
  why TEXT NOT NULL CHECK (why IN ('refund', 'dispute')),
  share REAL NOT NULL CHECK (share >= 0 AND share <= 1),
  created_at TEXT NOT NULL,
  PRIMARY KEY (payment_intent, why)
);
