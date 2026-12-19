// Test setup: a throwaway database, the real Express app on a random port, and a cookie-keeping client.
process.env.DATABASE_URL ||= 'postgres://postgres:postgres@localhost:5432/retroshelf_test';
process.env.UPLOAD_DIR ||= `${process.env.TMPDIR || '/tmp'}/retroshelf-test-uploads`;
process.env.CLIENT_DIST = '/nonexistent';
process.env.SIGNUPS_PER_HOUR = '1000';

const { migrate } = await import('../scripts/migrate.js');
const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db.js');

export { pool };

export async function startApp() {
  await migrate({ seed: false, log: () => {} });
  await pool.query('TRUNCATE users, libraries, auth_sessions RESTART IDENTITY CASCADE');
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

export class Client {
  constructor(base) { this.base = base; this.cookie = ''; }
  async req(method, path, body, { raw = false, headers = {} } = {}) {
    const init = { method, headers: { cookie: this.cookie, ...headers } };
    if (body !== undefined) {
      if (body instanceof FormData) init.body = body;
      else { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
    }
    const res = await fetch(this.base + path, init);
    const set = res.headers.getSetCookie?.() || [];
    for (const c of set) {
      const [pair] = c.split(';');
      const [name, ...rest] = pair.split('=');
      const val = rest.join('=');
      const jar = Object.fromEntries(this.cookie.split('; ').filter(Boolean).map((p) => p.split(/=(.*)/s).slice(0, 2)));
      if (val === '' || /expires=Thu, 01 Jan 1970/i.test(c)) delete jar[name]; else jar[name] = val;
      this.cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    }
    if (raw) return res;
    let json = null;
    try { json = await res.json(); } catch { /* no body */ }
    return { status: res.status, body: json, headers: res.headers };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  patch(p, b = {}) { return this.req('PATCH', p, b); }
  del(p, b) { return this.req('DELETE', p, b); }
}

let n = 0;
export async function signedUp(base, name) {
  const c = new Client(base);
  const username = `${name}_${++n}`.toLowerCase();
  const r = await c.post('/api/auth/signup', { username, password: 'password123' });
  if (r.status !== 201) throw new Error(`signup failed: ${JSON.stringify(r.body)}`);
  c.username = username;
  c.id = r.body.user.id;
  return c;
}

export async function libraryWithGame(owner, { copies = 1, console: cons = 'nes', title = 'Test Game' } = {}) {
  const lib = (await owner.post('/api/libraries', { name: 'Test Library' })).body.library;
  const game = (await owner.post(`/api/libraries/${lib.id}/games`, { title, console: cons, copies })).body.game;
  return { lib, game };
}

export async function shareWith(owner, member, lib) {
  const inv = await owner.post(`/api/libraries/${lib.id}/invites`, { username: member.username });
  if (inv.status !== 201) throw new Error(`invite failed: ${JSON.stringify(inv.body)}`);
  const list = (await member.get('/api/invites')).body.invites;
  const r = await member.patch(`/api/invites/${list.find((i) => i.libraryId === lib.id).id}`, { action: 'accept' });
  if (r.status !== 200) throw new Error('accept failed');
}
