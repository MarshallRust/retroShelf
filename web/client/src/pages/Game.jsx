import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { ConsoleTag, Cover, ErrorNote, Page, Spinner } from '../components/ui.jsx';
import { bytes, hours, inHours } from '../format.js';
import { missingFor } from '../kit.js';

export default function Game() {
  const { id } = useParams();
  const state = useLoad(() => api.get(`/api/games/${id}`), [id]);
  const devices = useLoad(() => api.get('/api/devices'), []);
  const requests = useLoad(() => api.get('/api/launch-requests'), [id]);
  const { busy, error, setError, run } = useAction();
  const dl = useAction();
  const [game, setGame] = useState(null);
  const [deviceId, setDeviceId] = useState('');
  const [sent, setSent] = useState('');

  useEffect(() => { if (state.data) setGame(state.data.game); }, [state.data]);
  const working = requests.data?.requests.some((r) => r.gameId === Number(id) && ['pending', 'downloading', 'started'].includes(r.status));
  useEffect(() => {
    // While a game is on its way to a computer, follow along every 2 seconds.
    const t = setInterval(() => { requests.reload(); if (!working) { state.reload(); devices.reload(); } }, working ? 2000 : 15000);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, working]);
  useEffect(() => {
    if (!deviceId && devices.data?.devices.length) setDeviceId(String(devices.data.devices[0].id));
  }, [devices.data, deviceId]);

  if (state.loading && !game) return <div className="page"><Spinner /></div>;
  if (state.error) return <div className="page"><ErrorNote error={state.error} /><Link to="/">Back to home</Link></div>;
  if (!game) return null;
  const { library } = state.data;
  const mine = requests.data?.requests.filter((r) => r.gameId === game.id) || [];
  const active = mine.find((r) => ['pending', 'downloading', 'started'].includes(r.status));
  const lastFailed = !active && mine[0]?.status === 'failed' ? mine[0] : null;
  const device = devices.data?.devices.find((d) => String(d.id) === deviceId);
  const notReady = device && missingFor(device, game.console);

  const act = (fn) => run(async () => { setSent(''); const r = await fn(); if (r?.game) setGame(r.game); await requests.reload(); return r; });
  const waitlist = () => act(() => api.post(`/api/games/${game.id}/waitlist`));
  const leaveWaitlist = () => act(() => api.del(`/api/games/${game.id}/waitlist`));
  const giveBack = () => act(() => api.post(`/api/loans/${game.myLoan.id}/return`));
  const stop = () => act(async () => { await api.post(`/api/launch-requests/${active.id}/stop`); return null; }).then(() => state.reload());
  // A 409 from checkout or play still carries the fresh game numbers.
  const onFull = (e) => { if (e.data?.game) setGame(e.data.game); };
  const withFull = (fn) => async () => { try { await fn(); } catch (e) { onFull(e); throw e; } };

  const free = game.available;
  return (
    <Page title={game.title} back={{ to: `/libraries/${library.id}`, label: library.name }}
      actions={library.role === 'owner' && <Link className="btn btn-ghost" to={`/libraries/${library.id}/manage`}>Edit</Link>}>
      <div className="game-layout">
        <Cover game={game} size="big" />
        <div>
          <div className="row"><ConsoleTag slug={game.console} name={game.consoleName} />{game.region && <span className="pill">{game.region}</span>}{game.year && <span className="pill">{game.year}</span>}</div>
          {game.notes && <p style={{ marginTop: 12 }}>{game.notes}</p>}

          <div className="panel" style={{ marginTop: 18 }}>
            <h2>Copies</h2>
            <div className="meter" aria-hidden="true">
              {Array.from({ length: game.copies }, (_, i) => <i key={i} className={i < free ? '' : 'out'} />)}
            </div>
            <p>{free > 0 ? <><b>{free}</b> of {game.copies} {game.copies === 1 ? 'copy is' : 'copies are'} free.</> : <b>Every copy is checked out.</b>}
              {game.waiting > 0 && <> {game.waiting} {game.waiting === 1 ? 'person is' : 'people are'} waiting.</>}</p>
            <p className="muted">The owner has {game.copies} {game.copies === 1 ? 'copy' : 'copies'}, so only that many people can play at once. A copy comes back when you return it or after 24 hours.</p>
            <ErrorNote error={error} />
            <div className="row">
              {game.myLoan ? (
                <>
                  <span className="pill pill-ok">You have a copy · returns {inHours(game.myLoan.dueAt)}</span>
                  <button className="btn btn-ghost" disabled={busy} onClick={giveBack}>Return it</button>
                </>
              ) : game.myWaitPosition ? (
                <>
                  <span className="pill pill-warn">You are #{game.myWaitPosition} in line</span>
                  <button className="btn btn-ghost" disabled={busy} onClick={leaveWaitlist}>Leave the line</button>
                </>
              ) : free > 0 ? (
                <button className="btn btn-led" disabled={busy} onClick={() => run(withFull(async () => { const r = await api.post(`/api/games/${game.id}/checkout`); setGame(r.game); }))}>Check out a copy</button>
              ) : (
                <button className="btn" disabled={busy} onClick={waitlist}>Join the waitlist</button>
              )}
            </div>
          </div>

          {game.file && (
            <div className="panel">
              <h2>Download</h2>
              {game.file.missing ? <p className="muted">The host's computer no longer has this file.</p>
                : !game.hostOnline ? <p className="muted">The host's computer is offline. Downloads work while it is on.</p>
                : library.role !== 'owner' && !game.myLoan ? <p className="muted">Check out a copy first, then download it.</p>
                : <p className="muted">Comes straight from the host's computer through this site. {bytes(game.file.size)}, so big games take a while.</p>}
              <ErrorNote error={dl.error} />
              <div className="row">
                <button className="btn btn-led" disabled={dl.busy || game.file.missing || !game.hostOnline || (library.role !== 'owner' && !game.myLoan)}
                  onClick={() => dl.run(async () => { await api.get(`/api/games/${game.id}/download-check`); window.location.assign(`/api/games/${game.id}/download`); })}>
                  Download {bytes(game.file.size)}
                </button>
              </div>
            </div>
          )}

          <div className="panel">
            <h2>Play</h2>
            {devices.data && devices.data.devices.length === 0 ? (
              <p>Set up RetroShelf on the computer you play on first. It downloads the game and opens it when you press Play. <Link to="/devices">Go to Devices</Link></p>
            ) : (
              <>
                <div className="row">
                  <select style={{ width: 'auto' }} aria-label="Play on" value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
                    {devices.data?.devices.map((d) => <option key={d.id} value={d.id}>Play on {d.name}{d.app?.online ? '' : ' (not connected)'}</option>)}
                  </select>
                  <button className="btn btn-led" disabled={busy || !deviceId || !!active || (free === 0 && !game.myLoan)}
                    onClick={() => run(withFull(async () => { const r = await api.post(`/api/games/${game.id}/play`, { deviceId: Number(deviceId) }); setGame(r.game); setSent(r.request.device); await requests.reload(); }))}>
                    Play
                  </button>
                </div>
                {!active && device && (
                  notReady ? <p className="note note-warn" style={{ marginTop: 12 }}>{notReady} <Link to={`/emulators/${device.platform === 'windows' ? 'windows' : 'mac'}`}>How to get it</Link></p>
                    : !device.app?.online ? <p className="muted" style={{ marginTop: 12 }}>RetroShelf isn't open on {device.name} right now. Press Play anyway and the game opens there the next time you start it, or start it first.</p>
                    : <p className="muted" style={{ marginTop: 12 }}>{device.name} is connected and ready. Press Play and the game opens there{game.file && !game.file.missing ? ' (it downloads first if it is not there yet)' : ''}.</p>
                )}
              </>
            )}
            {active && (
              <div className="note" style={{ marginTop: 12 }}>
                {active.status === 'pending' && <><b>Sending to {active.device}.</b> RetroShelf on {active.device} picks it up within a few seconds while it is open.</>}
                {active.status === 'downloading' && (
                  <><b>Downloading to {active.device}: {active.progress ?? 0}%</b>
                    <div className="progress" aria-hidden="true"><i style={{ width: `${active.progress ?? 0}%` }} /></div>
                    It opens by itself when the download finishes.</>
                )}
                {active.status === 'started' && <><b>Playing on {active.device}.</b> Close the emulator when you're done, and your play time is saved by itself.</>}
                <div style={{ marginTop: 8 }}>
                  <button className="btn btn-ghost btn-small" disabled={busy} onClick={stop}>{active.status === 'started' ? "I'm done" : 'Cancel'}</button>
                </div>
              </div>
            )}
            {lastFailed && <p className="note note-error" style={{ marginTop: 12 }}><b>It didn't open on {lastFailed.device}.</b> {lastFailed.message || 'Something went wrong on that computer.'}{/Install|core/.test(lastFailed.message || '') && <> <Link to="/emulators">How to get the emulators</Link></>}</p>}
            {sent && !active && !lastFailed && mine[0]?.status !== 'done' && <p className="note note-ok" style={{ marginTop: 12 }}>Sent to {sent}.</p>}
          </div>

          <dl className="facts">
            <dt>Your play time</dt><dd>{hours(game.mySeconds)}</dd>
            <dt>Everyone</dt><dd>{hours(game.totalSeconds)}</dd>
          </dl>
        </div>
      </div>
    </Page>
  );
}
