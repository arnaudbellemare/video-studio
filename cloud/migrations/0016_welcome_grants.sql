-- The one-time welcome credits, once per inbox (Gmail dots and +tags folded, so one inbox cannot open many
-- accounts for them) and at most a few a day from one address.
CREATE TABLE welcome_grants (
  inbox TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  ip TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX welcome_grants_by_ip ON welcome_grants (ip, created_at);
