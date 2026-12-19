import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAction, useLoad } from '../hooks.js';
import { ConsoleTag, Confirm, ErrorNote, Field, Page, Spinner } from '../components/ui.jsx';
import { ago, bytes, detectPlatform } from '../format.js';
import GetApp from '../components/GetApp.jsx';

const BLANK = { title: '', console: 'wii', region: '', year: '', copies: 1, notes: '' };

function GameForm({ libraryId, consoles, editing, onSaved, onCancel }) {
  const [f, setF] = useState(BLANK);
  const file = useRef(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    setF(editing ? { title: editing.title, console: editing.console, region: editing.region || '', year: editing.year || '', copies: editing.copies, notes: editing.notes || '' } : BLANK);
    if (file.current) file.current.value = '';
  }, [editing]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(f)) fd.append(k, v);
      if (file.current?.files[0]) fd.append('cover', file.current.files[0]);
      if (editing) await api.form('PATCH', `/api/games/${editing.id}`, fd);
      else await api.form('POST', `/api/libraries/${libraryId}/games`, fd);
      setF(BLANK);
      if (file.current) file.current.value = '';
      await onSaved();
    });
  };
  return (
    <form className="form form-wide" onSubmit={submit}>
      <div className="full"><h2>{editing ? `Edit ${editing.title}` : 'Add a game'}</h2></div>
      <Field label="Title"><input value={f.title} onChange={set('title')} maxLength={100} required /></Field>
      <Field label="Console">
        <select value={f.console} onChange={set('console')}>{consoles.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
      </Field>
      <Field label="Region (optional)"><input value={f.region} onChange={set('region')} maxLength={20} placeholder="NTSC-U" /></Field>
      <Field label="Year (optional)"><input type="number" value={f.year} onChange={set('year')} min={1970} max={2100} /></Field>
      <Field label="Copies you own" hint="This many people can play it at the same time."><input type="number" value={f.copies} onChange={set('copies')} min={1} max={20} required /></Field>
      <Field label="Cover art (optional)" hint="PNG, JPEG, WebP or GIF, up to 2 MB."><input type="file" ref={file} accept="image/png,image/jpeg,image/webp,image/gif" /></Field>
      <div className="full"><Field label="Notes (optional)"><textarea value={f.notes} onChange={set('notes')} maxLength={500} /></Field></div>
      <div className="full"><ErrorNote error={error} /></div>
      <div className="full row">
        <button className="btn btn-led" disabled={busy}>{editing ? 'Save changes' : 'Add game'}</button>
        {editing && <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function TerminalWay({ shelf }) {
  const [folder, setFolder] = useState('');
  const [token, setToken] = useState('');
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAction();
  const create = () => run(async () => {
    const r = await api.post('/api/devices', { name: `Host: ${shelf.name}`.slice(0, 40), platform: detectPlatform() });
    setToken(r.token);
  });
  const command = token && `node retroshelf-host.mjs --server ${window.location.origin} --token ${token} --shelf ${shelf.id} --folder "${(folder.trim() || '~/Games').replace(/"/g, '')}"`;
  return (
    <details className="advanced">
      <summary>Host from a terminal instead (Linux, or a computer without the app)</summary>
      <ol className="steps" style={{ marginTop: 10 }}>
        <li>Put your games in one folder, with a folder inside it for each console: <code>wii</code>, <code>ngc</code>, <code>nes</code>, <code>snes</code>, <code>gb</code>, <code>gbc</code>, <code>gba</code>.</li>
        <li>Install <a href="https://nodejs.org/en/download" target="_blank" rel="noreferrer">Node</a> (18 or newer) and <a href="/api/host/agent.mjs" download>download the host program</a>.</li>
        <li>Type the full path of your games folder, then get your command.</li>
      </ol>
      <div className="form">
        <Field label="Games folder on your computer" hint="For example /Users/you/Games or C:\Games. The host program only reads inside it.">
          <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="~/Games" />
        </Field>
        <ErrorNote error={error} />
        <div><button className="btn" disabled={busy} onClick={create}>{token ? 'Make a new command' : 'Get my command'}</button></div>
      </div>
      {command && (
        <div style={{ marginTop: 14 }}>
          <p className="note"><b>Open Terminal in the folder where you saved the host program, paste this, and leave it running.</b> The token inside works like a password and is shown only once. If you lose it, make a new one here and remove the old computer on the Devices page.</p>
          <pre className="code">{command}</pre>
          <button className="btn btn-ghost btn-small" onClick={() => { navigator.clipboard?.writeText(command); setCopied(true); }}>{copied ? 'Copied' : 'Copy command'}</button>
        </div>
      )}
    </details>
  );
}

const CONSOLE_DIRS = <>(<code>wii</code>, <code>ngc</code>, <code>nes</code>, <code>snes</code>, <code>gb</code>, <code>gbc</code>, <code>gba</code>)</>;

function HostPanel({ shelf, onChange }) {
  const devices = useLoad(() => api.get('/api/devices'), []);
  const { busy, error, run } = useAction();
  const host = shelf.host;
  const apps = devices.data?.devices.filter((d) => d.hasApp) || [];
  const choose = (value) => run(async () => {
    await api.patch(`/api/libraries/${shelf.id}`, { hostDeviceId: value ? Number(value) : null });
    await onChange();
    await devices.reload();
  });
  const picker = (
    <Field label={host?.deviceId ? 'Host from' : 'Or use a computer that already has RetroShelf'} hint="One computer hosts one shelf.">
      <select value={host?.deviceId || ''} disabled={busy} onChange={(e) => choose(e.target.value)}>
        <option value="">Not hosted</option>
        {apps.map((d) => (
          <option key={d.id} value={d.id} disabled={Boolean(d.hosts && d.hosts.id !== shelf.id)}>
            {d.name}{d.app?.online ? ' (connected)' : ''}{d.hosts && d.hosts.id !== shelf.id ? ` (hosts ${d.hosts.name})` : ''}
          </option>
        ))}
      </select>
    </Field>
  );
  return (
    <div className="panel">
      <h2>Host this shelf from your computer</h2>
      <p>
        {host?.online ? <span className="pill pill-ok">Online now{host.computer ? ` on ${host.computer}` : ''}</span>
          : host?.deviceId ? <span className="pill pill-warn">Offline. {host.computer} {host.seenAt ? `was last seen ${ago(host.seenAt)}` : 'has not connected yet'}</span>
          : <span className="pill pill-warn">Not hosted</span>}
      </p>
      {host?.deviceId ? (
        <>
          <p>Put the games you share in the <b>My shelf</b> folder inside RetroShelf on {host.computer}, one folder per console {CONSOLE_DIRS}. They show up here a few seconds after they finish copying.</p>
          {!host.online && <p className="note">To bring it online, open the RetroShelf folder on {host.computer} and double-click <b>Start RetroShelf</b>.</p>}
          {apps.length > 0 && <div className="form">{picker}</div>}
        </>
      ) : (
        <>
          <p>Your games stay on your computer. On the computer that has them, download RetroShelf from here: it comes set up to host this shelf. Start it, and it opens its <b>My shelf</b> folder for you to drop games into.</p>
          <GetApp hostShelf={shelf.id} />
          {apps.length > 0 && <div className="form" style={{ marginTop: 14 }}>{picker}</div>}
        </>
      )}
      <ErrorNote error={error} />
      <TerminalWay shelf={shelf} />
    </div>
  );
}

export default function Manage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { refresh } = useAuth();
  const lib = useLoad(() => api.get(`/api/libraries/${id}`), [id]);
  const games = useLoad(() => api.get(`/api/libraries/${id}/games?sort=recent`), [id]);
  const consoles = useLoad(() => api.get('/api/consoles'), []);
  const [editing, setEditing] = useState(null);
  const [details, setDetails] = useState({ name: '', description: '' });
  const rename = useAction();
  const del = useAction();

  // Fill the form once per shelf, so the polling below never overwrites what you are typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (lib.data) setDetails({ name: lib.data.library.name, description: lib.data.library.description }); }, [lib.data?.library.id]);
  // Follow the host computer: every 4 s while waiting for it to come online, every 20 s after.
  const waiting = Boolean(lib.data?.library.host?.deviceId && !lib.data.library.host.online);
  useEffect(() => {
    const t = setInterval(() => { lib.reload(); games.reload(); }, waiting ? 4000 : 10000);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, waiting]);

  if (lib.loading || consoles.loading) return <div className="page"><Spinner /></div>;
  if (lib.error) return <div className="page"><ErrorNote error={lib.error} /></div>;
  const l = lib.data.library;
  if (l.role !== 'owner') return <div className="page"><ErrorNote error="Only the shelf owner can manage games." /><Link to={`/libraries/${id}`}>Back to the shelf</Link></div>;

  return (
    <Page title="Manage shelf" sub={l.name} back={{ to: `/libraries/${l.id}`, label: l.name }}>
      <HostPanel shelf={l} onChange={async () => { await lib.reload(); await games.reload(); }} />

      <div className="panel">
        <h2>Name and description</h2>
        <form className="form" onSubmit={(e) => { e.preventDefault(); rename.run(async () => { await api.patch(`/api/libraries/${id}`, details); await lib.reload(); await refresh(); }); }}>
          <Field label="Name"><input value={details.name} maxLength={60} onChange={(e) => setDetails({ ...details, name: e.target.value })} required /></Field>
          <Field label="Description"><textarea value={details.description} maxLength={500} onChange={(e) => setDetails({ ...details, description: e.target.value })} /></Field>
          <ErrorNote error={rename.error} />
          <div><button className="btn" disabled={rename.busy}>Save</button></div>
        </form>
      </div>

      <div className="panel">
        <GameForm libraryId={id} consoles={consoles.data.consoles} editing={null}
          onSaved={async () => { await games.reload(); await lib.reload(); await refresh(); }} onCancel={() => {}} />
      </div>

      <section className="block">
        <h2>Games ({games.data?.games.length ?? 0})</h2>
        <ErrorNote error={games.error} />
        {games.data && (
          <div className="table-wrap"><table>
            <thead><tr><th>Title</th><th>Console</th><th className="num">Copies</th><th className="num">Out</th><th>On host</th><th /></tr></thead>
            <tbody>
              {games.data.games.map((g) => (
                <Fragment key={g.id}>
                <tr className={editing?.id === g.id ? 'editing' : undefined}>
                  <td><Link to={`/games/${g.id}`}>{g.title}</Link></td>
                  <td><ConsoleTag slug={g.console} name={g.consoleName} /></td>
                  <td className="num">{g.copies}</td>
                  <td className="num">{g.copiesOut}</td>
                  <td>{g.file ? (g.file.missing ? <span className="pill pill-warn">Missing</span> : bytes(g.file.size)) : <span className="muted">no file</span>}</td>
                  <td className="row" style={{ justifyContent: 'flex-end' }}>
                    <button className="btn btn-ghost btn-small" aria-expanded={editing?.id === g.id} onClick={() => setEditing(editing?.id === g.id ? null : g)}>{editing?.id === g.id ? 'Close' : 'Edit'}</button>
                    <Confirm label={`Delete ${g.title}? Anyone playing it loses their copy.`} className="btn btn-danger btn-small"
                      onConfirm={async () => { await api.del(`/api/games/${g.id}`); await games.reload(); await lib.reload(); await refresh(); }}>Delete</Confirm>
                  </td>
                </tr>
                {editing?.id === g.id && (
                  // Edits open right under the game, so the page stays where you are.
                  <tr className="edit-row"><td colSpan={6}>
                    <GameForm libraryId={id} consoles={consoles.data.consoles} editing={editing}
                      onSaved={async () => { setEditing(null); await games.reload(); await lib.reload(); await refresh(); }} onCancel={() => setEditing(null)} />
                  </td></tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="block">
        <h2>Delete this shelf</h2>
        <p className="muted">Removes the shelf, its games, loans and everyone's access. Play history for it goes too.</p>
        <ErrorNote error={del.error} />
        <Confirm label={`Delete "${l.name}" for good?`} disabled={del.busy}
          onConfirm={() => del.run(async () => { await api.del(`/api/libraries/${id}`, { confirm: 'delete' }); await refresh(); nav('/'); })}>Delete shelf</Confirm>
      </section>
    </Page>
  );
}
