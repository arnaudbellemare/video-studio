-- Filter refusals (Claudia port, M2.2). Additive: existing rows keep NULL. A refused take keeps status 'failed';
-- decline_kind (null for an ordinary failure) says a filter refused it. start_json is the browser's start input
-- (picture and song-slice refs, the change), so a reworded take is rebuilt with fresh links. ladder_json logs each
-- scene's recovery attempts.
ALTER TABLE takes ADD COLUMN decline_kind TEXT;
ALTER TABLE takes ADD COLUMN start_json TEXT;
ALTER TABLE reels ADD COLUMN ladder_json TEXT;
