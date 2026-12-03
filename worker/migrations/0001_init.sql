-- Migration 0001: initial schema.
-- DRAFT: expect to revise this before the first real deploy. Once a migration has been
-- applied to the remote database, add a new numbered file instead of editing this one.

-- Profile data: one row per Google account.
-- Tracking data lives in library_entries, keyed by user_id, so it stays separate from the profile.
CREATE TABLE users (
  id           TEXT PRIMARY KEY,                       -- random UUID made by the Worker
  google_sub   TEXT NOT NULL UNIQUE,                   -- Google's stable account id ("sub" claim)
  username     TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  avatar_url   TEXT,
  bio          TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- The shared catalogue of series, one row per series, used by every user.
-- `kind` is the two-halves rule: 'anime' (animation made in Japan) or 'tv' (everything else).
-- There is deliberately no way to store a movie: nothing here allows it, and the Worker's
-- "add show" code must reject movies before they reach this table.
CREATE TABLE shows (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  kind                  TEXT NOT NULL CHECK (kind IN ('anime', 'tv')),
  title                 TEXT NOT NULL,
  original_title        TEXT,
  synopsis              TEXT,
  poster_url            TEXT,
  first_air_date        TEXT,                          -- 'YYYY-MM-DD'
  air_status            TEXT CHECK (air_status IN ('upcoming', 'airing', 'finished', 'cancelled')),
  total_episodes        INTEGER CHECK (total_episodes >= 0),
  episode_runtime_min   INTEGER CHECK (episode_runtime_min > 0),  -- used for "hours watched"
  created_at            TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_shows_kind_title ON shows (kind, title);

-- Ids of a show on other sites (MyAnimeList, TMDB, ...). Lets imports find the right show
-- and stops the same series being added twice.
CREATE TABLE show_external_ids (
  provider    TEXT NOT NULL,                           -- e.g. 'mal', 'tmdb'
  external_id TEXT NOT NULL,
  show_id     INTEGER NOT NULL REFERENCES shows (id) ON DELETE CASCADE,
  PRIMARY KEY (provider, external_id)
);
CREATE INDEX idx_show_external_ids_show ON show_external_ids (show_id);

-- One user's tracking data for one show. Every query on this table must filter by the
-- signed-in user's id.
CREATE TABLE library_entries (
  user_id          TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  show_id          INTEGER NOT NULL REFERENCES shows (id) ON DELETE CASCADE,
  status           TEXT NOT NULL CHECK (status IN ('watching', 'completed', 'on_hold', 'dropped', 'plan_to_watch')),
  score            INTEGER CHECK (score BETWEEN 1 AND 10),            -- NULL = not rated
  episodes_watched INTEGER NOT NULL DEFAULT 0 CHECK (episodes_watched >= 0),
  started_at       TEXT,                               -- 'YYYY-MM-DD'
  finished_at      TEXT,                               -- 'YYYY-MM-DD', drives the yearly stats
  rewatch_count    INTEGER NOT NULL DEFAULT 0 CHECK (rewatch_count >= 0),
  notes            TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, show_id)
);
CREATE INDEX idx_library_user_status ON library_entries (user_id, status);
CREATE INDEX idx_library_user_finished ON library_entries (user_id, finished_at);
