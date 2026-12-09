/**
 * SQLite schema migrations.
 *
 * Each entry is applied once, in order, and tracked with `PRAGMA user_version`.
 * Never edit a migration that has already been deployed – append a new one instead.
 *
 * Timestamps are stored as ISO-8601 strings in UTC (e.g. 2026-01-31T12:00:00.000Z),
 * so they sort correctly as text and parse directly with `new Date()`.
 */

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";

export const MIGRATIONS: string[] = [
  // 1 – initial schema (ported from deploy/database/full_schema.sql)
  `
  CREATE TABLE users (
    id                TEXT PRIMARY KEY,
    email             TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash     TEXT NOT NULL,
    email_verified_at TEXT,
    language          TEXT NOT NULL DEFAULT 'system',
    created_at        TEXT NOT NULL DEFAULT ${NOW},
    updated_at        TEXT NOT NULL DEFAULT ${NOW}
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX idx_sessions_user ON sessions (user_id);

  -- One-time codes sent by e-mail (account confirmation, password recovery)
  CREATE TABLE auth_codes (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose    TEXT NOT NULL CHECK (purpose IN ('signup', 'recovery')),
    code_hash  TEXT NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    PRIMARY KEY (user_id, purpose)
  );

  -- Profiles: real registered users (id = users.id) and virtual players
  CREATE TABLE profiles (
    id         TEXT PRIMARY KEY,
    nickname   TEXT NOT NULL,
    avatar_url TEXT,
    type       TEXT NOT NULL CHECK (type IN ('real', 'virtual')),
    owner_id   TEXT REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE UNIQUE INDEX idx_profiles_nickname_real ON profiles (nickname) WHERE type = 'real';
  CREATE UNIQUE INDEX idx_profiles_nickname_owner_virtual ON profiles (nickname, owner_id) WHERE type = 'virtual';
  CREATE INDEX idx_profiles_owner ON profiles (owner_id);

  CREATE TABLE tournaments (
    id         TEXT PRIMARY KEY,
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished')),
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX idx_tournaments_created_by ON tournaments (created_by);

  CREATE TABLE tournament_participants (
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    profile_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    PRIMARY KEY (tournament_id, profile_id)
  );
  CREATE INDEX idx_participants_profile ON tournament_participants (profile_id);

  CREATE TABLE matches (
    id            TEXT PRIMARY KEY,
    player1_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    player2_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    score1        INTEGER NOT NULL DEFAULT 0,
    score2        INTEGER NOT NULL DEFAULT 0,
    timestamp     TEXT NOT NULL DEFAULT ${NOW},
    created_at    TEXT NOT NULL DEFAULT ${NOW},
    created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
    tournament_id TEXT REFERENCES tournaments(id) ON DELETE SET NULL
  );
  CREATE INDEX idx_matches_player1 ON matches (player1_id);
  CREATE INDEX idx_matches_player2 ON matches (player2_id);
  CREATE INDEX idx_matches_tournament ON matches (tournament_id);

  CREATE TABLE match_games (
    match_id   TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    game_index INTEGER NOT NULL,
    p1_score   INTEGER NOT NULL,
    p2_score   INTEGER NOT NULL,
    PRIMARY KEY (match_id, game_index)
  );

  CREATE TABLE user_favorites (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, profile_id)
  );

  CREATE TABLE tournament_medals (
    id            TEXT PRIMARY KEY,
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    profile_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    medal         TEXT NOT NULL CHECK (medal IN ('gold', 'silver', 'bronze')),
    UNIQUE (tournament_id, profile_id)
  );
  CREATE INDEX idx_medals_profile ON tournament_medals (profile_id);
  `,
];
