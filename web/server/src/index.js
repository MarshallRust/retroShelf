import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import { sweep } from './loans.js';

try {
  await pool.query('SELECT 1');
} catch (err) {
  console.error(`Cannot reach Postgres at ${config.databaseUrl.replace(/:\/\/[^@]*@/, '://***@')}`);
  console.error(err.message);
  console.error('Start Postgres (or run "npm run db" in another terminal), then run "npm run migrate" and try again.');
  process.exit(1);
}

// Apply any migration that has not run yet, so updating the code never leaves the database behind.
// (Demo data is only added by "npm run migrate".)
try {
  const { migrate } = await import('../scripts/migrate.js');
  await migrate({ seed: false, log: (m) => console.log(m) });
} catch (err) {
  console.error(`Could not update the database: ${err.message}`);
  process.exit(1);
}

const app = createApp();
const server = app.listen(config.port, () => console.log(`RetroShelf API on http://localhost:${config.port}`));

const timer = setInterval(() => sweep(pool).catch((e) => console.error('sweep:', e.message)), 60_000);
timer.unref();

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { server.close(() => pool.end().finally(() => process.exit(0))); });
}
