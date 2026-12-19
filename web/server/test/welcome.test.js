import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, Client, signedUp, libraryWithGame, pool } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.close(); await pool.end(); });

test('first sign-in: a new account sees the welcome once', async () => {
  const fresh = await signedUp(app.base, 'newbie');
  assert.equal((await fresh.get('/api/auth/me')).body.user.welcomeDone, false);
  const w = (await fresh.get('/api/welcome')).body;
  assert.equal(w.welcomeDone, false);
  assert.deepEqual(w.done, { joinedShelf: false, checkedOut: false, addedComputer: false, played: false, hostsShelf: false, invitedSomeone: false });
  assert.equal((await fresh.post('/api/welcome/done')).status, 200);
  assert.equal((await fresh.get('/api/auth/me')).body.user.welcomeDone, true);
  // Signing in again later does not bring it back.
  const again = new Client(app.base);
  const r = await again.post('/api/auth/login', { username: fresh.username, password: 'password123' });
  assert.equal(r.body.user.welcomeDone, true);
  assert.equal((await new Client(app.base).get('/api/welcome')).status, 401);
});

test('Plex-style email invite: waits for an account with that email, then shows up as an invite', async () => {
  const owner = await signedUp(app.base, 'host');
  const { lib, game } = await libraryWithGame(owner, { copies: 2 });

  // A username that does not exist still says so; an email that does not exist makes a waiting invite.
  const bad = await owner.post(`/api/libraries/${lib.id}/invites`, { username: 'no-such-person' });
  assert.equal(bad.status, 404);
  assert.match(bad.body.error, /email/);
  const inv = await owner.post(`/api/libraries/${lib.id}/invites`, { username: 'Prof.Smith@USU.edu' });
  assert.equal(inv.status, 201);
  assert.equal(inv.body.pending, true);
  assert.equal(inv.body.invited, 'prof.smith@usu.edu');
  assert.match(inv.body.link, /^\/join\/[A-Za-z0-9_-]{20,}$/);
  // Inviting again gives the same link back.
  const again = await owner.post(`/api/libraries/${lib.id}/invites`, { username: 'prof.smith@usu.edu' });
  assert.equal(again.status, 200);
  assert.equal(again.body.link, inv.body.link);

  // The owner sees it on People; other members do not.
  const people = (await owner.get(`/api/libraries/${lib.id}/members`)).body;
  assert.equal(people.emailInvites.length, 1);
  assert.equal(people.emailInvites[0].email, 'prof.smith@usu.edu');

  // The link page works signed out and says who invited them to what.
  const token = inv.body.link.split('/').pop();
  const pub = await new Client(app.base).get(`/api/join/${token}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.invite.shelf, 'Test Library');
  assert.equal(pub.body.invite.owner, owner.username);
  assert.equal(pub.body.invite.gameCount, 1);
  assert.equal((await new Client(app.base).get('/api/join/not-a-real-token-at-all')).status, 404);
  assert.equal((await new Client(app.base).post(`/api/join/${token}`, { action: 'accept' })).status, 401);

  // Signing up with that email: the invite is waiting, like Plex.
  const prof = new Client(app.base);
  const su = await prof.post('/api/auth/signup', { username: 'profsmith', email: 'prof.smith@usu.edu', password: 'password123' });
  assert.equal(su.status, 201);
  assert.equal(su.body.user.welcomeDone, false);
  assert.equal((await prof.get('/api/auth/me')).body.pendingInvites, 1);
  assert.equal((await prof.get(`/api/games/${game.id}`)).status, 404);   // an invite is not access
  assert.equal((await owner.get(`/api/libraries/${lib.id}/members`)).body.emailInvites.length, 0);

  // Opening the link after signing up accepts that same invite.
  const acc = await prof.post(`/api/join/${token}`, { action: 'accept' });
  assert.equal(acc.status, 200);
  assert.equal(acc.body.libraryId, lib.id);
  assert.equal((await prof.get(`/api/games/${game.id}`)).status, 200);
  const w = (await prof.get('/api/welcome')).body;
  assert.equal(w.done.joinedShelf, true);
  assert.equal(w.sharedShelves[0].name, 'Test Library');
  assert.equal(w.pendingInvites, 0);
  assert.equal((await owner.get('/api/welcome')).body.done.invitedSomeone, true);

  // Somebody else cannot reuse the link.
  const other = await signedUp(app.base, 'other');
  assert.equal((await other.get(`/api/join/${token}`)).status, 404);
  assert.equal((await other.post(`/api/join/${token}`, { action: 'accept' })).status, 404);
});

test('invite link works even if they signed up with a different email; owner can cancel; decline', async () => {
  const owner = await signedUp(app.base, 'host2');
  const { lib } = await libraryWithGame(owner);
  const a = await owner.post(`/api/libraries/${lib.id}/invites`, { username: 'someone@example.com' });
  const b = await owner.post(`/api/libraries/${lib.id}/invites`, { username: 'cancel-me@example.com' });
  const c = await owner.post(`/api/libraries/${lib.id}/invites`, { username: 'no-thanks@example.com' });
  const tok = (r) => r.body.link.split('/').pop();

  // Different email than the one invited: the link still works for the person holding it.
  const pal = await signedUp(app.base, 'pal');
  assert.equal((await pal.get(`/api/join/${tok(a)}`)).status, 200);
  assert.equal((await pal.post(`/api/join/${tok(a)}`, { action: 'accept' })).status, 200);
  assert.equal((await pal.get(`/api/libraries/${lib.id}`)).status, 200);
  // The owner's own link is refused with a hint.
  assert.equal((await owner.post(`/api/join/${tok(b)}`, { action: 'accept' })).status, 400);

  // Cancel: only the owner, and then the link is dead.
  const list = (await owner.get(`/api/libraries/${lib.id}/members`)).body.emailInvites;
  const cancel = list.find((e) => e.email === 'cancel-me@example.com');
  assert.equal((await pal.del(`/api/libraries/${lib.id}/email-invites/${cancel.id}`)).status, 403);
  assert.equal((await owner.del(`/api/libraries/${lib.id}/email-invites/${cancel.id}`)).status, 200);
  assert.equal((await new Client(app.base).get(`/api/join/${tok(b)}`)).status, 404);

  // Decline removes it.
  const nope = await signedUp(app.base, 'nope');
  assert.equal((await nope.post(`/api/join/${tok(c)}`, { action: 'decline' })).status, 200);
  assert.equal((await nope.get(`/api/libraries/${lib.id}`)).status, 404);
  assert.equal((await nope.get('/api/auth/me')).body.pendingInvites, 0);
  assert.equal((await owner.get(`/api/libraries/${lib.id}/members`)).body.emailInvites.length, 0);

  // Adding the invited email to an existing account later also picks the invite up.
  const d = await owner.post(`/api/libraries/${lib.id}/invites`, { username: 'later@example.com' });
  assert.equal(d.status, 201);
  const late = await signedUp(app.base, 'late');
  assert.equal((await late.patch('/api/account', { email: 'later@example.com', currentPassword: 'password123' })).status, 200);
  assert.equal((await late.get('/api/auth/me')).body.pendingInvites, 1);
});
