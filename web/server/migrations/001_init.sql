-- RetroShelf web app schema. Plain SQL, applied in file order by scripts/migrate.js.

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9_.-]{2,23}$'),
  email         TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per signed-in browser. The cookie holds a random token; only its hash is stored.
CREATE TABLE auth_sessions (
  id           TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_agent   TEXT,
  ip           TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);

CREATE TABLE consoles (
  id   SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE libraries (
  id          SERIAL PRIMARY KEY,
  owner_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The owner has an accepted 'owner' row too, so every permission check is the same join.
CREATE TABLE memberships (
  id           SERIAL PRIMARY KEY,
  library_id   INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  status       TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'accepted')),
  invited_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ,
  UNIQUE (library_id, user_id)
);
CREATE INDEX memberships_user_idx ON memberships(user_id, status);

CREATE TABLE games (
  id         SERIAL PRIMARY KEY,
  library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  console_id INTEGER NOT NULL REFERENCES consoles(id),
  title      TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  region     TEXT,
  year       INTEGER CHECK (year BETWEEN 1970 AND 2100),
  cover_file TEXT,
  copies     INTEGER NOT NULL DEFAULT 1 CHECK (copies BETWEEN 1 AND 20),
  notes      TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX games_library_idx ON games(library_id);

-- A loan is one copy checked out to one person. Open = returned_at IS NULL and due_at in the future.
CREATE TABLE loans (
  id          SERIAL PRIMARY KEY,
  game_id     INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at      TIMESTAMPTZ NOT NULL,
  returned_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX loans_one_open_per_user ON loans(game_id, user_id) WHERE returned_at IS NULL;
CREATE INDEX loans_game_idx ON loans(game_id);

CREATE TABLE waitlist (
  id         SERIAL PRIMARY KEY,
  game_id    INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (game_id, user_id)
);

CREATE TABLE devices (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  platform     TEXT NOT NULL DEFAULT 'other' CHECK (platform IN ('windows', 'mac', 'linux', 'other')),
  token_hash   TEXT NOT NULL UNIQUE,
  last_seen_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX devices_user_idx ON devices(user_id);

CREATE TABLE launch_requests (
  id         SERIAL PRIMARY KEY,
  game_id    INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  device_id  INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'started', 'done', 'cancelled', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX launch_requests_device_idx ON launch_requests(device_id, status);

CREATE TABLE play_sessions (
  id                SERIAL PRIMARY KEY,
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id           INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  device_id         INTEGER REFERENCES devices(id) ON DELETE SET NULL,
  launch_request_id INTEGER REFERENCES launch_requests(id) ON DELETE SET NULL,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at          TIMESTAMPTZ,
  seconds           INTEGER CHECK (seconds >= 0)
);
CREATE INDEX play_sessions_user_idx ON play_sessions(user_id, started_at DESC);
CREATE INDEX play_sessions_game_idx ON play_sessions(game_id);

INSERT INTO consoles (slug, name) VALUES
  ('wii', 'Wii'), ('ngc', 'GameCube'), ('wiiu', 'Wii U'),
  ('nes', 'NES'), ('snes', 'SNES'), ('n64', 'Nintendo 64'),
  ('gb', 'Game Boy'), ('gbc', 'Game Boy Color'), ('gba', 'Game Boy Advance'),
  ('genesis', 'Genesis'), ('psx', 'PlayStation'), ('ps2', 'PlayStation 2'), ('psp', 'PSP');
