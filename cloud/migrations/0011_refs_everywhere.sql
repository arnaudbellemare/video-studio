-- A look (style reference) can be used in every scene of a reel. One new column, empty for existing rows.
ALTER TABLE refs ADD COLUMN everywhere INTEGER NOT NULL DEFAULT 0;
