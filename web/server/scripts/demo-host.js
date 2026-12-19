// Keeps the demo shelf ("Homebrew Shelf", owned by demo_host) online all the time, so the
// professor can try downloads without anyone's laptop being open. It is the normal host
// program, pointed at web/demo-games, with a device token it makes for itself on each start.
//
//   npm run demo-host            (DEMO_SERVER defaults to http://localhost:PORT)
//   DEMO_SERVER=http://app:4000 DEMO_GAMES=/games node server/scripts/demo-host.js   (Docker)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../src/config.js';
import { runAgent } from '../../host-agent/retroshelf-host.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OWNER = process.env.DEMO_OWNER || 'demo_host';
const SHELF = process.env.DEMO_SHELF || 'Homebrew Shelf';
const DEVICE = 'Demo host (always on)';
const server = process.env.DEMO_SERVER || `http://localhost:${config.port}`;
const folder = path.resolve(process.env.DEMO_GAMES || path.join(here, '..', '..', 'demo-games'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A fresh token for the demo device. The previous one stops working. */
async function demoToken() {
  const db = new pg.Client({ connectionString: config.databaseUrl });
  await db.connect();
  try {
    const { rows: [s] } = await db.query(
      `SELECT l.id, u.id AS owner FROM libraries l JOIN users u ON u.id = l.owner_id
        WHERE u.username = $1 AND l.name = $2 ORDER BY l.id LIMIT 1`, [OWNER, SHELF]);
    if (!s) return null;
    const token = 'rsd_' + crypto.randomBytes(24).toString('base64url');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    await db.query('BEGIN');
    await db.query('DELETE FROM devices WHERE user_id = $1 AND name = $2', [s.owner, DEVICE]);
    await db.query("INSERT INTO devices (user_id, name, platform, token_hash) VALUES ($1, $2, 'linux', $3)", [s.owner, DEVICE, hash]);
    await db.query('COMMIT');
    return { token, shelf: s.id };
  } finally {
    await db.end();
  }
}

if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });
let got = null;
for (let tries = 0; !got; tries++) {
  try { got = await demoToken(); } catch (e) { console.log(`Waiting for the database (${e.code || e.message})...`); }
  if (!got) {
    if (tries === 0) console.log(`Waiting for ${OWNER}'s "${SHELF}" to exist (it is made by npm run migrate when SEED_DEMO is on)...`);
    await sleep(10000);
  }
}
console.log(`Demo host for "${SHELF}" (shelf ${got.shelf}), games from ${folder}, server ${server}.`);
let agent;
for (;;) {
  try {
    agent = runAgent({ server, token: got.token, shelf: got.shelf, folder });
    await agent.ready;
    break;
  } catch (e) {
    console.log(`The app is not answering yet (${e.cause?.code || e.message}). Trying again in 5 s.`);
    await sleep(5000);
  }
}
const quit = async () => { await agent.stop(); process.exit(0); };
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
const stopped = await agent.finished;
if (stopped) process.exit(1);   // Docker restarts it with a fresh token
