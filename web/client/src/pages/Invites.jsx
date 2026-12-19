import { useAuth } from '../auth.jsx';
import { Page } from '../components/ui.jsx';
import InviteList from './InviteList.jsx';

export default function Invites() {
  const { refresh } = useAuth();
  return (
    <Page title="Invites" sub="Accept to see a shelf and its games. Decline and the owner can ask again later.">
      <InviteList onChange={refresh} />
    </Page>
  );
}
