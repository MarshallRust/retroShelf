import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAction, useLoad } from '../hooks.js';
import { Confirm, ErrorNote, Field, Loading, Page } from '../components/ui.jsx';
import { dateOnly } from '../format.js';

export default function Members() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, refresh } = useAuth();
  const lib = useLoad(() => api.get(`/api/libraries/${id}`), [id]);
  const members = useLoad(() => api.get(`/api/libraries/${id}/members`), [id]);
  const [who, setWho] = useState('');
  const [sent, setSent] = useState(null);
  const [copied, setCopied] = useState('');
  const full = (link) => (/^https?:/.test(link) ? link : `${window.location.origin}${link}`);
  const copy = async (link) => {
    try { await navigator.clipboard.writeText(full(link)); setCopied(link); } catch { window.prompt('Copy this link:', full(link)); }
  };
  const invite = useAction();
  const other = useAction();

  return (
    <Loading state={lib}>
      {({ library: l }) => {
        const owner = l.role === 'owner';
        return (
          <Page title="People" sub={l.name} back={{ to: `/libraries/${l.id}`, label: l.name }}>
            {owner && (
              <div className="panel">
                <h2>Invite someone</h2>
                <p className="muted">Type their RetroShelf username or email. They see the invite when they sign in, and they can accept or decline. They cannot see your games until they accept. No account yet? Use their email: you get a link to send them, and the invite waits until they sign up with that email.</p>
                <form className="row" onSubmit={(e) => { e.preventDefault(); invite.run(async () => { const r = await api.post(`/api/libraries/${id}/invites`, { username: who }); setSent(r); setCopied(''); setWho(''); await members.reload(); }); }}>
                  <input style={{ maxWidth: 300 }} aria-label="Username or email" placeholder="Username or email" value={who} onChange={(e) => { setWho(e.target.value); setSent(null); }} autoCapitalize="none" required />
                  <button className="btn btn-led" disabled={invite.busy}>Send invite</button>
                </form>
                {sent && !sent.pending && <p className="note note-ok" style={{ marginTop: 10 }}>Invite sent to {sent.invited}. They'll see it next time they sign in.</p>}
                {sent?.pending && (
                  <div className="note note-ok" style={{ marginTop: 10 }}>
                    <p>{sent.invited} doesn't have an account yet. Send them this link. It opens a page where they make an account and accept.</p>
                    <div className="row"><code className="token">{full(sent.link)}</code><button type="button" className="btn btn-small" onClick={() => copy(sent.link)}>{copied === sent.link ? 'Copied' : 'Copy link'}</button></div>
                  </div>
                )}
                <ErrorNote error={invite.error} />
              </div>
            )}
            <ErrorNote error={other.error} />
            <Loading state={members}>
              {({ members: list, emailInvites = [] }) => (
                <div className="table-wrap"><table>
                  <thead><tr><th>Person</th><th>Status</th><th>Since</th><th /></tr></thead>
                  <tbody>
                    {list.map((m) => (
                      <tr key={m.userId}>
                        <td><b>{m.username}</b>{m.userId === user.id && <span className="muted"> (you)</span>}</td>
                        <td>{m.role === 'owner' ? <span className="pill pill-ok">Owner</span> : m.status === 'invited' ? <span className="pill pill-warn">Invite pending</span> : <span className="pill">Member</span>}</td>
                        <td>{dateOnly(m.since)}</td>
                        <td style={{ textAlign: 'right' }}>
                          {owner && m.role !== 'owner' && (
                            <Confirm className="btn btn-danger btn-small" label={m.status === 'invited' ? `Cancel the invite for ${m.username}?` : `Remove ${m.username}? They lose access and any copy they hold.`}
                              onConfirm={() => other.run(async () => { await api.del(`/api/libraries/${id}/members/${m.userId}`); await members.reload(); })}>
                              {m.status === 'invited' ? 'Cancel invite' : 'Remove'}
                            </Confirm>
                          )}
                          {!owner && m.userId === user.id && (
                            <Confirm className="btn btn-danger btn-small" label={`Leave ${l.name}?`}
                              onConfirm={() => other.run(async () => { await api.del(`/api/libraries/${id}/members/${m.userId}`); await refresh(); nav('/'); })}>Leave</Confirm>
                          )}
                        </td>
                      </tr>
                    ))}
                    {emailInvites.map((e) => (
                      <tr key={`e${e.id}`}>
                        <td><b>{e.email}</b><br /><span className="muted">no account yet</span></td>
                        <td><span className="pill pill-warn">Invite link sent</span></td>
                        <td>{dateOnly(e.createdAt)}</td>
                        <td style={{ textAlign: 'right' }}>
                          <div className="row" style={{ justifyContent: 'flex-end' }}>
                            <button type="button" className="btn btn-ghost btn-small" onClick={() => copy(e.link)}>{copied === e.link ? 'Copied' : 'Copy link'}</button>
                            <Confirm className="btn btn-danger btn-small" label={`Cancel the invite for ${e.email}? The link stops working.`}
                              onConfirm={() => other.run(async () => { await api.del(`/api/libraries/${id}/email-invites/${e.id}`); await members.reload(); })}>Cancel invite</Confirm>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
            </Loading>
            <p className="muted" style={{ marginTop: 14 }}><Link to="/invites">Your own invites</Link></p>
          </Page>
        );
      }}
    </Loading>
  );
}
