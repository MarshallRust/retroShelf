import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useLoad } from '../hooks.js';
import { ConsoleTag, Cover, Empty, ErrorNote, Page, Spinner } from '../components/ui.jsx';

export default function Library() {
  const { id } = useParams();
  const lib = useLoad(() => api.get(`/api/libraries/${id}`), [id]);
  const consoles = useLoad(() => api.get('/api/consoles'), []);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [console_, setConsole] = useState('');
  const [sort, setSort] = useState('title');
  useEffect(() => { const t = setTimeout(() => setDebounced(search), 250); return () => clearTimeout(t); }, [search]);
  const games = useLoad(
    () => api.get(`/api/libraries/${id}/games?search=${encodeURIComponent(debounced)}&console=${encodeURIComponent(console_)}&sort=${sort}`),
    [id, debounced, console_, sort],
  );
  // The host can go on or offline, and add games, at any time, so check again every 20 seconds.
  useEffect(() => { const t = setInterval(() => { lib.reload(); games.reload(); }, 10000); return () => clearInterval(t); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, debounced, console_, sort]);

  if (lib.loading) return <div className="page"><Spinner /></div>;
  if (lib.error) return <div className="page"><ErrorNote error={lib.error} /><Link to="/">Back to home</Link></div>;
  const l = lib.data.library;
  const owner = l.role === 'owner';
  const filtering = debounced || console_;

  return (
    <Page
      title={l.name}
      sub={l.description || (owner ? 'You host this shelf.' : `Hosted by ${l.owner}.`)}
      actions={<>
        {l.host ? <span className={`pill ${l.host.online ? 'pill-ok' : 'pill-warn'}`}>{l.host.online ? 'Host online' : 'Host offline'}</span>
          : owner && <Link className="pill pill-warn" to={`/libraries/${l.id}/manage`}>Not hosted yet</Link>}
        <Link className="btn btn-ghost" to={`/libraries/${l.id}/members`}>People ({l.memberCount})</Link>
        {owner && <Link className="btn btn-ghost" to={`/libraries/${l.id}/dashboard`}>Dashboard</Link>}
        {owner && <Link className="btn" to={`/libraries/${l.id}/manage`}>Manage games</Link>}
      </>}
    >
      <div className="toolbar">
        <input type="search" placeholder="Search games" aria-label="Search games" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Console" value={console_} onChange={(e) => setConsole(e.target.value)}>
          <option value="">All consoles</option>
          {consoles.data?.consoles.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="title">Title</option>
          <option value="recent">Recently added</option>
          <option value="year">Year</option>
          <option value="console">Console</option>
          <option value="popular">Most played</option>
        </select>
      </div>
      {games.loading && !games.data && <Spinner />}
      <ErrorNote error={games.error} />
      {games.data && games.data.games.length === 0 && (
        filtering
          ? <Empty title="Nothing matches">Try a different search or console.</Empty>
          : <Empty title="No games yet">{owner ? <>Add the first one from <Link to={`/libraries/${l.id}/manage`}>Manage games</Link>.</> : 'The owner has not added any games.'}</Empty>
      )}
      <div className="grid">
        {games.data?.games.map((g) => (
          <Link key={g.id} to={`/games/${g.id}`} className="game-card">
            <Cover game={g} />
            <div className="meta">
              <strong>{g.title}</strong>
              <div className="row" style={{ gap: 6 }}><ConsoleTag slug={g.console} />{g.year && <span className="avail">{g.year}</span>}</div>
              <span className="avail">
                {g.myLoan ? <b>You have a copy</b> : g.myWaitPosition ? <b className="out">Waiting: #{g.myWaitPosition}</b>
                  : g.available > 0 ? <><b>{g.available}</b> of {g.copies} free</> : <b className="out">All {g.copies} out{g.waiting ? ` · ${g.waiting} waiting` : ''}</b>}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </Page>
  );
}
