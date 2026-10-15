-- The reference bank and lyrics, as on slop.cc. New tables only: no existing row changes.
-- refs: a person's named pictures with a role, assigned to scenes by the director (at most 9 per scene).
CREATE TABLE refs (
  id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL,
  media_id TEXT NOT NULL REFERENCES media(id),
  name TEXT NOT NULL COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('character', 'place', 'wardrobe', 'prop', 'style')),
  position INTEGER NOT NULL,
  lead INTEGER NOT NULL DEFAULT 0,
  origin TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (key_id, name)
);
CREATE INDEX refs_key ON refs (key_id, position);
-- The person's own Are.na token, AES-GCM encrypted; never returned.
CREATE TABLE arena_keys (key_id TEXT PRIMARY KEY, token_sealed TEXT NOT NULL, connected_at TEXT NOT NULL);
-- A song's words: paid once (credits, refunded if it fails), transcribed in pieces the browser sends, editable for free.
CREATE TABLE lyrics (
  media_id TEXT PRIMARY KEY REFERENCES media(id),
  key_id TEXT NOT NULL,
  account_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'ready', 'failed')),
  seconds REAL NOT NULL,
  chunks INTEGER NOT NULL,
  credits INTEGER NOT NULL,
  model TEXT NOT NULL,
  words_json TEXT,
  language TEXT,
  cost_usd REAL,
  error TEXT,
  edited_at TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE TABLE lyrics_chunks (media_id TEXT NOT NULL, n INTEGER NOT NULL, words_json TEXT NOT NULL, language TEXT, cost_usd REAL, at TEXT NOT NULL, PRIMARY KEY (media_id, n));
