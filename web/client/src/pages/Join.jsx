import { useParams, Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAction, useLoad } from '../hooks.js';
import { ErrorNote, Spinner } from '../components/ui.jsx';

/**
 * The page an invite link opens (/join/<token>), like Plex's "accept the invitation" link.
 * Signed out: who invited you to what, then create an account or sign in. Signed in: accept or decline.
 */
export default function Join() {
  const { token } = useParams();
  const { user, loading, refresh } = useAuth();
  const nav = useNavigate();
  const info = useLoad(() => api.get(`/api/join/${encodeURIComponent(token)}`), [token, user?.id]);
  const { busy, error, run } = useAction();
  const here = `/join/${token}`;

  const answer = (action) => run(async () => {
    const r = await api.post(`/api/join/${encodeURIComponent(token)}`, { action });
    await refresh();
    if (action === 'decline') return nav('/', { replace: true });
    nav(user.welcomeDone ? `/libraries/${r.libraryId}` : '/welcome', { replace: true });
  });

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="brand"><span className="led" aria-hidden="true" />RetroShelf</div>
        {(info.loading || loading) && <Spinner />}
        {info.error && (
          <>
            <ErrorNote error={info.error} />
            <Link className="btn" to={user ? '/' : '/login'}>{user ? 'Go to my home page' : 'Sign in'}</Link>
          </>
        )}
        {info.data && !loading && (() => {
          const inv = info.data.invite;
          return (
            <div className="stack">
              <h1 style={{ marginTop: 10 }}>{inv.invitedBy} shared a shelf with you</h1>
              <div className="panel">
                <h2 style={{ marginBottom: 4 }}>{inv.shelf}</h2>
                <p className="muted" style={{ marginBottom: 0 }}>Hosted by {inv.owner} · {inv.gameCount} {inv.gameCount === 1 ? 'game' : 'games'}</p>
                {inv.description && <p style={{ marginTop: 8, marginBottom: 0 }}>{inv.description}</p>}
              </div>
              {user ? (
                <>
                  <p className="muted">You're signed in as <b>{user.username}</b>. Accept to add this shelf to your account.</p>
                  <ErrorNote error={error} />
                  <button className="btn btn-led" disabled={busy} onClick={() => answer('accept')}>Accept and open the shelf</button>
                  <button className="btn btn-ghost" disabled={busy} onClick={() => answer('decline')}>Decline</button>
                </>
              ) : (
                <>
                  <p className="muted">RetroShelf is like Plex for retro games. Make a free account to accept. It takes a few seconds.</p>
                  <Link className="btn btn-led" to="/login" state={{ from: here, mode: 'signup', email: inv.email, invite: inv }}>Create an account</Link>
                  <Link className="btn btn-ghost" to="/login" state={{ from: here, mode: 'signin', invite: inv }}>I already have an account</Link>
                </>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
