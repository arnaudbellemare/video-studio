-- Each template's preview: a finished reel the operator made with it (new table only).
-- template_runs: which template a quote came from (so its finished video can become that template's preview).
CREATE TABLE template_runs (reel_id TEXT PRIMARY KEY REFERENCES reels(id), template_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE template_previews (template_id TEXT PRIMARY KEY, media_id TEXT NOT NULL REFERENCES media(id), reel_id TEXT NOT NULL, set_at TEXT NOT NULL);
