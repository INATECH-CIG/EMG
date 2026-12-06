// Tiny storage abstraction with the same shape for Firebase and local mode:
//   get(path) -> Promise<value|null>
//   set(path, value), update(path, {relPath: value, ...})
//   subscribe(path, cb) -> unsubscribe()
import { firebaseConfig } from './config.js';

export const mode = firebaseConfig ? 'firebase' : 'local';

// Data protection: a game is locked 4 hours after it was created (database.rules.json uses the same
// 14400000 ms) and the host's browser deletes the games it made once they are that old (sweepOwnGames).
export const GAME_MAX_AGE_H = 4;
export const GAME_MAX_AGE_MS = GAME_MAX_AGE_H * 3600 * 1000;
const OWN_GAMES_KEY = 'mog_host_games';   // { CODE: createdAt } of the games this browser created

const ownGames = () => { try { return JSON.parse(localStorage.getItem(OWN_GAMES_KEY)) || {}; } catch { return {}; } };
const saveOwnGames = (g) => localStorage.setItem(OWN_GAMES_KEY, JSON.stringify(g));

export function rememberOwnGame(code, createdAt) {
  saveOwnGames({ ...ownGames(), [code]: createdAt });
}

/** Delete one game from the database and forget it in this browser. */
export async function deleteGame(store, code) {
  await store.set(`games/${code}`, null);
  const g = ownGames();
  delete g[code];
  saveOwnGames(g);
  if (localStorage.getItem('mog_host_last') === code) localStorage.removeItem('mog_host_last');
}

/** Delete the games this browser created that are older than GAME_MAX_AGE_H. The rules allow deleting expired games. */
export async function sweepOwnGames(store) {
  const old = Object.entries(ownGames()).filter(([, t]) => !(t > Date.now() - GAME_MAX_AGE_MS));
  for (const [code] of old) {
    try { await deleteGame(store, code); } catch (e) { console.warn(`Could not delete old game ${code}`, e); }
  }
}

let storePromise = null;
export function getStore() {
  if (!storePromise) storePromise = mode === 'firebase' ? firebaseStore() : Promise.resolve(localStore());
  return storePromise;
}

async function firebaseStore() {
  const base = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const { initializeApp } = await import(base + 'firebase-app.js');
  const { getDatabase, ref, get, set, update, onValue } = await import(base + 'firebase-database.js');
  const db = getDatabase(initializeApp(firebaseConfig));
  return {
    get: async (p) => (await get(ref(db, p))).val(),
    set: (p, v) => set(ref(db, p), v),
    update: (p, obj) => update(ref(db, p), obj),
    subscribe: (p, cb) => onValue(ref(db, p), (snap) => cb(snap.val()), (err) => showFatal(err)),
  };
}

function localStore() {
  const KEY = 'meritOrderGameDB';
  const listeners = new Set();
  const parts = (p) => p.split('/').filter(Boolean);
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  const getAt = (db, p) => {
    let o = db;
    for (const k of parts(p)) { if (o == null || typeof o !== 'object') return null; o = o[k]; }
    return o === undefined ? null : clone(o);
  };
  const setAt = (db, p, v) => {
    const ks = parts(p);
    let o = db;
    for (let i = 0; i < ks.length - 1; i++) {
      if (typeof o[ks[i]] !== 'object' || o[ks[i]] === null) o[ks[i]] = {};
      o = o[ks[i]];
    }
    if (v === null || v === undefined) delete o[ks[ks.length - 1]];
    else o[ks[ks.length - 1]] = clone(v);
  };
  const notify = () => { const db = load(); listeners.forEach((l) => l.cb(getAt(db, l.path))); };
  const write = (fn) => { const db = load(); fn(db); localStorage.setItem(KEY, JSON.stringify(db)); setTimeout(notify, 0); };
  window.addEventListener('storage', (e) => { if (e.key === KEY) notify(); });
  return {
    get: async (p) => getAt(load(), p),
    set: async (p, v) => write((db) => setAt(db, p, v)),
    update: async (p, obj) => write((db) => Object.entries(obj).forEach(([k, v]) => setAt(db, `${p}/${k}`, v))),
    subscribe: (p, cb) => {
      const l = { path: p, cb };
      listeners.add(l);
      setTimeout(() => cb(getAt(load(), p)), 0);
      return () => listeners.delete(l);
    },
  };
}

/** Show an error on the page instead of leaving it on "Loading…". */
export function showFatal(err) {
  const msg = String(err?.message || err);
  const app = document.getElementById('app');
  if (/permission.denied/i.test(msg)) {
    // Usually a game older than GAME_MAX_AGE_H: the rules lock it until it is deleted.
    if (app) app.innerHTML = `<div class="card"><h2>This game is closed</h2>
      <p>Games are locked ${GAME_MAX_AGE_H} hours after they start, and their data is deleted. Ask your instructor for a new game code.</p>
      <p><a href="index.html">Back</a></p>
      <p class="muted small">Instructor: if this happens with a new game, check that the rules from <code>database.rules.json</code> are published in the Realtime Database &rarr; Rules tab.</p></div>`;
    return;
  }
  const hint = 'Check <code>js/config.js</code> (it should contain only the <code>firebaseConfig</code> object) and the browser console (F12).';
  if (app) app.innerHTML = `<div class="card"><h2>Something went wrong</h2><p class="neg">${msg.replace(/</g, '&lt;')}</p><p>${hint}</p></div>`;
}
window.addEventListener('unhandledrejection', (e) => showFatal(e.reason));

export function randomId(len = 10) {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < len; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}
