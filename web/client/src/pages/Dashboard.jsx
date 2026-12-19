import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useLoad } from '../hooks.js';
import { ErrorNote, Empty, Loading, Page, Spinner } from '../components/ui.jsx';
import { ago, hours, inHours } from '../format.js';

export default function Dashboard() {
  const { id } = useParams();
  const lib = useLoad(() => api.get(`/api/libraries/${id}`), [id]);
  const stats = useLoad(() => api.get(`/api/libraries/${id}/stats`), [id]);
  if (lib.loading) return <div className="page"><Spinner /></div>;
  if (lib.error) return <div className="page"><ErrorNote error={lib.error} /></div>;
  const l = lib.data.library;
  return (
    <Page title="Dashboard" sub={l.name} back={{ to: `/libraries/${id}`, label: l.name }}
      actions={<button className="btn btn-ghost" onClick={stats.reload}>Refresh</button>}>
      <Loading state={stats}>
        {(s) => (
          <>
            <div className="lib-grid" style={{ marginBottom: 28 }}>
              <div className="panel"><h3>People</h3><p style={{ fontSize: '1.8rem', fontWeight: 700 }}>{s.members}</p><p className="muted">{s.pending_invites} {s.pending_invites === 1 ? 'invite' : 'invites'} pending · <Link to={`/libraries/${id}/members`}>Manage</Link></p></div>
              <div className="panel"><h3>Games</h3><p style={{ fontSize: '1.8rem', fontWeight: 700 }}>{s.games}</p><p className="muted"><Link to={`/libraries/${id}/manage`}>Manage games</Link></p></div>
              <div className="panel"><h3>Playing now</h3><p style={{ fontSize: '1.8rem', fontWeight: 700 }}>{s.playingNow.length}</p><p className="muted">{s.loansOut.length} {s.loansOut.length === 1 ? 'copy' : 'copies'} checked out</p></div>
            </div>

            <h2>Who is playing what</h2>
            {s.playingNow.length === 0 ? <Empty title="Nobody right now" /> : (
              <div className="table-wrap"><table>
                <thead><tr><th>Person</th><th>Game</th><th>On</th><th>Started</th></tr></thead>
                <tbody>{s.playingNow.map((p) => <tr key={p.id}><td>{p.username}</td><td><Link to={`/games/${p.gameId}`}>{p.title}</Link></td><td>{p.device || '—'}</td><td>{ago(p.startedAt)}</td></tr>)}</tbody>
              </table></div>
            )}

            <section className="block">
              <h2>Pending invites</h2>
              {s.pendingInvites.length === 0 ? <Empty title="No pending invites" /> : (
                <div className="table-wrap"><table>
                  <thead><tr><th>Person</th><th>Invited</th></tr></thead>
                  <tbody>{s.pendingInvites.map((p) => <tr key={p.username}><td>{p.username}</td><td>{ago(p.invitedAt)}</td></tr>)}</tbody>
                </table></div>
              )}
            </section>

            <section className="block">
              <h2>Copies checked out</h2>
              {s.loansOut.length === 0 ? <Empty title="Every copy is on the shelf" /> : (
                <div className="table-wrap"><table>
                  <thead><tr><th>Person</th><th>Game</th><th>Since</th><th>Back</th></tr></thead>
                  <tbody>{s.loansOut.map((p) => <tr key={p.id}><td>{p.username}</td><td>{p.title}</td><td>{ago(p.startedAt)}</td><td>{inHours(p.dueAt)}</td></tr>)}</tbody>
                </table></div>
              )}
            </section>

            <section className="block">
              <h2>Most played</h2>
              <div className="table-wrap"><table>
                <thead><tr><th>Game</th><th className="num">Hours</th><th className="num">Sessions</th><th className="num">Players</th></tr></thead>
                <tbody>{s.mostPlayed.map((g) => <tr key={g.gameId}><td><Link to={`/games/${g.gameId}`}>{g.title}</Link></td><td className="num">{hours(g.seconds)}</td><td className="num">{g.sessions}</td><td className="num">{g.players}</td></tr>)}</tbody>
              </table></div>
            </section>

            {s.waitlists.length > 0 && (
              <section className="block">
                <h2>Waitlists</h2>
                <div className="table-wrap"><table>
                  <thead><tr><th>Game</th><th className="num">Waiting</th></tr></thead>
                  <tbody>{s.waitlists.map((g) => <tr key={g.gameId}><td><Link to={`/games/${g.gameId}`}>{g.title}</Link></td><td className="num">{g.waiting}</td></tr>)}</tbody>
                </table></div>
                <p className="muted" style={{ marginTop: 8 }}>A long waitlist means a second copy would help. Raise the copy count in Manage games if you own more.</p>
              </section>
            )}
          </>
        )}
      </Loading>
    </Page>
  );
}
