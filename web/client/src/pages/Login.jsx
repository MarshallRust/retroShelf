import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAction, useLoad } from '../hooks.js';
import { ErrorNote, Field } from '../components/ui.jsx';

export default function Login() {
  const { user, loading, refresh } = useAuth();
  const nav = useNavigate();
  const here = useLocation();
  const invite = here.state?.invite;
  const [mode, setMode] = useState(here.state?.mode === 'signup' ? 'signup' : 'signin');
  const [form, setForm] = useState({ username: '', email: here.state?.email || '', password: '' });
  const { busy, error, setError, run } = useAction();
  const health = useLoad(() => api.get('/api/health').catch(() => ({})), []);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!loading && user) return <Navigate to={here.state?.from || '/'} replace />;

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (mode === 'signup') await api.post('/api/auth/signup', { username: form.username, email: form.email, password: form.password });
      else await api.post('/api/auth/login', { username: form.username, password: form.password });
      await refresh();
      nav(here.state?.from || '/', { replace: true });
    });
  };

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="brand"><span className="led" aria-hidden="true" />RetroShelf</div>
        {invite
          ? <p className="note">{invite.invitedBy} invited you to <b>{invite.shelf}</b>. {mode === 'signup' ? 'Make an account and the invite will be waiting.' : 'Sign in to accept it.'}</p>
          : <p className="muted">Your retro game shelf, like Plex for retro games. Host it from your own computer, invite friends, and play on yours.</p>}
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'signin'} onClick={() => { setMode('signin'); setError(''); }}>Sign in</button>
          <button role="tab" aria-selected={mode === 'signup'} onClick={() => { setMode('signup'); setError(''); }}>Create account</button>
        </div>
        <form className="stack" onSubmit={submit}>
          <Field label={mode === 'signin' ? 'Username or email' : 'Username'} hint={mode === 'signup' ? '3 to 24 characters: letters, numbers, dots, dashes, underscores. Friends use this to invite you.' : undefined}>
            <input value={form.username} onChange={set('username')} autoComplete="username" autoCapitalize="none" spellCheck="false" required autoFocus />
          </Field>
          {mode === 'signup' && (
            <Field label="Email (optional)" hint={invite ? 'Use the email the invite was sent to, so it finds you.' : 'Only used so people can invite you by email and so you can sign in with it.'}>
              <input type="email" value={form.email} onChange={set('email')} autoComplete="email" />
            </Field>
          )}
          <Field label="Password" hint={mode === 'signup' ? 'At least 8 characters.' : undefined}>
            <input type="password" value={form.password} onChange={set('password')} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={mode === 'signup' ? 8 : undefined} />
          </Field>
          <ErrorNote error={error} />
          <button className="btn btn-led" disabled={busy}>{busy ? 'One moment…' : mode === 'signin' ? 'Sign in' : 'Create account'}</button>
        </form>
        <p className="auth-foot muted">
          Need an emulator? <Link to="/downloads">Download links</Link>
          {health.data?.demo && !invite && <><br />Want to look around first? Sign in as <b>demo_member</b> with password <b>retroshelf-demo</b>.</>}
        </p>
      </div>
    </div>
  );
}
