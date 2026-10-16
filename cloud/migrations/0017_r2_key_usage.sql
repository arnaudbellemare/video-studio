-- Each key's share of the month's R2 operations (beside the whole store's in r2_usage), so one person cannot use
-- up the free tier for everyone; and each upload's received parts, so a part cannot be sent again and again.
CREATE TABLE r2_key_usage (
  month TEXT NOT NULL,
  key_id TEXT NOT NULL,
  class TEXT NOT NULL CHECK (class IN ('A', 'B')),
  ops INTEGER NOT NULL,
  PRIMARY KEY (month, key_id, class)
);
CREATE TABLE upload_parts (
  media_id TEXT NOT NULL,
  part INTEGER NOT NULL,
  PRIMARY KEY (media_id, part)
);
