-- QA reports for finished reels: one per finish (revision 1 today), the gates as JSON. New table only; no existing
-- row changes.
CREATE TABLE qa_reports (
  reel_id TEXT NOT NULL REFERENCES reels(id),
  revision INTEGER NOT NULL,
  report_json TEXT NOT NULL,
  pass INTEGER NOT NULL CHECK (pass IN (0, 1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (reel_id, revision)
);
