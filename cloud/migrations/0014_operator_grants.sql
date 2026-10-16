-- Credits an operator gave an account from the admin page, with the reason they wrote. The credit itself is a
-- 'grant' event referenced 'operator:<id>'; the id is the page's one-use nonce, so a double-click adds once.
CREATE TABLE operator_grants (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  credits INTEGER NOT NULL CHECK (credits > 0),
  note TEXT NOT NULL,
  by_account TEXT NOT NULL REFERENCES accounts(id),
  created_at TEXT NOT NULL
);
CREATE INDEX operator_grants_by_account ON operator_grants (account_id, created_at);

-- The admin list reads each account's keys (its sign-ins) and reels.
CREATE INDEX api_keys_by_account ON api_keys (account_id, created_at);
CREATE INDEX reels_by_account ON reels (account_id, created_at);
