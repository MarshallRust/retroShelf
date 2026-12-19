import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, pendingInvites: 0 });
  const [libraries, setLibraries] = useState([]);

  const refresh = useCallback(async () => {
    try {
      const me = await api.get('/api/auth/me');
      setState({ loading: false, user: me.user, pendingInvites: me.pendingInvites || 0 });
      if (me.user) setLibraries((await api.get('/api/libraries')).libraries);
      else setLibraries([]);
    } catch {
      setState({ loading: false, user: null, pendingInvites: 0 });
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const out = () => { setState({ loading: false, user: null, pendingInvites: 0 }); setLibraries([]); };
    window.addEventListener('rs:signed-out', out);
    return () => window.removeEventListener('rs:signed-out', out);
  }, []);

  const value = useMemo(() => ({
    ...state,
    libraries,
    refresh,
    signOut: async () => { await api.post('/api/auth/logout').catch(() => {}); setState({ loading: false, user: null, pendingInvites: 0 }); setLibraries([]); },
  }), [state, libraries, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
