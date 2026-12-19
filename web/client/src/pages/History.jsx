import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { ConsoleTag, Cover, Empty, ErrorNote, Loading, Page } from '../components/ui.jsx';
import { ago, hours } from '../format.js';

export default function History() {
  const state = useLoad(() => api.get('/api/history'), []);
  const { busy, error, run } = useAction();
  return (
    <Page title="History" sub="What you played, and for how long.">
      <ErrorNote error={error} />
      <Loading state={state}>
        {(h) => (
          <>
            {h.playingNow.length > 0 && (
              <section className="block" style={{ marginTop: 0 }}>
                <h2>Playing now</h2>
                <div className="stack">
                  {h.playingNow.map((p) => (
                    <div className="panel row" key={p.id} style={{ justifyContent: 'space-between' }}>
                      <span><Link to={`/games/${p.gameId}`}><b>{p.title}</b></Link> on {p.device || 'a computer'} · started {ago(p.startedAt)}</span>
                      {p.launchRequestId && <button className="btn btn-ghost btn-small" disabled={busy}
                        onClick={() => run(async () => { await api.post(`/api/launch-requests/${p.launchRequestId}/stop`); await state.reload(); })}>I'm done</button>}
                    </div>
                  ))}
                </div>
              </section>
            )}
            <section className="block">
              <h2>Continue playing</h2>
              {h.continuePlaying.length === 0 ? <Empty title="Nothing yet">Games you play show up here.</Empty> : (
                <div className="shelf">{h.continuePlaying.map((g) => (
                  <Link key={g.gameId} to={`/games/${g.gameId}`} className="game-card"><Cover game={g} /><div className="meta"><strong>{g.title}</strong><span className="avail">{ago(g.lastPlayed)}</span></div></Link>
                ))}</div>
              )}
            </section>
            <section className="block">
              <h2>Hours per game</h2>
              {h.totals.length === 0 ? <p className="muted">No play time recorded.</p> : (
                <div className="table-wrap"><table>
                  <thead><tr><th>Game</th><th>Console</th><th>Shelf</th><th className="num">Time</th><th className="num">Sessions</th><th>Last played</th></tr></thead>
                  <tbody>{h.totals.map((g) => (
                    <tr key={g.gameId}><td><Link to={`/games/${g.gameId}`}>{g.title}</Link></td><td><ConsoleTag slug={g.console} /></td><td>{g.library}</td>
                      <td className="num">{hours(g.seconds)}</td><td className="num">{g.sessions}</td><td>{ago(g.lastPlayed)}</td></tr>
                  ))}</tbody>
                </table></div>
              )}
            </section>
          </>
        )}
      </Loading>
    </Page>
  );
}
