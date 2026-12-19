import { query } from './db.js';
import { HttpError } from './util.js';

/** The user's accepted membership in a library, or a 404 (we never say whether a library exists). */
export async function memberOf(libraryId, userId) {
  const { rows: [row] } = await query(
    `SELECT l.id, l.name, l.description, l.owner_id, l.created_at, m.role
       FROM libraries l JOIN memberships m ON m.library_id = l.id
      WHERE l.id = $1 AND m.user_id = $2 AND m.status = 'accepted'`,
    [libraryId, userId],
  );
  if (!row) throw new HttpError(404, 'No such shelf.');
  return row;
}

export async function ownerOf(libraryId, userId) {
  const lib = await memberOf(libraryId, userId);
  if (lib.role !== 'owner') throw new HttpError(403, 'Only the shelf owner can do that.');
  return lib;
}

/** A game plus the caller's role in its library. 404 unless the caller is an accepted member. */
export async function gameFor(gameId, userId, client) {
  const run = client ? client.query.bind(client) : query;
  const { rows: [row] } = await run(
    `SELECT g.*, c.slug AS console_slug, c.name AS console_name, m.role
       FROM games g
       JOIN consoles c ON c.id = g.console_id
       JOIN memberships m ON m.library_id = g.library_id AND m.user_id = $2 AND m.status = 'accepted'
      WHERE g.id = $1`,
    [gameId, userId],
  );
  if (!row) throw new HttpError(404, 'No such game.');
  return row;
}
