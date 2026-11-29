#!/usr/bin/env bash
# Copy the library to the backup drive. Schedule weekly with cron, e.g.:
#   0 3 * * 0 /srv/retroshelf/server/scripts/backup.sh
set -euo pipefail
SRC="${LIBRARY_PATH:-/srv/retroshelf/library}/"
DEST="${BACKUP_PATH:-/mnt/backup/retroshelf-library}/"
rsync -a --info=progress2 "$SRC" "$DEST"
