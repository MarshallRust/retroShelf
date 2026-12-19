import { useEffect, useState } from 'react';
import { NavLink, Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

const LED = <span className="led" aria-hidden="true" />;

export default function Layout() {
  const { user, libraries, pendingInvites, signOut } = useAuth();
  const nav = useNavigate();
  const here = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { setMenuOpen(false); }, [here.pathname]);   // the phone menu closes when you go somewhere
  useTableLabels(here.pathname);

  if (!user) {
    return (
      <div className="shell shell-bare">
        <header className="topbar">
          <Link to="/" className="brand">{LED}RetroShelf</Link>
          <nav className="row"><NavLink to="/downloads">Downloads</NavLink><NavLink to="/login" className="btn btn-small">Sign in</NavLink></nav>
        </header>
        <main><Outlet /></main>
      </div>
    );
  }

  return (
    <div className={`shell${menuOpen ? ' menu-open' : ''}`}>
      {/* Phones: a slim bar with the menu behind a button, instead of the sidebar. */}
      <header className="mobile-bar">
        <Link to="/" className="brand">{LED}RetroShelf</Link>
        <div className="row">
          {pendingInvites > 0 && <Link to="/invites" className="badge-link" aria-label={`${pendingInvites} invites`}><b className="badge">{pendingInvites}</b></Link>}
          <button type="button" className="menu-btn" aria-expanded={menuOpen} aria-controls="side" onClick={() => setMenuOpen((o) => !o)}>
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>
      </header>
      <aside className="side" id="side">
        <Link to="/" className="brand">{LED}RetroShelf</Link>
        <nav className="side-nav" aria-label="Main">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/invites">Invites{pendingInvites > 0 && <b className="badge">{pendingInvites}</b>}</NavLink>
          <p className="side-label">Shelves</p>
          {libraries.length === 0 && <span className="side-none">None yet</span>}
          {libraries.map((l) => (
            <NavLink key={l.id} to={`/libraries/${l.id}`} className="side-lib">
              <span>{l.name}</span>
              {l.role === 'owner' && <small>yours</small>}
            </NavLink>
          ))}
          <p className="side-label">Your stuff</p>
          <NavLink to="/devices">Devices</NavLink>
          <NavLink to="/history">History</NavLink>
          <NavLink to="/downloads">Downloads</NavLink>
        </nav>
        <div className="side-foot">
          <NavLink to="/account" className="who"><span className="avatar">{user.username[0].toUpperCase()}</span><span>{user.username}</span></NavLink>
          <button className="linklike" onClick={async () => { await signOut(); nav('/login'); }}>Sign out</button>
        </div>
      </aside>
      <main className="main"><Outlet /></main>
    </div>
  );
}

/**
 * On phones, tables turn into one card per row (CSS below 640px). Each cell needs its column's
 * name to show beside it, so copy the header text onto every cell as data-label.
 */
function useTableLabels(path) {
  useEffect(() => {
    const label = () => {
      for (const table of document.querySelectorAll('main table')) {
        const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
        for (const row of table.querySelectorAll('tbody tr')) {
          [...row.children].forEach((td, i) => { if (heads[i] && td.getAttribute('data-label') !== heads[i]) td.setAttribute('data-label', heads[i]); });
        }
      }
    };
    label();
    // Watch the whole page: <main> itself is replaced when sign-in finishes loading.
    const watch = new MutationObserver(label);
    watch.observe(document.body, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [path]);
}
