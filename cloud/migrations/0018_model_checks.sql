-- Paid model checks on a person's own photo or typed description (the public-figure checks behind recast, restyle
-- and talking avatars): counted per key a day before the model is called, so refused or repeated quotes cannot run up
-- the studio's bill (also counts picture Looks a day). New table only; no existing row changes.
CREATE TABLE model_checks (
  id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  result TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX model_checks_by_key ON model_checks (key_id, created_at);
CREATE INDEX model_checks_by_subject ON model_checks (kind, subject);
