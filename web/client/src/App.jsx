import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import { Spinner } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Home from './pages/Home.jsx';
import Invites from './pages/Invites.jsx';
import Library from './pages/Library.jsx';
import Game from './pages/Game.jsx';
import Manage from './pages/Manage.jsx';
import Members from './pages/Members.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Devices from './pages/Devices.jsx';
import History from './pages/History.jsx';
import Account from './pages/Account.jsx';
import Downloads from './pages/Downloads.jsx';
import Setup, { OldSetupLink } from './pages/Setup.jsx';
import Emulators from './pages/Emulators.jsx';
import Welcome from './pages/Welcome.jsx';
import Join from './pages/Join.jsx';

function RequireAuth({ children, skipWelcome = false }) {
  const { user, loading } = useAuth();
  const here = useLocation();
  if (loading) return <div className="page"><Spinner /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: here.pathname + here.search }} />;
  // A new account sees the welcome until it leaves it (users.welcome_done). After that, never again by itself.
  if (!user.welcomeDone && !skipWelcome) return <Navigate to="/welcome" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/join/:token" element={<Join />} />
      <Route path="/welcome" element={<RequireAuth skipWelcome><Welcome /></RequireAuth>} />
      <Route element={<Layout />}>
        <Route path="/downloads" element={<Downloads />} />
        <Route path="/emulators" element={<Emulators />} />
        <Route path="/emulators/:os" element={<Emulators />} />
        <Route path="/setup" element={<Setup />} />
        <Route path="/setup/:os" element={<Setup />} />
        <Route path="/host-kit/:os" element={<OldSetupLink />} />
        <Route path="/" element={<RequireAuth><Home /></RequireAuth>} />
        <Route path="/invites" element={<RequireAuth><Invites /></RequireAuth>} />
        <Route path="/libraries/:id" element={<RequireAuth><Library /></RequireAuth>} />
        <Route path="/libraries/:id/manage" element={<RequireAuth><Manage /></RequireAuth>} />
        <Route path="/libraries/:id/members" element={<RequireAuth><Members /></RequireAuth>} />
        <Route path="/libraries/:id/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
        <Route path="/games/:id" element={<RequireAuth><Game /></RequireAuth>} />
        <Route path="/devices" element={<RequireAuth><Devices /></RequireAuth>} />
        <Route path="/history" element={<RequireAuth><History /></RequireAuth>} />
        <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
