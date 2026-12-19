import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const PASSWORD = 'retroshelf-demo';
const tokenHash = () => crypto.createHash('sha256').update(crypto.randomBytes(24)).digest('hex');

/**
 * Demo data: a host and a member, a library of homebrew and freely distributable games,
 * a copy that is already checked out (so the waitlist can be tried), a few weeks of play
 * history, and an invite waiting for the host. Only runs when there are no accounts yet.
 * `db` is a pg Client or Pool.
 */
export async function seedDemo(db) {
  const { rows: [{ n }] } = await db.query('SELECT count(*)::int AS n FROM users');
  if (n > 0) return false;
  const hash = await bcrypt.hash(PASSWORD, 10);
  const user = async (username) =>
    (await db.query('INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id', [username, hash])).rows[0].id;
  const host = await user('demo_host');
  const member = await user('demo_member');
  // demo_host is the site owner's demo account, so it skips the welcome. demo_member sees it on first sign-in.
  await db.query('UPDATE users SET welcomed_at = now(), welcome_done = true WHERE id = $1', [host]);

  const library = async (owner, name, description) => {
    const { rows: [l] } = await db.query('INSERT INTO libraries (owner_id, name, description) VALUES ($1, $2, $3) RETURNING id', [owner, name, description]);
    await db.query("INSERT INTO memberships (library_id, user_id, role, status, responded_at) VALUES ($1, $2, 'owner', 'accepted', now())", [l.id, owner]);
    return l.id;
  };
  const game = async (lib, slug, title, { year = null, region = null, copies = 1, notes = '' } = {}) =>
    (await db.query(
      `INSERT INTO games (library_id, console_id, title, region, year, copies, notes)
       VALUES ($1, (SELECT id FROM consoles WHERE slug = $2), $3, $4, $5, $6, $7) RETURNING id`,
      [lib, slug, title, region, year, copies, notes])).rows[0].id;

  const shelf = await library(host, 'Homebrew Shelf', 'Freely distributable and homebrew games. This is demo data: no commercial game files are involved.');
  await db.query("INSERT INTO memberships (library_id, user_id, role, status, invited_by, responded_at) VALUES ($1, $2, 'member', 'accepted', $3, now() - interval '12 days')", [shelf, member, host]);

  const tobu = await game(shelf, 'gb', 'Tobu Tobu Girl', { year: 2017, copies: 2, notes: 'Free Game Boy homebrew.' });
  const anguna = await game(shelf, 'gba', 'Anguna', { copies: 1, notes: 'Free GBA action game. One copy, so it is a good one for trying the waitlist.' });
  const tilt = await game(shelf, 'nes', 'Super Tilt Bro.', { copies: 4, notes: 'Open-source NES fighting game.' });
  const mages = await game(shelf, 'nes', 'Micro Mages', { year: 2019, copies: 1, notes: 'NES platformer by Morphcat Games.' });
  const wii = await game(shelf, 'wii', 'Sample Wii game', { region: 'NTSC-U', copies: 2, notes: 'Placeholder entry for the demo. Add your own games.' });
  await game(shelf, 'ngc', 'Sample GameCube game', { region: 'NTSC-U', copies: 1, notes: 'Placeholder entry for the demo.' });

  const hostPc = (await db.query("INSERT INTO devices (user_id, name, platform, token_hash) VALUES ($1, 'Demo Windows PC', 'windows', $2) RETURNING id", [host, tokenHash()])).rows[0].id;
  const memberMac = (await db.query("INSERT INTO devices (user_id, name, platform, token_hash) VALUES ($1, 'Demo MacBook', 'mac', $2) RETURNING id", [member, tokenHash()])).rows[0].id;

  // Anguna's only copy is out, so the next person to ask joins the waitlist.
  await db.query("INSERT INTO loans (game_id, user_id, started_at, due_at) VALUES ($1, $2, now() - interval '1 hour', now() + interval '23 hours')", [anguna, member]);

  const played = (user, device, g, daysAgo, minutes) => db.query(
    `INSERT INTO play_sessions (user_id, game_id, device_id, started_at, ended_at, seconds)
     VALUES ($1, $2, $3, now() - make_interval(days => $4, mins => $5), now() - make_interval(days => $4), $5 * 60)`,
    [user, g, device, daysAgo, minutes]);
  for (const [u, d, g, days, mins] of [
    [host, hostPc, tobu, 14, 35], [host, hostPc, tobu, 9, 50], [host, hostPc, tilt, 8, 40], [host, hostPc, mages, 3, 65],
    [host, hostPc, wii, 2, 90], [member, memberMac, tobu, 11, 25], [member, memberMac, tilt, 7, 55], [member, memberMac, tilt, 5, 30],
    [member, memberMac, anguna, 4, 45], [member, memberMac, mages, 1, 20],
  ]) await played(u, d, g, days, mins);
  await db.query(
    'INSERT INTO play_sessions (user_id, game_id, device_id, started_at) VALUES ($1, $2, $3, now() - interval \'1 hour\')', [member, anguna, memberMac]);

  // An invite waiting for the host, so Accept and Decline can be tried.
  const coop = await library(member, 'Weekend Co-op', 'Games demo_member plays with friends.');
  await game(coop, 'snes', 'Sample SNES game', { copies: 2, notes: 'Placeholder entry for the demo.' });
  await db.query("INSERT INTO memberships (library_id, user_id, role, status, invited_by) VALUES ($1, $2, 'member', 'invited', $3)", [coop, host, member]);
  return true;
}
