// Small per-browser settings (like "hide Getting started"). Storage can be missing or blocked,
// so every read and write is allowed to fail quietly.
export function readPref(key) {
  try { return window.localStorage.getItem(`rs:${key}`); } catch { return null; }
}
export function writePref(key, value) {
  try { window.localStorage.setItem(`rs:${key}`, value); } catch { /* not saved; fine */ }
}
