import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAction, useLoad } from '../hooks.js';
import { ErrorNote, Spinner } from '../components/ui.jsx';
import InviteList from './InviteList.jsx';
import { CreateLibrary } from './Home.jsx';

const guessOs = () => {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|Android/i.test(ua)) return 'phone';
  if (/Mac/i.test(ua)) return 'mac';
  if (/Win/i.test(ua)) return 'windows';
  return 'other';
};

const STEPS = ['Welcome', 'Shared with you', 'Playing', 'Your own shelf'];

/**
 * What a new account sees the first time it signs in, like Plex's first-run screens: what
 * RetroShelf is, the shelves shared with you (accept them right here), how playing works,
 * and an optional "host your own". Every step can be skipped. It opens by itself only until the
 * person leaves it once (users.welcome_done); after that only "Take the tour again" opens it (/welcome?tour=1).
 */
export default function Welcome() {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const state = useLoad(() => api.get('/api/welcome'), []);
  const { busy, error, run } = useAction();
  const os = guessOs();

  const finish = (to) => run(async () => {
    await api.post('/api/welcome/done');
    await refresh();
    nav(to, { replace: true });
  });
  const [params] = useSearchParams();
  // Judged once, when the page opens, so leaving it (which sets welcome_done) can't bounce you home first.
  const [alreadyDone] = useState(() => Boolean(user?.welcomeDone));
  const firstShared = state.data?.sharedShelves?.[0];
  const doneTo = firstShared ? `/libraries/${firstShared.id}` : '/';
  const last = step === STEPS.length - 1;

  // Seen it already and didn't ask for the tour: go home instead.
  if (alreadyDone && !params.get('tour')) return <Navigate to="/" replace />;

  return (
    <div className="auth welcome">
      <div className="auth-card welcome-card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="brand"><span className="led" aria-hidden="true" />RetroShelf</div>
          <button className="linklike" disabled={busy} onClick={() => finish(doneTo)}>Skip</button>
        </div>
        <ol className="dots" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? 'step' : undefined}>
              <button type="button" onClick={() => setStep(i)} aria-label={s} className={i <= step ? 'on' : ''} />
            </li>
          ))}
        </ol>

        {step === 0 && (
          <section className="stack">
            <h1>Welcome, {user.username}</h1>
            <p>RetroShelf works like Plex, but for retro games. It takes about a minute to see how.</p>
            <div className="explain">
              <div><b>Shelves</b><p className="muted">A shelf is someone's game collection. The owner hosts it from their own computer, and the games stay there.</p></div>
              <div><b>Sharing</b><p className="muted">Owners invite people by username or email. You see an invite, accept it, and the shelf shows up in your sidebar.</p></div>
              <div><b>Playing</b><p className="muted">Check out a copy, then download it or press Play to open it in an emulator on your computer.</p></div>
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="stack">
            <h1>Shared with you</h1>
            {state.loading ? <Spinner /> : (
              <>
                {state.data.pendingInvites > 0 && <p>Accept an invite to see that shelf's games. You can decline, and the owner can ask again later.</p>}
                {state.data.pendingInvites > 0 && <InviteList stay onChange={async () => { await refresh(); await state.reload(); }} />}
                {state.data.sharedShelves.length > 0 && (
                  <div className="stack">
                    <p className="muted">You can already open:</p>
                    {state.data.sharedShelves.map((s) => (
                      <div key={s.id} className="panel row" style={{ justifyContent: 'space-between' }}>
                        <div><b>{s.name}</b><br /><span className="muted">from {s.owner}</span></div>
                        <span className="pill pill-ok">Joined</span>
                      </div>
                    ))}
                  </div>
                )}
                {state.data.pendingInvites === 0 && state.data.sharedShelves.length === 0 && (
                  <div className="note">
                    Nobody has shared a shelf with you yet. Send your username, <b>{user.username}</b>, to the person who hosts one.
                    {user.email ? <> Invites to <b>{user.email}</b> also find you.</> : ' Or add your email on the Account page, so invites sent to your email find you.'}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {step === 2 && (
          <section className="stack">
            <h1>How playing works</h1>
            <ol className="steps">
              <li><b>Open a game</b> on a shelf. The owner sets how many copies they have.</li>
              <li><b>Check out a copy.</b> It's yours for 24 hours. If every copy is out, join the waitlist and you get the next one automatically.</li>
              <li><b>Get it to your computer.</b> <i>Download</i> saves the file through your browser. <i>Play</i> sends it to the RetroShelf app on your computer, which opens the right emulator.</li>
              <li><b>Have the emulator.</b> Wii and GameCube use Dolphin. NES, SNES and Game Boy use RetroArch.</li>
            </ol>
            {os === 'phone' ? (
              <p className="note">You're on a phone, so you can browse, check out and manage everything here. Playing happens on a Mac or Windows computer.</p>
            ) : (
              <div className="row">
                <Link className="btn btn-ghost btn-small" to="/downloads" target="_blank">Emulator downloads</Link>
                {(os === 'mac' || os === 'windows') && <Link className="btn btn-ghost btn-small" to={`/setup/${os}`} target="_blank">Set up the app on {os === 'mac' ? 'this Mac' : 'Windows'}</Link>}
              </div>
            )}
            <p className="muted">You don't need the app to look around. Download and checkout work in any browser.</p>
          </section>
        )}

        {step === 3 && (
          <section className="stack">
            <h1>Host your own shelf</h1>
            <p>Optional. Anyone can host. Make a shelf, add games you own, and invite people by username or email.</p>
            {state.data?.myShelf ? (
              <p className="note note-ok">You host <b>{state.data.myShelf.name}</b>. Add games from its Manage page.</p>
            ) : (
              <CreateLibrary onDone={async (lib) => {
                await api.post('/api/welcome/done');
                await refresh();
                nav(`/libraries/${lib.id}/manage`, { replace: true });
              }} />
            )}
          </section>
        )}

        <ErrorNote error={error} />
        <div className="row welcome-nav">
          {step > 0 ? <button className="btn btn-ghost" onClick={() => setStep(step - 1)}>Back</button> : <span />}
          {last
            ? <button className="btn btn-led" disabled={busy} onClick={() => finish(doneTo)}>{firstShared ? `Open ${firstShared.name}` : 'Go to my home page'}</button>
            : <button className="btn btn-led" onClick={() => { setStep(step + 1); if (step === 0) state.reload(); }}>Next</button>}
        </div>
      </div>
    </div>
  );
}
