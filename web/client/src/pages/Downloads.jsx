import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useLoad } from '../hooks.js';
import { Loading, Page } from '../components/ui.jsx';
import { detectPlatform } from '../format.js';
import GetApp from '../components/GetApp.jsx';

const OS = { windows: 'Windows', mac: 'macOS', linux: 'Linux', other: 'your computer' };

export default function Downloads() {
  const state = useLoad(() => api.get('/api/downloads'), []);
  const os = detectPlatform();
  return (
    <Page title="Downloads" sub={`Everything you need to play on ${OS[os]}. Each button opens that project's own download page.`}>
      <Loading state={state}>
        {({ downloads, notes }) => {
          const dolphin = downloads.find((d) => d.id === 'dolphin');
          return (
            <>
              <div className="note">
                <b>Short version:</b> on each computer you play on, download the RetroShelf app below. When you press Play, it downloads the game and opens it. It needs the emulator for the console:
                {dolphin && <> <a href={dolphin.links[0].url} target="_blank" rel="noreferrer">Dolphin</a> for Wii and GameCube,</>} RetroArch for the rest. <Link to="/emulators">Get the emulators</Link> walks through both.
              </div>
              <div className="dl-grid">
                {downloads.map((d) => (
                  <div key={d.id} className={`dl-card ${d.id === 'retroshelf' ? 'featured' : ''}`}>
                    <h3>{d.name}</h3>
                    <span className="muted">{d.for}</span>
                    <p>{d.blurb}</p>
                    {d.id === 'retroshelf' ? (
                      <>
                        <GetApp />
                        <small className="muted">After it downloads: <Link to="/setup/mac">Mac steps</Link> · <Link to="/setup/windows">Windows steps</Link></small>
                      </>
                    ) : d.links.map((l, i) => (l.url.startsWith('/') && !l.url.startsWith('/api/')
                      ? <Link key={l.url} className={`btn ${i === 0 && d.id === 'retroshelf' ? 'btn-led' : 'btn-ghost'}`} to={l.url}>{l.label}</Link>
                      : <a key={l.url} className={`btn ${d.id === 'retroshelf' ? 'btn-led' : 'btn-ghost'}`} href={l.url} target="_blank" rel="noreferrer">{l.label}</a>))}
                  </div>
                ))}
              </div>
              <section className="block">
                {notes.map((n) => <p key={n} className="muted">{n}</p>)}
              </section>
            </>
          );
        }}
      </Loading>
    </Page>
  );
}
