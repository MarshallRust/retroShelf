// Downloads the RetroShelf app kit (a zip) from a POST, then saves it like a normal download.
export async function downloadZip(url, body) {
  const res = await fetch(url, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = `Something went wrong (${res.status}).`;
    try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'RetroShelf.zip';
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60000);
  return { deviceId: Number(res.headers.get('x-device-id')) || null };
}

// Which emulator each console needs, matching the RetroShelf app.
export const NEEDS = {
  wii: { emulator: 'dolphin' }, ngc: { emulator: 'dolphin' },
  nes: { emulator: 'retroarch', core: 'mesen_libretro' }, snes: { emulator: 'retroarch', core: 'snes9x_libretro' },
  gb: { emulator: 'retroarch', core: 'mgba_libretro' }, gbc: { emulator: 'retroarch', core: 'mgba_libretro' },
  gba: { emulator: 'retroarch', core: 'mgba_libretro' },
};
export const EMULATOR_NAMES = { dolphin: 'Dolphin', retroarch: 'RetroArch' };
export const CORE_NAMES = { mesen_libretro: 'Mesen', snes9x_libretro: 'Snes9x', mgba_libretro: 'mGBA' };

/** null if this computer can open this console's games, else a sentence saying what's missing. */
export function missingFor(device, consoleSlug) {
  const need = NEEDS[consoleSlug];
  if (!need) return "RetroShelf can't open these games yet.";
  if (!device?.hasApp) return `Set up RetroShelf on ${device?.name || 'that computer'} first (Devices, Download again).`;
  const e = device.app?.emulators;
  if (!e) return null;     // the app hasn't reported yet
  if (!e[need.emulator]) return `${device.name} needs ${EMULATOR_NAMES[need.emulator]} for these games.`;
  if (need.core && !e.cores?.[need.core]) return `${device.name} needs RetroArch's ${CORE_NAMES[need.core]} core for these games.`;
  return null;
}

/** The consoles a computer can play, from what its RetroShelf app reported. */
export function playable(device) {
  return Object.keys(NEEDS).filter((c) => device?.hasApp && device.app?.emulators && !missingFor(device, c));
}
