-- Money and storage guards. Reels keep the model they were quoted with, so a newer listing can never change
-- what an approved reel runs on. R2 operations are counted per month so the Worker refuses work before the
-- account leaves R2's free tier (Cloudflare has no hard spend cap; budget alerts only email).

ALTER TABLE reels ADD COLUMN model_json TEXT;

CREATE TABLE r2_usage (
  month TEXT NOT NULL,
  class TEXT NOT NULL CHECK (class IN ('A', 'B')),
  ops INTEGER NOT NULL,
  PRIMARY KEY (month, class)
);

-- The sweep reads running takes oldest first, approved reels by age, and stale uploads.
CREATE INDEX takes_by_status ON takes (status, created_at);
CREATE INDEX reels_by_status ON reels (status, approved_at);
CREATE INDEX media_by_status ON media (status, created_at);
