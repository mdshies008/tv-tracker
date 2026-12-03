-- Migration 0002: login sessions.
-- The browser keeps a random token; only its SHA-256 hash is stored here, so a leaked
-- database does not leak usable tokens.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,                           -- hex SHA-256 of the session token
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL                               -- UTC, same format as datetime('now')
);
CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_expires ON sessions (expires_at);
