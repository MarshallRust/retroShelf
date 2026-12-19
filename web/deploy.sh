#!/bin/bash
# Copies the web app to the Linux server ("shelf" in ~/.ssh/config), rebuilds it and restarts it.
# Run from your Mac: bash deploy.sh   (the site is down for about 40 seconds while the app restarts)
# It never deletes anything on the server: .env, uploads and demo-games there are left alone.
set -e
cd "$(dirname "$0")"
echo "Copying to the server..."
rsync -a \
  --exclude node_modules --exclude .dev-db --exclude dist --exclude uploads --exclude .env --exclude demo-games \
  ./ shelf:~/retroshelf/
echo "Rebuilding and restarting (takes about a minute)..."
ssh shelf 'cd ~/retroshelf && docker compose --profile demo up -d --build --quiet-pull 2>&1 | tail -5 && sleep 40 && docker compose ps'
echo
echo "Done. If app says (healthy), the live site has your changes."
