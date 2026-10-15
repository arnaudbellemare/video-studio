-- slopacc.com on D1: accounts and keys, the rights record, the credit ledger, the media index (files live in
-- R2), reels and their takes. Mirrors the Node studio's SQLite tables, trimmed to what the Worker serves.

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

-- API keys are stored as SHA-256 hashes; the key itself is shown once at signup.
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES accounts(id),
  hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE signups (
  ip TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX signups_by_ip ON signups (ip, at);

CREATE TABLE rights_acceptances (
  key_id TEXT NOT NULL REFERENCES api_keys(id),
  version TEXT NOT NULL,
  statement_sha256 TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  PRIMARY KEY (key_id, version)
);

-- Append-only: a balance is the sum of deltas. A reference spends, refunds or buys once.
CREATE TABLE credit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('purchase', 'grant', 'spend', 'refund')),
  ref TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (reason, ref)
);
CREATE INDEX credit_events_by_account ON credit_events (account_id, created_at);

-- Every file a key owns: its uploads, the clips its takes produced and its finished reels. The bytes are in
-- R2 under media/<id>.
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL REFERENCES api_keys(id),
  kind TEXT NOT NULL CHECK (kind IN ('image', 'audio', 'video')),
  ext TEXT NOT NULL,
  name TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('upload', 'take', 'reel')),
  status TEXT NOT NULL CHECK (status IN ('uploading', 'ready')),
  upload_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX media_by_key ON media (key_id, created_at);

CREATE TABLE reels (
  id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL REFERENCES api_keys(id),
  account_id TEXT,
  title TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  credits INTEGER NOT NULL,
  scene_credits_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('quoted', 'approved', 'succeeded', 'failed', 'expired')),
  video_media TEXT REFERENCES media(id),
  quote_expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  approved_at TEXT,
  finished_at TEXT
);
CREATE INDEX reels_by_key ON reels (key_id, created_at);

-- One generation of one scene at the video model. The browser starts it and asks for it until it is done.
CREATE TABLE takes (
  reel_id TEXT NOT NULL REFERENCES reels(id),
  scene INTEGER NOT NULL,
  take INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  model TEXT NOT NULL,
  job_id TEXT,
  poll_url TEXT,
  prompt TEXT NOT NULL,
  clip_media TEXT REFERENCES media(id),
  credits INTEGER NOT NULL,
  cost_usd REAL,
  error TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  PRIMARY KEY (reel_id, scene, take)
);
