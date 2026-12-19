-- A shelf can be hosted from the owner's own computer. The games stay on that computer;
-- the database only knows each game's file name and size, and when the host was last seen.
ALTER TABLE games
  ADD COLUMN file_name    TEXT,
  ADD COLUMN file_size    BIGINT CHECK (file_size IS NULL OR file_size >= 0),
  ADD COLUMN file_missing BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX games_one_file_per_name ON games (library_id, console_id, file_name) WHERE file_name IS NOT NULL;

ALTER TABLE libraries
  ADD COLUMN host_device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
  ADD COLUMN host_seen_at   TIMESTAMPTZ;
