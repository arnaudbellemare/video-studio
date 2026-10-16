-- Recasting on slopacc: the person's consent, per video, to replace the people in it (the page's own tick box,
-- never given by the director or an AI app). Only adds a table; no existing row changes.
CREATE TABLE recast_consents (
  key_id TEXT NOT NULL REFERENCES api_keys(id),
  media_id TEXT NOT NULL REFERENCES media(id),
  version TEXT NOT NULL,
  statement_sha256 TEXT NOT NULL,
  ip TEXT,
  accepted_at TEXT NOT NULL,
  PRIMARY KEY (key_id, media_id, version)
);
