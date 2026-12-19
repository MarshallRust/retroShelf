import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { Confirm, Empty, ErrorNote, Field, Loading, Page } from '../components/ui.jsx';
import { ago, CONSOLES, detectPlatform } from '../format.js';
import { downloadZip, CORE_NAMES, playable } from '../kit.js';
import GetApp from '../components/GetApp.jsx';

const PLATFORMS = { windows: 'Windows', mac: 'Mac', linux: 'Linux', other: 'Other' };
const OS_LABEL = { mac: 'Mac', windows: 'Windows' };

function AppStatus({ d }) {
  if (!d.hasApp) return <span className="muted">Not set up</span>;
  if (d.app?.online) return <span className="pill pill-ok">Connected</span>;
  return <span className="pill pill-warn">{d.app?.seenAt ? `Last connected ${ago(d.app.seenAt)}` : 'Never connected'}</span>;
}

function Emulators({ d }) {
  const e = d.app?.emulators;
  if (!e) return <span className="muted">{d.hasApp ? 'Shows up once it connects' : ''}</span>;
  const cores = Object.entries(e.cores || {}).filter(([, v]) => v).map(([k]) => CORE_NAMES[k]);
  const can = playable(d);
  return (
    <>
      <span className="emu">
        <span className={e.dolphin ? 'has' : 'lacks'}>Dolphin</span>
        <span className={e.retroarch ? 'has' : 'lacks'}>RetroArch{cores.length ? ` (${cores.join(', ')})` : ''}</span>
      </span>
      <small className="muted can-play">
        {can.length === 7 ? 'Plays everything RetroShelf supports.' : can.length ? `Plays ${can.map((c) => CONSOLES[c].name).join(', ')}.` : 'Plays nothing yet.'}
        {can.length < 7 && <> <Link to={`/emulators/${d.platform === 'windows' ? 'windows' : 'mac'}`}>Get the emulators</Link></>}
      </small>
    </>
  );
}

export default function Devices() {
  const state = useLoad(() => api.get('/api/devices'), []);
  // Follow the apps: connection and emulators found update every 10 seconds.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => state.reload(), 10000); return () => clearInterval(t); }, []);
  const nav = useNavigate();
  const mine = detectPlatform();
  const order = mine === 'windows' ? ['windows', 'mac'] : ['mac', 'windows'];
  const other = useAction();

  const again = (d, os) => other.run(async () => {
    await downloadZip(`/api/devices/${d.id}/kit`, { os });
    nav(`/setup/${os}?downloaded=1`);
  });

  return (
    <Page title="Devices" sub="The computers you play on. Each one runs the RetroShelf app, which opens games when you press Play.">
      <div className="panel">
        <h2>Add this computer</h2>
        <p className="muted">Download RetroShelf for this computer, unzip it and double-click Start. While its window is open, pressing Play on a game downloads it here and opens it in the right emulator. The same app hosts your shelf if you pick this computer on the shelf's Manage page.</p>
        <GetApp />
        <p className="muted">The app has a key for this computer built in, so keep it to yourself. <Link to={`/setup/${order[0]}`}>How to open it</Link></p>
      </div>

      <section className="block">
        <h2>Your computers</h2>
        <ErrorNote error={other.error} />
        <Loading state={state}>
          {({ devices }) => devices.length === 0 ? <Empty title="No computers yet">Add the one you are on now. You can add up to 10.</Empty> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Name</th><th>RetroShelf app</th><th>Emulators</th><th>Hosts</th><th /></tr></thead>
              <tbody>{devices.map((d) => {
                const os = d.platform === 'windows' ? 'windows' : 'mac';
                return (
                  <tr key={d.id}>
                    <td><b>{d.name}</b><br /><small className="muted">{PLATFORMS[d.platform]}</small></td>
                    <td><AppStatus d={d} /></td>
                    <td><Emulators d={d} /></td>
                    <td>{d.hosts ? <Link to={`/libraries/${d.hosts.id}`}>{d.hosts.name}</Link> : <span className="muted">Nothing</span>}</td>
                    <td className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn btn-ghost btn-small" disabled={other.busy} title="A fresh copy of the app for this computer. The old copy's key stops working."
                        onClick={() => again(d, os)}>Download again</button>
                      <Confirm className="btn btn-danger btn-small" label={`Remove ${d.name}? Its RetroShelf app stops working${d.hosts ? `, and "${d.hosts.name}" goes offline` : ''}.`}
                        onConfirm={() => other.run(async () => { await api.del(`/api/devices/${d.id}`); await state.reload(); })}>Remove</Confirm>
                    </td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
        </Loading>
        <p className="muted">Download again gives you a fresh copy of the app for that computer. Use it if you lost the folder or think someone else has it: the old copy's key stops working.</p>
      </section>
    </Page>
  );
}
