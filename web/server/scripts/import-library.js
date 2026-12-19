// Makes a library from a folder of games you already have: <folder>/<console>/<file>.
// Titles only. No game file is read, copied or uploaded.
//   npm run import-library -- <your username> [folder] [library name]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, query } from '../src/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const [username, folderArg, nameArg] = process.argv.slice(2);
if (!username) {
  console.error('Usage: npm run import-library -- <your username> [folder] [library name]');
  process.exit(1);
}
const folder = path.resolve(folderArg || path.join(here, '..', '..', '..', 'library', 'roms'));
const libName = nameArg || 'My games';
const SKIP = /bios|\.(sav|srm|state|ini|txt|json|zip\.part)$/i;

// "Legend of Zelda, The - Twilight Princess (USA) (En,Fr,Es) (Rev 2).nkit 2.iso"
//   -> "The Legend of Zelda: Twilight Princess", NTSC-U
export function describe(file) {
  let name = file.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/\.nkit( \d+)?$/i, '');
  const tags = [...name.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]);
  const region = tags.some((t) => /usa/i.test(t)) ? 'NTSC-U'
    : tags.some((t) => /japan/i.test(t)) ? 'NTSC-J'
    : tags.some((t) => /europe|australia/i.test(t)) ? 'PAL' : null;
  name = name.replace(/\s*\([^)]*\)/g, '').replace(/\s*\[[^\]]*\]/g, '').trim();
  name = name.replace(/^(.*?), (The|A|An)( - |$)/i, (m, rest, art, sep) => `${art} ${rest}${sep}`);
  name = name.replace(/ - /g, ': ').replace(/\s+/g, ' ').trim();
  return { title: name, region };
}

const found = [];
for (const slug of fs.readdirSync(folder)) {
  const dir = path.join(folder, slug);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const file of fs.readdirSync(dir)) {
    if (file.startsWith('.') || SKIP.test(file) || !fs.statSync(path.join(dir, file)).isFile()) continue;
    found.push({ slug, ...describe(file) });
  }
}

const { rows: [user] } = await query('SELECT id FROM users WHERE username = $1', [username.toLowerCase()]);
if (!user) {
  console.error(`No web account called "${username}". Create it in the app first (Create account), then run this again.`);
  await pool.end();
  process.exit(1);
}
const { rows: consoles } = await query('SELECT id, slug FROM consoles');
const consoleId = Object.fromEntries(consoles.map((c) => [c.slug, c.id]));

let { rows: [lib] } = await query('SELECT id FROM libraries WHERE owner_id = $1 AND name = $2', [user.id, libName]);
if (!lib) {
  ({ rows: [lib] } = await query('INSERT INTO libraries (owner_id, name, description) VALUES ($1, $2, $3) RETURNING id',
    [user.id, libName, 'Game list only. The game files stay on the computers that own them.']));
  await query("INSERT INTO memberships (library_id, user_id, role, status, responded_at) VALUES ($1, $2, 'owner', 'accepted', now())", [lib.id, user.id]);
}

let added = 0;
for (const g of found) {
  if (!consoleId[g.slug]) { console.log(`skipped (no console "${g.slug}"): ${g.title}`); continue; }
  const { rowCount } = await query(
    `INSERT INTO games (library_id, console_id, title, region, copies)
     SELECT $1, $2, $3, $4, 1 WHERE NOT EXISTS
       (SELECT 1 FROM games WHERE library_id = $1 AND console_id = $2 AND lower(title) = lower($3))`,
    [lib.id, consoleId[g.slug], g.title, g.region]);
  if (rowCount) { added++; console.log(`added: ${g.title} (${g.slug}${g.region ? ', ' + g.region : ''})`); }
  else console.log(`already there: ${g.title}`);
}
console.log(`Done. ${added} added to "${libName}" for ${username}.`);
await pool.end();
