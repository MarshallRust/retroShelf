import { Router } from 'express';
import { config } from '../config.js';
import { query } from '../db.js';
import { ah } from '../util.js';

export const miscRouter = Router();

miscRouter.get('/health', ah(async (req, res) => {
  await query('SELECT 1');
  const { rowCount } = await query("SELECT 1 FROM users WHERE username = 'demo_member'");
  res.json({ ok: true, demo: rowCount > 0 });
}));

miscRouter.get('/consoles', ah(async (req, res) => {
  const { rows } = await query('SELECT slug, name FROM consoles ORDER BY id');
  res.json({ consoles: rows });
}));

// Official download pages only. RetroShelf never hosts emulators, game files or BIOS files.
export const DOWNLOADS = [
  {
    id: 'retroshelf', name: 'RetroShelf app', for: 'Every computer you play or host on',
    blurb: 'Opens games when you press Play: it downloads the game and starts the right emulator. It also hosts your shelf if you pick that computer on the shelf\'s Manage page. Get it from Devices, Add this computer.',
    links: [
      { label: 'Go to Devices', url: '/devices', platforms: ['windows', 'mac', 'linux'] },
      { label: 'Set up on a Mac', url: '/setup/mac', platforms: ['mac'] },
      { label: 'Set up on Windows', url: '/setup/windows', platforms: ['windows'] },
    ],
  },
  {
    id: 'dolphin', name: 'Dolphin', for: 'Wii and GameCube',
    blurb: 'The emulator RetroShelf uses for Wii and GameCube games. Windows, macOS and Linux builds.',
    links: [
      { label: 'Dolphin downloads', url: 'https://dolphin-emu.org/download/', platforms: ['windows', 'mac', 'linux'] },
      { label: 'How to set it up for RetroShelf', url: '/emulators', platforms: ['windows', 'mac'] },
    ],
  },
  {
    id: 'retroarch', name: 'RetroArch', for: 'NES, SNES, Game Boy, Game Boy Color, Game Boy Advance',
    blurb: 'Runs the cartridge consoles through small plug-ins called cores. After installing, open it once and download the Mesen, Snes9x and mGBA cores (Online Updater, Core Downloader). RetroShelf picks the right one.',
    links: [
      { label: 'RetroArch downloads', url: 'https://www.retroarch.com/?page=platforms', platforms: ['windows', 'mac', 'linux'] },
      { label: 'How to set it up for RetroShelf', url: '/emulators', platforms: ['windows', 'mac'] },
    ],
  },
  {
    id: 'mesen', name: 'Mesen', for: 'NES and SNES (backup)',
    blurb: 'A standalone NES and SNES emulator. The RetroShelf app uses RetroArch\'s Mesen core instead, so you only need this if you play outside RetroShelf.',
    links: [{ label: 'Mesen downloads', url: 'https://www.mesen.ca/', platforms: ['windows', 'mac', 'linux'] }],
  },
  {
    id: 'cemu', name: 'Cemu', for: 'Wii U (planned)',
    blurb: 'Wii U support in RetroShelf is not finished. Cemu is the emulator it will use.',
    links: [{ label: 'Cemu downloads', url: 'https://cemu.info/', platforms: ['windows', 'mac', 'linux'] }],
  },
  {
    id: 'ppsspp', name: 'PPSSPP', for: 'PSP (planned)',
    blurb: 'PSP support is planned.',
    links: [{ label: 'PPSSPP downloads', url: 'https://www.ppsspp.org/download', platforms: ['windows', 'mac', 'linux'] }],
  },
  {
    id: 'duckstation', name: 'DuckStation', for: 'PlayStation (planned)',
    blurb: 'PlayStation 1 support is planned.',
    links: [{ label: 'DuckStation', url: 'https://www.duckstation.org/', platforms: ['windows', 'mac', 'linux'] }],
  },
  {
    id: 'pcsx2', name: 'PCSX2', for: 'PlayStation 2 (planned)',
    blurb: 'PlayStation 2 support is planned.',
    links: [{ label: 'PCSX2 downloads', url: 'https://pcsx2.net/downloads/', platforms: ['windows', 'mac', 'linux'] }],
  },
];

miscRouter.get('/downloads', (req, res) => {
  res.json({
    downloads: DOWNLOADS,
    notes: [
      'These links go to each emulator\'s own website. RetroShelf does not host emulators.',
      'Hosting from a terminal instead of the app (Linux): download the host program at /api/host/agent.mjs and follow the Manage page.',
      'RetroShelf never includes or downloads game files or BIOS files. You supply games you own.',
    ],
  });
});
