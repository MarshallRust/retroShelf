# Plan

## Phases
1. **Server running.** Ubuntu, Tailscale, RomM, my Wii games. Share with one
   friend using plain Dolphin. This alone is a working product.
2. **Command-line launcher.** List games from RomM, download one, launch it
   in Dolphin.
3. **Launcher UI** on top of that, plus controller presets and Wiimote /
   DolphinBar detection.
4. **Installer** and a start-here guide for friends.
5. **More consoles** and `ingest.py`.
6. **Stretch:** save syncing, Cemu auto-tuning, phone as a motion controller.

## Decisions so far
- Friends reach the server through Tailscale node sharing. Nothing is public.
- Games are compressed before they go in the library (.rvz for Wii/GameCube,
  .chd for PS1/PS2, .cso for PSP).
- Windows first. Mac later, mostly blocked on Cemu.
- Dolphin is not forked. The launcher writes its config files and starts it
  with `-u`, `-b` and `-e`.
- PS1/PS2 BIOS files are never bundled. Each player supplies their own.
- Wii U dumps (keys, games, updates, saves) come first, before the console dies.

## Library folders
RomM expects `roms/<platform>/`. Folder names follow RomM's platform slugs:
wii, ngc (GameCube), wiiu, ps2, psx (PS1), psp. Double-check these against
RomM's docs before the first scan.
