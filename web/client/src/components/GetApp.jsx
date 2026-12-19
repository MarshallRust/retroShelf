import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useAction } from '../hooks.js';
import { downloadZip } from '../kit.js';
import { detectPlatform } from '../format.js';
import { ErrorNote, Field } from './ui.jsx';

const LABEL = { mac: 'Mac', windows: 'Windows' };

/**
 * The one place that downloads the RetroShelf app. Every copy belongs to a computer on your
 * account (it has that computer's key inside), so you have to be signed in, and you name the computer.
 * `only` limits it to one system (the setup page for that system). `hostShelf` makes the new
 * computer host that shelf (the Manage page).
 */
export default function GetApp({ only, hostShelf, onDone }) {
  const { user } = useAuth();
  const here = useLocation();
  const nav = useNavigate();
  const mine = detectPlatform();
  const [name, setName] = useState(mine === 'windows' ? 'My PC' : mine === 'mac' ? 'My Mac' : 'My computer');
  const { busy, error, run } = useAction();

  if (!user) {
    return (
      <p className="get-app">
        <Link className="btn btn-led" to="/login" state={{ from: here.pathname + here.search }}>Sign in to download RetroShelf</Link>
        <small className="muted">Each copy is tied to your account, so sign in (or create an account) first.</small>
      </p>
    );
  }

  const systems = only ? [only] : (mine === 'windows' ? ['windows', 'mac'] : ['mac', 'windows']);
  const get = (os) => run(async () => {
    await downloadZip('/api/devices/kit', hostShelf ? { name, os, hostShelf } : { name, os });
    if (onDone) onDone(os);
    else nav(`/setup/${os}?downloaded=1${hostShelf ? '&hosting=1' : ''}`);
  });
  return (
    <div className="get-app">
      {mine === 'other' && <p className="note">You're on a phone or tablet. RetroShelf runs on a Mac or Windows computer, so open this page on that computer, or download it here and move it over.</p>}
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div style={{ minWidth: 200 }}>
          <Field label="Name for this computer"><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></Field>
        </div>
        <div className="kit-buttons">
          {systems.map((os, i) => (
            <button key={os} type="button" className={`btn ${i === 0 && (only || mine === 'mac' || mine === 'windows') ? 'btn-led' : ''}`}
              disabled={busy || !name.trim()} onClick={() => get(os)}>
              {busy ? 'Getting it ready…' : `Download RetroShelf for ${LABEL[os]}`}
            </button>
          ))}
        </div>
      </div>
      <ErrorNote error={error} />
    </div>
  );
}
