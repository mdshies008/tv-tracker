-- Migration 0003: seasons.
-- Adds the season list of each series to the shared catalogue. It is filled the first time someone opens a series'
-- page (see src/series.ts), so series that were added before this migration need no conversion.
-- Once this has been applied to the remote database, add a new numbered file instead of editing it.

-- When the seasons of this series were last fetched from TMDB. NULL = never.
ALTER TABLE shows ADD COLUMN seasons_synced_at TEXT;

-- One row per season that has at least one episode. Season 0 is TMDB's "Specials".
CREATE TABLE show_seasons (
  show_id       INTEGER NOT NULL REFERENCES shows (id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL CHECK (season_number >= 0 AND season_number <= 1000),
  name          TEXT,
  air_date      TEXT,                                  -- 'YYYY-MM-DD'
  episode_count INTEGER NOT NULL CHECK (episode_count > 0),
  PRIMARY KEY (show_id, season_number)
);
