// A throwaway local Postgres for development, so you do not have to install one.
// Leave it running in its own terminal. Data lives in server/.dev-db.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../src/config.js'; // loads web/.env so DEV_DB_PORT can live there

let EmbeddedPostgres;
try {
  ({ default: EmbeddedPostgres } = await import('embedded-postgres'));
} catch {
  console.error('The embedded-postgres package is not installed (it is optional). Install Postgres yourself, or run:');
  console.error('  npm install --workspace server embedded-postgres');
  process.exit(1);
}

const dir = process.env.DEV_DB_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.dev-db');
const fresh = !fs.existsSync(path.join(dir, 'PG_VERSION'));
const port = Number(process.env.DEV_DB_PORT) || 5432;
const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'postgres', port, persistent: true });
if (fresh) await pg.initialise();
await pg.start();
console.log(`Postgres is running on localhost:${port} (user postgres, password postgres).`);
console.log('In another terminal: npm run migrate, then npm run server-dev. Ctrl+C here to stop.');
const stop = async () => { await pg.stop(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
