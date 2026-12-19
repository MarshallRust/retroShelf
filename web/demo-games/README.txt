Demo games for the always-online demo shelf ("Homebrew Shelf", owned by demo_host).

Only put free homebrew games here, the kind whose authors let anyone download them.
Never commercial games and never BIOS files. Nothing in this folder goes into git.

The demo shelf already lists these games, and a file attaches to its entry by title:

  gb/Tobu Tobu Girl.gb          free Game Boy homebrew (Tangram Games, itch.io)
  gba/Anguna.gba                free GBA game (from its author's site)
  nes/Super Tilt Bro.nes        open-source NES game (itch.io)

Micro Mages is a paid game, so leave it without a file. It shows what a game with
no file looks like.

Run it:
  npm run demo-host                                  on your own computer, next to npm run server-dev
  docker compose --profile demo up -d --build        on the server, together with the app
