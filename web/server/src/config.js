import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

// A .env file next to package.json fills in anything not already set (DATABASE_URL, PORT, ...).
try {
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
} catch { /* no .env file, which is fine */ }

export const config = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/retroshelf',
  uploadDir: process.env.UPLOAD_DIR || path.join(root, 'uploads'),
  clientDist: process.env.CLIENT_DIST || path.join(root, 'client', 'dist'),
  // 1 = trust one proxy hop (Cloudflare Tunnel, nginx). Needed so https shows up as https.
  trustProxy: process.env.TRUST_PROXY === undefined ? 1 : Number(process.env.TRUST_PROXY),
  seedDemo: process.env.SEED_DEMO !== 'false',
  loanHours: Number(process.env.LOAN_HOURS || 24),
  sessionDays: Number(process.env.SESSION_DAYS || 30),
  maxSessionHours: Number(process.env.MAX_SESSION_HOURS || 4),
  signupsPerHour: Number(process.env.SIGNUPS_PER_HOUR || 20),
  // The address the host kit should call home to. Empty = the address the browser used.
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  launcherUrl: process.env.LAUNCHER_URL || 'https://github.com/MarshallRust/retroShelf',
};
