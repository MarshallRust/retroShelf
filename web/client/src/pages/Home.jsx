import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAction, useLoad } from '../hooks.js';
import { Cover, Empty, ErrorNote, Field, Loading, Page, ConsoleTag } from '../components/ui.jsx';
import { ago } from '../format.js';
import { readPref, writePref } from '../prefs.js';
import InviteList from './InviteList.jsx';

export function CreateLibrary({ onDone }) {
  const [form, setForm] = useState({ name: '', description: '' });
  const { busy, error, run } = useAction();
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api.post('/api/libraries', form); await onDone(r.library); }); }}>
      <Field label="Shelf name"><input value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="Family games" /></Field>
      <Field label="Description (optional)"><textarea value={form.description} maxLength={500} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
      <ErrorNote error={error} />
      <div><button className="btn btn-led" disabled={busy}>Create shelf</button></div>
    </form>
  );
}


const TODO = [
  { key: 'joinedShelf', label: 'Accept a shelf someone shared with you', to: () => '/invites' },
  { key: 'checkedOut', label: 'Check out a game, or join a waitlist', to: (w) => (w.sharedShelves[0] ? `/libraries/${w.sharedShelves[0].id}` : w.myShelf ? `/libraries/${w.myShelf.id}` : null) },
  { key: 'addedComputer', label: 'Add your computer (the RetroShelf app)', to: () => '/devices' },
  { key: 'hostsShelf', label: 'Host your own shelf', to: () => null, create: true },
  { key: 'invitedSomeone', label: 'Invite someone to your shelf', to: (w) => (w.myShelf ? `/libraries/${w.myShelf.id}/members` : null) },
];

/** "Getting started" on Home: what a new account can try, ticked off as it happens. Hide it any time. */
function GettingStarted({ onCreate }) {
  const w = useLoad(() => api.get('/api/welcome'), []);
  const [hidden, setHidden] = useState(() => readPref('hideGettingStarted') === '1');
  if (hidden || !w.data) return null;
  const done = TODO.filter((t) => w.data.done[t.key]).length;
  if (done === TODO.length) return null;
  return (
    <section className="panel getting-started" aria-label="Getting started">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Getting started <span className="muted">· {done} of {TODO.length}</span></h2>
        <div className="row">
          <Link className="linklike" to="/welcome?tour=1">Take the tour again</Link>
          <button className="linklike" onClick={() => { writePref('hideGettingStarted', '1'); setHidden(true); }}>Hide</button>
        </div>
      </div>
      <ul className="checklist">
        {TODO.map((t) => {
          const ok = w.data.done[t.key];
          const to = t.to(w.data);
          return (
            <li key={t.key} className={ok ? 'done' : ''}>
              <span className="tick" aria-hidden="true">{ok ? '✓' : ''}</span>
              {ok ? <span>{t.label}</span>
                : t.create ? <button className="linklike" onClick={onCreate}>{t.label}</button>
                : to ? <Link to={to}>{t.label}</Link> : <span className="muted">{t.label} (host a shelf first)</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function Home() {
  const { user, libraries, refresh, pendingInvites } = useAuth();
  const history = useLoad(() => api.get('/api/history'), []);
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();

  return (
    <Page
      title={`Hi, ${user.username}`}
      sub="Your shelves, and what you were playing."
      actions={<button className="btn" onClick={() => setCreating((c) => !c)}>{creating ? 'Cancel' : 'Host a shelf'}</button>}
    >
      <GettingStarted onCreate={() => { setCreating(true); window.scrollTo(0, 0); }} />

      {creating && (
        <div className="panel">
          <h2>Host a shelf</h2>
          <p className="muted">You own it, you add the games, and you decide who can see it. You can invite people by username afterwards.</p>
          <CreateLibrary onDone={async (lib) => { await refresh(); nav(`/libraries/${lib.id}/manage`); }} />
        </div>
      )}

      {pendingInvites > 0 && (
        <section className="block">
          <h2>Invites</h2>
          <InviteList onChange={refresh} />
        </section>
      )}

      <section className="block">
        <h2>Your shelves</h2>
        {libraries.length === 0 ? (
          <Empty title="No shelves yet">
            Host your own, or ask a friend to invite you. They will need your username: <b>{user.username}</b>.
          </Empty>
        ) : (
          <div className="lib-grid">
            {libraries.map((l) => (
              <Link key={l.id} to={`/libraries/${l.id}`} className="lib-card">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h3>{l.name}</h3>
                  <span className={`pill ${l.role === 'owner' ? 'pill-ok' : ''}`}>{l.role === 'owner' ? 'You host this' : `from ${l.owner}`}</span>
                </div>
                {l.description && <p className="muted">{l.description}</p>}
                <p className="muted">{l.gameCount} {l.gameCount === 1 ? 'game' : 'games'} · {l.memberCount} {l.memberCount === 1 ? 'person' : 'people'}</p>
              </Link>
            ))}
          </div>
        )}
      </section>

      <Loading state={history}>
        {(h) => h.continuePlaying.length > 0 && (
          <section className="block">
            <h2>Continue playing</h2>
            <div className="shelf">
              {h.continuePlaying.map((g) => (
                <Link key={g.gameId} to={`/games/${g.gameId}`} className="game-card">
                  <Cover game={{ ...g, console: g.console }} />
                  <div className="meta"><strong>{g.title}</strong><span className="avail">{ago(g.lastPlayed)}</span><ConsoleTag slug={g.console} /></div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </Loading>
    </Page>
  );
}
