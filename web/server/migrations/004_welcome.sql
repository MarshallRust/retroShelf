-- First sign-in. Like Plex, a new account sees a short welcome once. NULL means not seen yet.
ALTER TABLE users ADD COLUMN welcomed_at TIMESTAMPTZ;
UPDATE users SET welcomed_at = now();   -- accounts that already exist have used the app

-- Inviting an email address that has no account yet, the way Plex does it. The owner gets a link
-- to send (RetroShelf sends no email). Signing up with that email, or opening the link while
-- signed in, turns it into a normal invite on that account.
CREATE TABLE email_invites (
  id         SERIAL PRIMARY KEY,
  library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  email      TEXT NOT NULL,
  token      TEXT NOT NULL UNIQUE,
  invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_by INTEGER REFERENCES users(id) ON DELETE CASCADE,
  claimed_at TIMESTAMPTZ,
  UNIQUE (library_id, email)
);
CREATE INDEX email_invites_email_idx ON email_invites (email) WHERE claimed_by IS NULL;
