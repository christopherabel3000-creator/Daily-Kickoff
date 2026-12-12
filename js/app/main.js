// Daily Kickoff app: start-up, navigation, data loading and shared actions.
import { FIREBASE } from '../config.js';
import { FirebaseStore, PracticeStore, SV, StoreError } from './store.js';
import { esc, when } from './ui.js';
import * as sound from './sound.js';
import { welcome, join, setup, more, help } from './screens/account.js';
import home from './screens/home.js';
import match from './screens/match.js';
import { squad, player, team } from './screens/squad.js';
import tactics from './screens/tactics.js';
import transfers from './screens/transfers.js';
import clubScreen from './screens/club.js';
import league from './screens/league.js';
import news from './screens/news.js';

import { BUILD } from './version.js';
export { BUILD };
export const NAV = [['home', 'Home'], ['match', 'Match'], ['squad', 'Squad'], ['tactics', 'Tactics'], ['transfers', 'Transfers'], ['club', 'Club'], ['league', 'League'], ['news', 'News'], ['more', 'More']];
const SCREENS = { welcome, join, setup, home, match, squad, player, team, tactics, transfers, club: clubScreen, league, news, more, help };
const NEEDS_CLUB = new Set(['home', 'match', 'squad', 'player', 'team', 'tactics', 'transfers', 'club', 'league', 'news']);

const $main = document.getElementById('main');
const $nav = document.getElementById('nav');
const $status = document.getElementById('status');
const $log = document.getElementById('live-log');
const $notice = document.getElementById('notice');
const $mode = document.getElementById('mode');

function loadSettings() {
  const d = { read: 'all', sound: true, voice: false, reminders: false, rate: 1 };
  try { return { ...d, ...JSON.parse(localStorage.getItem('dk.settings') || '{}') }; } catch { return d; }
}

export const app = {
  store: null, uid: null, cid: null, mgr: null, clubs: {}, sched: null, meta: null, liveH: null,
  view: null, arg: null, tab: {}, history: [], settings: loadSettings(), cache: new Map(), SV,
  online: !!(FIREBASE.apiKey && FIREBASE.databaseURL),
  now() { return app.store ? app.store.now() : Date.now(); },
  locked() { return !!(app.sched && app.now() >= app.sched.lockAt); },
  saveSettings() { try { localStorage.setItem('dk.settings', JSON.stringify(app.settings)); } catch { /* not saved */ } sound.setSound(app.settings.sound); },
};

// Tests can point the app at a local stand-in for Firebase (only from this computer).
const qs = new URLSearchParams(location.search);
let cfg = { ...FIREBASE };
if (qs.get('db') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  cfg = { apiKey: 'test', databaseURL: qs.get('db'), authBase: qs.get('auth'), tokenBase: qs.get('auth'), projectId: 'test' };
  app.online = true;
}

// ---------- Messages ----------

export function announce(text) {
  $status.textContent = '';
  setTimeout(() => { $status.textContent = text; }, 60);
}
export function notice(html) { $notice.innerHTML = html || ''; $notice.hidden = !html; }
// Live commentary for screen readers (and the device voice, if chosen).
export function speak(text) {
  const p = document.createElement('p');
  p.textContent = text;
  $log.appendChild(p);
  while ($log.childNodes.length > 6) $log.removeChild($log.firstChild);
  if (app.settings.voice && window.speechSynthesis) {
    try { const u = new SpeechSynthesisUtterance(text); u.rate = app.settings.rate || 1; window.speechSynthesis.speak(u); } catch { /* no voice */ }
  }
}
app.announce = announce; app.speak = speak; app.notice = notice; app.sound = sound;

// ---------- Data ----------

app.load = async (path, maxAge = 30000) => {
  if (app.store.mode === 'practice') return app.store.get(path);
  const c = app.cache.get(path);
  if (c && Date.now() - c.at < maxAge) return c.v;
  const v = await app.store.get(path);
  app.cache.set(path, { v, at: Date.now() });
  return v;
};
app.invalidate = (...prefixes) => {
  for (const k of [...app.cache.keys()]) if (prefixes.some(p => !p || k === p || k.startsWith(`${p}/`) || p.startsWith(`${k}/`))) app.cache.delete(k);
};
app.write = async (updates, ok) => {
  try {
    await app.store.update(updates);
    app.invalidate(...Object.keys(updates));
    if (ok) announce(ok);
    return true;
  } catch (e) {
    announce(e instanceof StoreError ? e.message : `Something went wrong: ${e.message}`);
    return false;
  }
};
app.queue = (t, params, ok) => {
  const aid = `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return app.write({ [`actions/${app.cid}/${aid}`]: { t, ...params, at: SV } }, ok || (app.store.mode === 'online' ? 'Request sent. It is carried out within about 15 minutes; the result arrives in your inbox.' : 'Request sent.'));
};
app.loadCore = async (fresh = false) => {
  if (fresh) app.invalidate('meta', 'schedule', 'clubs', 'leagues', 'tables', 'cup', 'calendar', 'live/h');
  const [meta, sched, clubs, leagues, tables, cup, calendar, liveH] = await Promise.all(['meta', 'schedule', 'clubs', 'leagues', 'tables', 'cup', 'calendar', 'live/h'].map(p => app.load(p, 60000)));
  Object.assign(app, { meta: meta || {}, sched: sched || {}, clubs: clubs || {}, leagues: leagues || {}, tables: tables || {}, cup: cup || {}, calendar: calendar || { days: [] }, liveH: liveH || null });
};
app.myClub = () => app.clubs[app.cid] || {};

// ---------- Navigation ----------

function drawNav() {
  const show = app.cid && app.view !== 'welcome' && app.view !== 'join';
  $nav.hidden = !show;
  if (!show) { $nav.innerHTML = ''; return; }
  const cur = { player: 'squad', team: 'league', help: 'more' }[app.view] || app.view;
  $nav.innerHTML = `<ul>${NAV.map(([k, t]) => `<li><button type="button" data-go="${k}"${k === cur ? ' aria-current="page"' : ''}>${t}</button></li>`).join('')}</ul>`;
}
let current = null;
export async function go(view, arg = null, { focus = true, push = true } = {}) {
  if (!SCREENS[view]) view = app.cid ? 'home' : 'welcome';
  if (NEEDS_CLUB.has(view) && !app.cid) view = app.store ? 'join' : 'welcome';
  if (current && current.leave) { try { current.leave(app, view === app.view); } catch { /* ignore */ } }
  if (push && app.view && (app.view !== view || app.arg !== arg) && ['player', 'team'].includes(view)) app.history.push([app.view, app.arg]);
  app.view = view; app.arg = arg;
  current = SCREENS[view];
  if (!['player', 'team', 'setup'].includes(view) && location.hash.slice(1) !== view) history.replaceState(null, '', `#${view}`);
  drawNav();
  $main.setAttribute('aria-busy', 'true');
  let html;
  try { html = await current.render(app, arg); }
  catch (e) { console.error(e); html = `<h2 tabindex="-1">Something went wrong</h2><p>${esc(e.message)}</p><p><button type="button" data-go="home">Go to Home</button></p>`; }
  if (app.view !== view) return;
  $main.innerHTML = html;
  $main.removeAttribute('aria-busy');
  if (current.after) { try { current.after(app, arg); } catch (e) { console.error(e); } }
  if (focus) { const h = $main.querySelector('h2'); if (h) { h.setAttribute('tabindex', '-1'); h.focus(); } }
}
app.go = go;
app.back = () => { const b = app.history.pop(); if (b) go(b[0], b[1], { push: false }); else go('home'); };
// Draw the current page again, keeping focus where it was.
app.rerender = async () => {
  const a = document.activeElement;
  const sel = a && a.id ? `#${CSS.escape(a.id)}` : a && a.dataset && a.dataset.act ? `[data-act="${a.dataset.act}"]${a.dataset.id ? `[data-id="${CSS.escape(a.dataset.id)}"]` : ''}` : null;
  await go(app.view, app.arg, { focus: false, push: false });
  const el = sel && $main.querySelector(sel);
  if (el) el.focus(); else { const h = $main.querySelector('h2'); if (h) h.focus(); }
};

const GLOBAL = {
  player: (a, el) => go('player', el.dataset.club ? `${el.dataset.club}|${el.dataset.id}` : el.dataset.id),
  club: (a, el) => (el.dataset.id === app.cid ? go('squad') : go('team', el.dataset.id)),
  back: () => app.back(),
  tab: async (a, el) => { app.tab[app.view] = el.dataset.id; await app.rerender(); },
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act],[data-go]');
  if (!b || b.disabled) return;
  sound.unlock();
  if (b.dataset.go) { e.preventDefault(); return go(b.dataset.go, b.dataset.id || null); }
  const fn = (current && current.acts && current.acts[b.dataset.act]) || GLOBAL[b.dataset.act];
  if (!fn) return;
  e.preventDefault();
  try { await fn(app, b, e); } catch (err) { console.error(err); announce(err instanceof StoreError ? err.message : `Something went wrong: ${err.message}`); }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  sound.unlock();
  const fn = current && current.forms && current.forms[f.dataset.form];
  if (!fn) return;
  const btn = f.querySelector('[type=submit]');
  if (btn) btn.disabled = true;
  try { await fn(app, f, Object.fromEntries(new FormData(f))); } catch (err) { console.error(err); announce(err instanceof StoreError ? err.message : `Something went wrong: ${err.message}`); }
  if (btn && document.body.contains(btn)) btn.disabled = false;
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (el && current && current.changes && current.changes[el.dataset.change]) current.changes[el.dataset.change](app, el, e);
});
window.addEventListener('hashchange', () => {
  const v = location.hash.slice(1);
  if (v && v !== app.view && SCREENS[v] && !['player', 'team'].includes(v)) go(v);
});

// ---------- Starting up ----------

function deviceId() {
  let d = null;
  try { d = localStorage.getItem('dk.device'); } catch { d = null; }
  if (!d) { d = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`; try { localStorage.setItem('dk.device', d); } catch { /* fine */ } }
  return d;
}

export async function enterOnline() {
  app.store = new FirebaseStore(cfg);
  if (!app.store.uid) return go('welcome');
  app.uid = app.store.uid;
  try {
    let mgr = await app.store.get(`managers/${app.uid}`);
    const dev = deviceId();
    const up = { [`managers/${app.uid}/devs/${dev}`]: true };
    await app.store.update(up);
    await app.store.syncClock(`managers/${app.uid}/seen`);
    mgr = await app.store.get(`managers/${app.uid}`);
    app.mgr = mgr || {};
    app.cid = mgr && mgr.cid ? mgr.cid : null;
    await app.loadCore(true);
  } catch (e) {
    announce(e.message);
    if (!app.store.uid) return go('welcome');
  }
  setMode();
  startTimers();
  const h = location.hash.slice(1);
  return go(app.cid ? (SCREENS[h] && !['welcome', 'join'].includes(h) ? h : 'home') : 'join');
}

export async function enterPractice(create = false) {
  const st = new PracticeStore();
  const had = await st.open();
  if (!had && !create) return go('welcome');
  if (!had) await st.create();
  app.store = st;
  app.uid = 'local';
  st.onEvent = practiceEvent;
  const mgr = await st.get('managers/local');
  app.mgr = mgr || {};
  app.cid = mgr && mgr.cid ? mgr.cid : null;
  await app.loadCore(true);
  setMode();
  startTimers();
  try { localStorage.setItem('dk.mode', 'practice'); } catch { /* fine */ }
  const h = location.hash.slice(1);
  return go(app.cid ? (SCREENS[h] && !['welcome', 'join'].includes(h) ? h : 'home') : 'join');
}
app.enterOnline = enterOnline; app.enterPractice = enterPractice;

export async function leave() {
  stopTimers();
  if (app.store) app.store.closeStreams();
  if (app.store && app.store.stop) app.store.stop();
  Object.assign(app, { store: null, uid: null, cid: null, mgr: null, clubs: {}, sched: null, liveH: null, history: [], tab: {} });
  app.cache.clear();
  try { localStorage.removeItem('dk.mode'); } catch { /* fine */ }
  setMode();
  return go('welcome');
}
app.leave = leave;

function setMode() {
  if (!app.store) { $mode.textContent = ''; $mode.hidden = true; return; }
  $mode.hidden = false;
  $mode.textContent = app.store.mode === 'practice' ? 'Practice world (offline, on this device)' : 'Online world';
}

async function practiceEvent(kind) {
  await app.loadCore(true);
  if (kind === 'kickoff' && app.view !== 'match') notice('<p>Kickoff! The matches are live. <button type="button" data-go="match">Listen on the Match page</button></p>');
  if (kind === 'finished') { notice(''); if (['home', 'match', 'league', 'news'].includes(app.view)) await app.rerender(); else announce('Full time everywhere. Results and tables are updated.'); }
  if (kind === 'locked' && ['home', 'tactics'].includes(app.view)) await app.rerender();
}

// Watch the clock: lineup lock, kickoff and the end of the day's matches.
let timers = [];
let lastStatus = null, reminded = new Set();
function startTimers() {
  stopTimers();
  lastStatus = app.liveH && app.liveH.key + app.liveH.status;
  timers.push(setInterval(poll, app.store.mode === 'practice' ? 5000 : 30000));
  timers.push(setInterval(remind, 20000));
  checkVersion();
}
function stopTimers() { timers.forEach(clearInterval); timers = []; }
async function poll() {
  if (!app.store || !app.cid) return;
  try {
    if (app.store.mode === 'online') { app.cache.delete('schedule'); app.cache.delete('live/h'); }
    const [sched, liveH] = await Promise.all([app.load('schedule', 0), app.load('live/h', 0)]);
    app.sched = sched || app.sched;
    const s = liveH && liveH.key + liveH.status;
    if (s !== lastStatus) {
      const was = app.liveH;
      app.liveH = liveH;
      lastStatus = s;
      if (liveH && liveH.status === 'live' && app.view !== 'match') notice('<p>Kickoff! Your match is live. <button type="button" data-go="match">Listen on the Match page</button></p>');
      if (liveH && (liveH.status === 'pre' || (liveH.status === 'live' && (!was || was.status !== 'live'))) && (app.view === 'home' || (app.view === 'match' && !app.arg && !document.getElementById('lv-log')))) await app.rerender();
      if (liveH && liveH.status === 'done' && was && was.status !== 'done') {
        notice('');
        app.invalidate('');
        await app.loadCore(true);
        if (['home', 'match'].includes(app.view)) await app.rerender(); else announce('Full time everywhere. Results and tables are updated.');
      }
    }
  } catch { /* try again next time */ }
}
function remind() {
  if (!app.settings.reminders || !app.sched) return;
  const now = app.now(), s = app.sched;
  const fire = (key, text) => {
    if (reminded.has(key)) return;
    reminded.add(key);
    announce(text);
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Daily Kickoff', { body: text }); } catch { /* not available */ }
  };
  if (now >= s.lockAt - 30 * 60000 && now < s.lockAt) fire(`lock${s.lockAt}`, `Lineups lock in ${Math.max(1, Math.round((s.lockAt - now) / 60000))} minutes, at ${when(s.lockAt)}.`);
  if (now >= s.kickoffAt && now < s.kickoffAt + 10 * 60000) fire(`ko${s.kickoffAt}`, 'Kickoff! Your match is live.');
}
async function checkVersion() {
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    const v = await r.json();
    if (v.build > BUILD) notice(`<p>A new version of Daily Kickoff is available. <button type="button" onclick="location.reload()">Reload</button></p>`);
  } catch { /* offline or not served */ }
}

async function boot() {
  sound.setSound(app.settings.sound);
  let mode = null;
  try { mode = localStorage.getItem('dk.mode'); } catch { mode = null; }
  if (mode === 'practice') return enterPractice(false);
  if (app.online && mode === 'online') return enterOnline();
  return go('welcome');
}
boot();
