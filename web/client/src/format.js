export const CONSOLES = {
  wii: { name: 'Wii', color: '#27a3c8' },
  ngc: { name: 'GameCube', color: '#6b4fbb' },
  wiiu: { name: 'Wii U', color: '#1e90d6' },
  nes: { name: 'NES', color: '#c2453b' },
  snes: { name: 'SNES', color: '#7a6fb0' },
  n64: { name: 'Nintendo 64', color: '#2e9e63' },
  gb: { name: 'Game Boy', color: '#7d8b3a' },
  gbc: { name: 'Game Boy Color', color: '#d0762c' },
  gba: { name: 'Game Boy Advance', color: '#4d57c9' },
  genesis: { name: 'Genesis', color: '#222a35' },
  psx: { name: 'PlayStation', color: '#5a6c85' },
  ps2: { name: 'PlayStation 2', color: '#2c4a8c' },
  psp: { name: 'PSP', color: '#1f2933' },
};
export const consoleColor = (slug) => CONSOLES[slug]?.color || '#5b6675';

export function hours(seconds) {
  const s = Number(seconds) || 0;
  if (s < 60) return s ? '<1 min' : '0 min';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m % 60).padStart(2, '0')} min`;
}

export function ago(iso) {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

export function inHours(iso) {
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  if (s <= 0) return 'now';
  if (s < 3600) return `in ${Math.ceil(s / 60)} min`;
  return `in ${Math.round(s / 3600)} h`;
}

export function dateOnly(iso) {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** "Chrome on macOS" and so on, from a User-Agent. Good enough to recognise your own browsers. */
export function describeBrowser(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'unknown system';
  return `${browser} on ${os}`;
}

export function detectPlatform() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod|Android/.test(ua)) return 'other';    // phones say "like Mac OS X"; they can't run RetroShelf
  if (/Windows/.test(ua)) return 'windows';
  if (/Mac OS X|Macintosh/.test(ua)) return 'mac';
  if (/Linux/.test(ua) && !/Android/.test(ua)) return 'linux';
  return 'other';
}

export function bytes(n) {
  if (!Number.isFinite(n)) return '';
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${Math.round(n / 1048576)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
