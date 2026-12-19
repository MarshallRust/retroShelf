-- The welcome shows until the person leaves it (Create shelf, Go to my home page, Open a shelf, or Skip).
-- After that it never opens by itself again, only from "Take the tour again" on Home.
ALTER TABLE users ADD COLUMN welcome_done BOOLEAN NOT NULL DEFAULT false;
UPDATE users SET welcome_done = (welcomed_at IS NOT NULL);
