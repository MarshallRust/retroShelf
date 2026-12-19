import { Link } from 'react-router-dom';
import { consoleColor, CONSOLES } from '../format.js';

export function Spinner({ label = 'Loading' }) {
  return <p className="muted" role="status">{label}…</p>;
}

export function ErrorNote({ error, children }) {
  const msg = error?.message || error || children;
  if (!msg) return null;
  return <p className="note note-error" role="alert">{msg}</p>;
}

export function Loading({ state, children }) {
  if (state.loading) return <Spinner />;
  if (state.error) return <ErrorNote error={state.error} />;
  return children(state.data);
}

export function Page({ title, sub, actions, children, back }) {
  return (
    <div className="page">
      {back && <Link className="back" to={back.to}>‹ {back.label}</Link>}
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          {sub && <p className="muted">{sub}</p>}
        </div>
        {actions && <div className="row">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

export function ConsoleTag({ slug, name }) {
  return <span className="tag" style={{ '--c': consoleColor(slug) }}>{name || CONSOLES[slug]?.name || slug}</span>;
}

/** Cover art, or a cartridge-style label in the console's colour when there is none. */
export function Cover({ game, size = 'card' }) {
  if (game.cover) return <img className={`cover cover-${size}`} src={game.cover} alt="" loading="lazy" />;
  return (
    <div className={`cover cover-${size} cover-blank`} style={{ '--c': consoleColor(game.console) }} aria-hidden="true">
      <span className="cover-band">{CONSOLES[game.console]?.name || game.console}</span>
      <span className="cover-title">{game.title}</span>
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}

export function Confirm({ label, onConfirm, className = 'btn btn-danger', disabled, children }) {
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      onClick={() => { if (window.confirm(label)) onConfirm(); }}
    >{children}</button>
  );
}
