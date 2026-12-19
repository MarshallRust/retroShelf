# Plan

## Phases
1. **Server running.** The library laptop runs `dev_server.py` headless and
   shares the games folder. Invite one friend on the home network.
2. **Joining and playing.** A friend's computer joins with an invite, downloads
   a game and its emulator, and plays it. Remotes and Close game.
3. **Launcher UI** on top of that, plus controller presets and Wiimote /
   DolphinBar detection.
4. **Installer** and a start-here guide for friends.
5. **More consoles** and `ingest.py`.
6. **Next:** Tailscale addresses in invites for friends outside the house,
   then save syncing per account.
7. **Stretch:** Cemu auto-tuning, phone as a motion controller.

## Decisions so far
- RetroShelf works like Plex, with its own pieces (RomM isn't used):
  - Accounts (hub.py), like plex.tv: one computer runs them (the library
    laptop: `python3 dev_server.py --hub`, or "Run accounts on this computer"
    on the sign-in page). Everyone signs in or creates an account there, from
    any RetroShelf. Reaching it needs your network (Tailscale later), so you
    still decide who can sign up. Passwords are salted PBKDF2; sign-in tokens
    and server secrets are stored hashed.
  - Game servers (server.py): anyone can host one from Settings. It belongs
    to their account. It checks every visitor's token with the account
    service (answers kept 2 minutes) and checks in every minute with its
    addresses so people can find it.
  - Sharing: the owner shares by username; the other person sees the invite
    in their app and accepts or declines. Owners can unshare any time.
  - The app (core.py) signs in one account per computer, shows the libraries
    that account can use in a picker, downloads games and plays them locally.
  - Every browser, on the computer itself or on another device, opens on the
    same sign-in page (ui/login.html), with Sign in and Create account.
  - Remote: each signed-in computer checks in with the account service every
    minute (its name and home-network address). The "Playing on" menu lists
    that account's computers; picking one sends Play, Download, Close game and
    the rest to it, with the account's token. The other computer accepts only
    the same account. A browser on a phone signs in and then picks a computer.
    Computers allow this by default (Settings can turn it off).
  - A computer with no screen: `python3 dev_server.py --setup` sets up
    accounts, your account and the hosted folder from the terminal.
  - Ten wrong passwords from one address block it for ten minutes.
- Close game asks the emulator to quit the way its window's close button
  would, so saves get written; Force close is offered only if that fails.
  In RetroArch, L + R + Start + Select on the controller also closes the game.
- Files: settings, accounts (hub-data/), sign-ins and logs live in the
  launcher folder, or in the folder RETROSHELF_DATA points to (for Docker
  volumes later: one container for accounts, one for the game server).
- Logging (logs.py): logs/retroshelf.log, rotated at 2 MB. Every web
  request gets a number, who sent it, the result, size and time. Each
  emulator's output goes to logs/emulators/<name>.log. Keys and invite codes
  are masked. Settings has "Copy recent log".
- Friends outside the house will reach a library through Tailscale node
  sharing. Nothing is public.
- Games are compressed before they go in the library (.rvz for Wii/GameCube,
  .chd for PS1/PS2, .cso for PSP).
- Windows first. Mac later, mostly blocked on Cemu.
- Cartridge consoles run in RetroArch with one core each: Mesen (NES),
  Snes9x (SNES) and mGBA (Game Boy, Game Boy Color, GBA). The launcher passes
  `-L <core> --appendconfig <override.cfg> <game>`, so its simple settings
  (full screen, sharp/smooth picture) apply to that launch only. Esc quits
  back to RetroShelf. If RetroArch or a core is missing, standalone Mesen is
  used instead, and the launcher says exactly what to download.
- Controls are set once in RetroShelf (launcher/controls.py, saved to
  controls.json) in three layers. The base layer binds keyboard keys and
  gamepad buttons to actions (confirm, back, move, shoulders, triggers, camera,
  D-pad, pause, walk). Each console's buttons are split into those actions, so
  one bind covers every console. On top sits a controller-type layer (Xbox,
  Nintendo, PlayStation, GameCube, generic) that decides which physical button
  is "confirm" so the letters on the pad match the game. Exceptions for a
  single console sit last and survive a preset change only if the player says
  so. Before every launch the launcher writes the emulator's own files:
  RetroArch keys plus a per-game remap for each player, and Dolphin's
  GCPadNew.ini (ports 1-4) with SIDevice set in Dolphin.ini. Wii Remotes are
  left alone. Esc always quits.
- Controllers are found with SDL (pysdl2) and named by vendor/product ID, with
  the browser Gamepad API as a fallback. Player 2+ get a port only when a pad
  is plugged in. A Wii U GameCube adapter switches every port to passthrough.
- Older controls.json files convert automatically; the old file is kept as
  controls.v<N>.backup.json.
- Emulators install themselves. launcher/tools.py downloads pinned builds
  (Dolphin 2609b, RetroArch 1.22.2, plus the Mesen, Snes9x and mGBA cores)
  from each project's official site into launcher/tools/, and the Microsoft
  Visual C++ runtime on Windows when Dolphin needs it. A game's page offers
  "Install Dolphin to play", and by default downloading a game also fetches
  its emulator. To move to newer builds, change the version numbers in
  tools.py and test one game per console first.
- Disc consoles stay on standalone emulators (Dolphin, later Cemu and PCSX2).
- Dolphin is not forked. The launcher writes its config files and starts it
  with `-u`, `-b` and `-e`.
- PS1/PS2 BIOS files are never bundled. Each player supplies their own.
- Wii U dumps (keys, games, updates, saves) come first, before the console dies.

## Library folders
A shared folder holds one folder per console (library_scan.py), using the
names RomM used: wii, ngc (GameCube), wiiu, ps2, psx (PS1), psp, nes, snes,
gb, gbc, gba. Files elsewhere are ignored.
