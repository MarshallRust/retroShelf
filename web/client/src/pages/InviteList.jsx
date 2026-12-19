import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { Empty, ErrorNote, Loading } from '../components/ui.jsx';
import { ago } from '../format.js';

export default function InviteList({ onChange, stay = false }) {
  const state = useLoad(() => api.get('/api/invites'), []);
  const { busy, error, run } = useAction();
  const nav = useNavigate();
  const answer = (inv, action) => run(async () => {
    await api.patch(`/api/invites/${inv.id}`, { action });
    await onChange?.();
    await state.reload();
    if (action === 'accept' && !stay) nav(`/libraries/${inv.libraryId}`);
  });
  return (
    <Loading state={state}>
      {({ invites }) => (
        <div className="stack">
          <ErrorNote error={error} />
          {invites.length === 0 && <Empty title="No invites">When someone invites you by username, it shows up here.</Empty>}
          {invites.map((inv) => (
            <div key={inv.id} className="panel">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <h3>{inv.name}</h3>
                  <p className="muted">{inv.invitedBy || inv.owner} invited you · {inv.gameCount} {inv.gameCount === 1 ? 'game' : 'games'} · {ago(inv.createdAt)}</p>
                  {inv.description && <p>{inv.description}</p>}
                </div>
                <div className="row">
                  <button className="btn btn-led" disabled={busy} onClick={() => answer(inv, 'accept')}>Accept</button>
                  <button className="btn btn-ghost" disabled={busy} onClick={() => answer(inv, 'decline')}>Decline</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Loading>
  );
}
