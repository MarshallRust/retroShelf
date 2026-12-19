// The RetroShelf app kit for one computer: the program, its settings (this site's address, the
// computer and its key), a double-click start file for Mac or Windows, and its folders:
//   My shelf/<console>   games you share, when this computer hosts one of your shelves
//   Downloaded/<console> games RetroShelf downloads here when you press Play
//   Emulators            for Dolphin or RetroArch if you unzipped them instead of installing them
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeZip } from './zip.js';

const AGENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'host-agent');

// The consoles RetroShelf can play today, in the folder names the program reads.
export const KIT_CONSOLES = [
  ['wii', 'Wii'], ['ngc', 'GameCube'], ['nes', 'NES'], ['snes', 'SNES'],
  ['gb', 'Game Boy'], ['gbc', 'Game Boy Color'], ['gba', 'Game Boy Advance'],
];

export const KIT_OS = {
  mac: { start: 'Start RetroShelf.command', template: 'start-mac.command', zip: 'RetroShelf (Mac).zip' },
  windows: { start: 'Start RetroShelf.bat', template: 'start-windows.bat', zip: 'RetroShelf (Windows).zip' },
};

const crlf = (s) => s.replace(/\r?\n/g, '\r\n');

function readme({ os, deviceName, server }) {
  const mac = os === 'mac';
  const lines = [
    `RetroShelf for "${deviceName}"`,
    '',
    'This program connects this computer to RetroShelf. While its window is open:',
    '  - Press Play on a game on the website and it opens here.',
    '  - If you host a shelf from this computer, the people you invite can download its games.',
    '',
    `1. Double-click "${KIT_OS[os].start}".`,
    mac
      ? '   The first time, macOS says it cannot check the file. Open System Settings, Privacy & Security,\n   scroll down and click Open Anyway. The steps are on the website too.'
      : '   The first time, Windows may say it protected your PC. Click More info, then Run anyway.\n   The steps are on the website too.',
    '   The first start also downloads Node from nodejs.org into this folder (one time only).',
    '2. Leave the window open. Close it to disconnect this computer.',
    '',
    'Folders:',
    '  Downloaded   Games RetroShelf downloads when you press Play. You can delete them to save space.',
    '  My shelf     Only if you host a shelf from this computer: put the games you share here, one',
    '               folder per console. "Which folder is which.txt" lists them. Never put BIOS files here.',
    mac
      ? '  Emulators    Not needed on a Mac: drag Dolphin and RetroArch into Applications.'
      : '  Emulators    If you unzipped Dolphin or RetroArch instead of installing it, put its folder here.',
    '',
    'To play you also need the emulator for the console: Dolphin for Wii and GameCube, RetroArch for the',
    'others (with the Mesen, Snes9x and mGBA cores from its Online Updater). The Downloads page links them.',
    '',
    'Keep this folder to yourself. retroshelf.json holds a key that works like a password for this',
    'computer. If it leaks, click "Download again" for this computer on the Devices page: that switches',
    'the old key off.',
    '',
    mac
      ? 'Where to keep this folder: your home folder is best (for example /Users/you/RetroShelf).\nIn Desktop, Documents or Downloads, macOS asks if Terminal may use that folder. Click Allow.'
      : 'Where to keep this folder: your user folder is best (for example C:\\Users\\you\\RetroShelf).\nNot Program Files: Windows only lets administrators change files there.',
    '',
    `Website: ${server}`,
    '',
  ];
  return mac ? lines.join('\n') : crlf(lines.join('\n'));
}

function shelfReadme(os) {
  const text = [
    'Only used if this computer hosts one of your shelves (choose it on the shelf\'s Manage page).',
    'Put each game in the folder for its console. Files loose in this folder are ignored.',
    '',
    ...KIT_CONSOLES.map(([slug, name]) => `${slug.padEnd(5)} ${name}`),
    '',
    'New games show up on your shelf within a minute while RetroShelf is running.',
    '',
  ].join('\n');
  return os === 'mac' ? text : crlf(text);
}

/** Returns { fileName, data } for the zip. */
export function buildAppKit({ os, server, token, device, deviceName }) {
  const kit = KIT_OS[os];
  if (!kit) throw new Error(`Unknown kit system: ${os}`);
  const top = 'RetroShelf/';
  const read = (f) => fs.readFileSync(path.join(AGENT_DIR, f));
  const text = (s) => (os === 'windows' ? Buffer.from(crlf(s.toString('utf8'))) : s);
  const settings = JSON.stringify({ server, device, deviceName, token }, null, 2) + '\n';
  const entries = [
    { name: top },
    { name: top + kit.start, data: text(read(kit.template)), mode: 0o755 },
    { name: top + 'README.txt', data: readme({ os, deviceName, server }) },
    { name: top + 'retroshelf.mjs', data: read('retroshelf-host.mjs') },
    { name: top + 'retroshelf.json', data: settings, mode: 0o600 },
    ...(os === 'windows' ? [{ name: top + 'get-node.ps1', data: text(read('get-node.ps1')) }] : []),
    { name: top + 'Downloaded/' },
    { name: top + 'Emulators/' },
    { name: top + 'My shelf/' },
    { name: top + 'My shelf/Which folder is which.txt', data: shelfReadme(os) },
    ...KIT_CONSOLES.map(([slug]) => ({ name: `${top}My shelf/${slug}/` })),
  ];
  return { fileName: kit.zip, data: makeZip(entries) };
}
