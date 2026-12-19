import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAction, useLoad } from '../hooks.js';
import { ErrorNote, Field, Loading, Page } from '../components/ui.jsx';
import { ago, dateOnly, describeBrowser } from '../format.js';

export default function Account() {
  const { user, refresh, signOut } = useAuth();
  const nav = useNavigate();
  const sessions = useLoad(() => api.get('/api/account/sessions'), []);
  const [profile, setProfile] = useState({ username: user.username, email: user.email || '', currentPassword: '' });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', again: '' });
  const [gone, setGone] = useState({ password: '', confirm: '' });
  const [saved, setSaved] = useState('');
  const prof = useAction(); const pass = useAction(); const sess = useAction(); const del = useAction();
  useEffect(() => setProfile((p) => ({ ...p, username: user.username, email: user.email || '' })), [user]);

  return (
    <Page title="Account" sub={`Member since ${dateOnly(user.createdAt)}`} actions={<Link className="btn btn-ghost" to="/welcome?tour=1">Take the tour again</Link>}>
      <div className="panel">
        <h2>Profile</h2>
        <form className="form" onSubmit={(e) => { e.preventDefault(); setSaved(''); prof.run(async () => {
          const body = {};
          if (profile.username !== user.username) body.username = profile.username;
          if (profile.email !== (user.email || '')) { body.email = profile.email; body.currentPassword = profile.currentPassword; }
          if (!Object.keys(body).length) { setSaved('Nothing to change.'); return; }
          await api.patch('/api/account', body); await refresh(); setProfile((p) => ({ ...p, currentPassword: '' })); setSaved('Saved.');
        }); }}>
          <Field label="Username" hint="Friends invite you with this."><input value={profile.username} onChange={(e) => setProfile({ ...profile, username: e.target.value })} autoCapitalize="none" required /></Field>
          <Field label="Email"><input type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} /></Field>
          {profile.email !== (user.email || '') && (
            <Field label="Current password" hint="Needed to change your email."><input type="password" autoComplete="current-password" value={profile.currentPassword} onChange={(e) => setProfile({ ...profile, currentPassword: e.target.value })} required /></Field>
          )}
          <ErrorNote error={prof.error} />
          {saved && <p className="note note-ok">{saved}</p>}
          <div><button className="btn" disabled={prof.busy}>Save profile</button></div>
        </form>
      </div>

      <div className="panel">
        <h2>Password</h2>
        <form className="form" onSubmit={(e) => { e.preventDefault(); pass.run(async () => {
          if (pw.newPassword !== pw.again) throw new Error('The new passwords do not match.');
          await api.post('/api/account/password', { currentPassword: pw.currentPassword, newPassword: pw.newPassword });
          setPw({ currentPassword: '', newPassword: '', again: '' }); setSaved('Password changed. Your other browsers were signed out.'); await sessions.reload();
        }); }}>
          <Field label="Current password"><input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} required /></Field>
          <Field label="New password" hint="At least 8 characters."><input type="password" autoComplete="new-password" minLength={8} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} required /></Field>
          <Field label="New password again"><input type="password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} required /></Field>
          <ErrorNote error={pass.error} />
          <div><button className="btn" disabled={pass.busy}>Change password</button></div>
        </form>
      </div>

      <div className="panel">
        <h2>Where you are signed in</h2>
        <p className="muted">Each browser you sign in with is listed. Sign out any you do not recognise.</p>
        <ErrorNote error={sess.error} />
        <Loading state={sessions}>
          {({ sessions: list }) => (
            <>
              <div className="table-wrap"><table>
                <thead><tr><th>Browser</th><th>Address</th><th>Last active</th><th /></tr></thead>
                <tbody>{list.map((s) => (
                  <tr key={s.id}>
                    <td>{describeBrowser(s.userAgent)} {s.current && <span className="pill pill-ok">This browser</span>}</td>
                    <td>{s.ip}</td><td>{ago(s.lastSeenAt)}</td>
                    <td style={{ textAlign: 'right' }}>{!s.current && <button className="btn btn-ghost btn-small" disabled={sess.busy} onClick={() => sess.run(async () => { await api.del(`/api/account/sessions/${s.id}`); await sessions.reload(); })}>Sign out</button>}</td>
                  </tr>
                ))}</tbody>
              </table></div>
              {list.length > 1 && <p style={{ marginTop: 12 }}><button className="btn btn-ghost" disabled={sess.busy} onClick={() => sess.run(async () => { await api.post('/api/account/sessions/sign-out-others'); await sessions.reload(); })}>Sign out everywhere else</button></p>}
            </>
          )}
        </Loading>
      </div>

      <div className="panel">
        <h2>Delete account</h2>
        <p className="muted">Deletes your account, the shelves you host (with their games), your devices and your history. You leave every shelf you joined. This cannot be undone.</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); if (!window.confirm('Delete your account for good?')) return; del.run(async () => { await api.del('/api/account', gone); await signOut(); nav('/login'); }); }}>
          <Field label={`Type your username (${user.username}) to confirm`}><input value={gone.confirm} onChange={(e) => setGone({ ...gone, confirm: e.target.value })} autoCapitalize="none" required /></Field>
          <Field label="Password"><input type="password" autoComplete="current-password" value={gone.password} onChange={(e) => setGone({ ...gone, password: e.target.value })} required /></Field>
          <ErrorNote error={del.error} />
          <div><button className="btn btn-danger" disabled={del.busy}>Delete my account</button></div>
        </form>
      </div>
    </Page>
  );
}
