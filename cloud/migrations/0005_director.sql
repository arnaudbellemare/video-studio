-- The director chat and the reel planner on the Worker. A song's analysis (tempo, bars, energy, likely vocals,
-- the drop) is computed in the browser from the decoded song and kept here, one per audio file, so plans cut on
-- the song's bars without ffmpeg. profile_json is 'null' for a song the browser found no steady beat in.
--
-- Each director message is one chat_turns row: it is the conversation history per key (what was asked, what the
-- director answered, the quote it made), the count behind the hourly message limit (a row is reserved before the
-- model is called), and the settlement record. A message holds held credits up front (a 'spend' under
-- chat:<id>) and gives back what it did not cost (a 'refund' under the same ref) when it settles.

CREATE TABLE song_analyses (
  media_id TEXT PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,
  key_id TEXT NOT NULL REFERENCES api_keys(id),
  profile_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE chat_turns (
  id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL REFERENCES api_keys(id),
  account_id TEXT REFERENCES accounts(id),
  model TEXT NOT NULL,
  user_text TEXT NOT NULL,
  reply TEXT,
  quote_reel TEXT,
  held INTEGER NOT NULL DEFAULT 0,
  credits INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  cost_known INTEGER NOT NULL DEFAULT 1,
  outcome TEXT NOT NULL,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX chat_turns_by_key ON chat_turns (key_id, created_at);
CREATE INDEX chat_turns_by_outcome ON chat_turns (outcome, created_at);
