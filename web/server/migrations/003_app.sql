-- The RetroShelf program ("the app") runs on each of your computers. It opens games when you press
-- Play, and it hosts a shelf when you choose that computer on the shelf's Manage page.
ALTER TABLE devices
  ADD COLUMN has_app     BOOLEAN NOT NULL DEFAULT false,  -- made by "Add this computer", which gives the app
  ADD COLUMN app_info    JSONB,                           -- what the app last reported: emulators found, version
  ADD COLUMN app_seen_at TIMESTAMPTZ;                     -- when the app last checked in

-- A launch request can now be downloading, and can say how far along it is or why it failed.
ALTER TABLE launch_requests DROP CONSTRAINT IF EXISTS launch_requests_status_check;
ALTER TABLE launch_requests ADD CONSTRAINT launch_requests_status_check
  CHECK (status IN ('pending', 'downloading', 'started', 'done', 'cancelled', 'failed'));
ALTER TABLE launch_requests
  ADD COLUMN progress INTEGER CHECK (progress IS NULL OR progress BETWEEN 0 AND 100),
  ADD COLUMN message  TEXT;

-- One shelf per computer, so a computer's "My shelf" folder belongs to exactly one shelf.
CREATE UNIQUE INDEX libraries_one_per_host ON libraries (host_device_id) WHERE host_device_id IS NOT NULL;
