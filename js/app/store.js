// The app's data layer. Two stores share one interface (get, update, listen, now):
//   FirebaseStore: the shared online world, over Firebase's REST API with live streaming.
//   PracticeStore: an offline world on this device, run by the same server code, with a clock you can move.
import { AUTH_BASE, TOKEN_BASE } from '../config.js';
import { createWorld } from '../engine/world.js';
import { normalize } from '../engine/normalize.js';
import { simulateDay, buildBroadcast, applyMatchday, dailyUpdate, applyAiBids, tick } from '../engine/server.js';

export const SV = { '.sv': 'timestamp' };
const segs = p => String(p || '').split('/').filter(Boolean);
export function getAt(tree, path) { let n = tree; for (const s of segs(path)) { if (n == null || typeof n !== 'object') return undefined; n = n[s]; } return n; }
export function setAt(tree, path, value) {
  const s = segs(path);
  let n = tree;
  for (let i = 0; i < s.length - 1; i++) { if (n[s[i]] == null || typeof n[s[i]] !== 'object') n[s[i]] = {}; n = n[s[i]]; }
  if (value === null || value === undefined) delete n[s[s.length - 1]]; else n[s[s.length - 1]] = value;
}
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function resolveSv(v, now) {
  if (v && typeof v === 'object') {
    if (v['.sv'] === 'timestamp') return now;
    const o = Array.isArray(v) ? [] : {};
    for (const k in v) o[k] = resolveSv(v[k], now);
    return o;
  }
  return v;
}
function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage unavailable */ } }

export class StoreError extends Error {}

// ---------- Online ----------

const AUTH_ERRORS = {
  EMAIL_EXISTS: 'There is already an account with that email. Try signing in instead.',
  INVALID_LOGIN_CREDENTIALS: 'That email and password don\'t match an account.',
  INVALID_PASSWORD: 'That email and password don\'t match an account.',
  EMAIL_NOT_FOUND: 'That email and password don\'t match an account.',
  INVALID_EMAIL: 'That doesn\'t look like an email address.',
  MISSING_PASSWORD: 'Please enter a password.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many attempts. Please wait a few minutes and try again.',
  USER_DISABLED: 'This account has been disabled.',
};

export class FirebaseStore {
  constructor(cfg) {
    this.mode = 'online';
    this.cfg = cfg;
    this.db = cfg.databaseURL.replace(/\/$/, '');
    this.authBase = cfg.authBase || AUTH_BASE;
    this.tokenBase = cfg.tokenBase || TOKEN_BASE;
    this.offset = 0;
    this.session = null;
    try { this.session = JSON.parse(lsGet('dk.session') || 'null'); } catch { this.session = null; }
    this.streams = new Set();
  }
  get uid() { return this.session && this.session.uid; }
  get email() { return this.session && this.session.email; }
  now() { return Date.now() + this.offset; }
  async authCall(op, body) {
    let r;
    try { r = await fetch(`${this.authBase}/${op}?key=${encodeURIComponent(this.cfg.apiKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
    catch { throw new StoreError('Could not reach the game server. Check your connection and try again.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = ((j.error && j.error.message) || '').split(' ')[0];
      throw new StoreError(AUTH_ERRORS[code] || (code.startsWith('WEAK_PASSWORD') ? 'Please use a password of at least 6 characters.' : `Sign-in failed (${code || r.status}).`));
    }
    return j;
  }
  saveSession(j) {
    this.session = { uid: j.localId, email: j.email, idToken: j.idToken, refreshToken: j.refreshToken, exp: Date.now() + (+j.expiresIn || 3600) * 1000 };
    lsSet('dk.session', JSON.stringify(this.session));
  }
  async signUp(email, password) { this.saveSession(await this.authCall('accounts:signUp', { email, password, returnSecureToken: true })); }
  async signIn(email, password) { this.saveSession(await this.authCall('accounts:signInWithPassword', { email, password, returnSecureToken: true })); }
  async resetPassword(email) { await this.authCall('accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email }); }
  signOut() { this.session = null; lsSet('dk.session', null); this.closeStreams(); }
  async deleteAccount() { const t = await this.token(); await this.authCall('accounts:delete', { idToken: t }); this.signOut(); }
  async token() {
    if (!this.session) throw new StoreError('Please sign in.');
    if (Date.now() > this.session.exp - 120000) {
      let r;
      try { r = await fetch(`${this.tokenBase}/token?key=${encodeURIComponent(this.cfg.apiKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(this.session.refreshToken)}` }); }
      catch { throw new StoreError('Could not reach the game server.'); }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { this.signOut(); throw new StoreError('Your session has ended. Please sign in again.'); }
      Object.assign(this.session, { idToken: j.id_token, refreshToken: j.refresh_token, exp: Date.now() + (+j.expires_in || 3600) * 1000 });
      lsSet('dk.session', JSON.stringify(this.session));
    }
    return this.session.idToken;
  }
  async url(path, q = '') { return `${this.db}/${segs(path).join('/')}.json?auth=${encodeURIComponent(await this.token())}${q}`; }
  async get(path, { limitToLast = 0 } = {}) {
    const q = limitToLast ? `&orderBy=${encodeURIComponent('"$key"')}&limitToLast=${limitToLast}` : '';
    let r;
    try { r = await fetch(await this.url(path, q)); } catch { throw new StoreError('Could not reach the game server. Check your connection.'); }
    if (r.status === 401) throw new StoreError('You don\'t have access to that.');
    if (!r.ok) throw new StoreError(`The server answered ${r.status}.`);
    return r.json();
  }
  // A multi-path update, sent as a simple request (no CORS preflight).
  async update(updates) {
    let r;
    try { r = await fetch(await this.url('', '&x-http-method-override=PATCH&print=silent'), { method: 'POST', body: JSON.stringify(updates) }); }
    catch { throw new StoreError('Could not reach the game server. Your change was not saved.'); }
    if (r.status === 401 || r.status === 403) throw new StoreError('The server refused that change.');
    if (!r.ok) throw new StoreError(`The server answered ${r.status}. Your change was not saved.`);
  }
  // Learn the server's clock from a timestamp it writes for us.
  async syncClock(path) {
    const t0 = Date.now();
    await this.update({ [path]: SV });
    const v = await this.get(path);
    const t1 = Date.now();
    if (typeof v === 'number') this.offset = v - Math.round((t0 + t1) / 2);
  }
  listen(path, cb) {
    let es = null, stopped = false, tree = undefined, retry = 1000;
    const open = async () => {
      if (stopped) return;
      try { es = new EventSource(await this.url(path)); } catch { setTimeout(open, retry); retry = Math.min(30000, retry * 2); return; }
      const apply = (ev, merge) => {
        let d; try { d = JSON.parse(ev.data); } catch { return; }
        if (!d) return;
        const p = segs(d.path);
        if (!p.length) { if (merge && tree && typeof tree === 'object') Object.assign(tree, d.data); else tree = d.data; }
        else {
          if (tree == null || typeof tree !== 'object') tree = {};
          if (merge) { const base = getAt(tree, d.path) || {}; setAt(tree, d.path, Object.assign(typeof base === 'object' ? base : {}, d.data)); }
          else setAt(tree, d.path, d.data);
        }
        retry = 1000;
        cb(tree, d.path);
      };
      es.addEventListener('put', e => apply(e, false));
      es.addEventListener('patch', e => apply(e, true));
      const restart = () => { if (es) es.close(); es = null; if (!stopped) setTimeout(open, retry); retry = Math.min(30000, retry * 2); };
      es.addEventListener('auth_revoked', restart);
      es.addEventListener('cancel', restart);
      es.onerror = () => { if (es && es.readyState === 2) restart(); };
    };
    open();
    const h = { stop: () => { stopped = true; if (es) es.close(); this.streams.delete(h); } };
    this.streams.add(h);
    return () => h.stop();
  }
  closeStreams() { for (const h of [...this.streams]) h.stop(); }
}

// ---------- Offline practice world ----------

const DB_NAME = 'daily-kickoff-practice';
function idb() {
  return new Promise((res, rej) => {
    try {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
}
async function idbGet(k) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('kv').objectStore('kv').get(k); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); }); }
async function idbSet(k, v) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite').objectStore('kv').put(v, k); t.onsuccess = () => res(); t.onerror = () => rej(t.error); }); }

export class PracticeStore {
  constructor() {
    this.mode = 'practice';
    this.uid = 'local';
    this.email = null;
    this.tree = null;
    this.offset = 0;
    this.speed = 1;
    this.listeners = new Set();
    this.day = null; this.bc = null; this.sent = 0;
    this.saveTimer = null; this.timer = null; this.lastTick = 0;
    this.onEvent = null; // the app hears about big moments (simulated, finished)
    this.persist = 'none';
  }
  now() { return Date.now() + this.offset; }
  async open() {
    let saved = null;
    try { saved = await idbGet('world'); this.persist = 'idb'; } catch { const s = lsGet('dk.practice'); if (s) { try { saved = JSON.parse(s); } catch { saved = null; } } this.persist = 'ls'; }
    if (!saved) return false;
    this.tree = normalize(saved.tree);
    this.offset = saved.offset || 0;
    this.speed = saved.speed || 1;
    this.start();
    return true;
  }
  async create() {
    this.offset = 0;
    this.tree = createWorld({ seed: (Date.now() % 1e9) | 0, now: this.now() });
    this.tree.live = { h: { status: 'none' } };
    this.tree.replays = {}; this.tree.results = {}; this.tree.actions = {};
    normalize(this.tree);
    await this.save();
    this.start();
  }
  async reset() { this.stop(); this.tree = null; this.day = null; this.bc = null; try { await idbSet('world', null); } catch { lsSet('dk.practice', null); } }
  async save() {
    const data = { tree: this.tree, offset: this.offset, speed: this.speed, at: Date.now() };
    try { await idbSet('world', data); this.persist = 'idb'; } catch { try { localStorage.setItem('dk.practice', JSON.stringify(data)); this.persist = 'ls'; } catch { this.persist = 'none'; } }
  }
  saveSoon() { clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => this.save(), 1500); }
  async get(path) { return clone(getAt(this.tree, path)); }
  async update(updates) {
    const now = this.now();
    for (const p of Object.keys(updates)) {
      if (p.startsWith('plans/') && now >= this.tree.schedule.lockAt) throw new StoreError('Lineups are locked until tonight\'s matches are over.');
    }
    for (const [p, v] of Object.entries(updates)) setAt(this.tree, p, clone(resolveSv(v, now)));
    this.notify(Object.keys(updates));
    this.saveSoon();
    if (Object.keys(updates).some(p => /^(actions|offers|friendlies|market)\//.test(p))) setTimeout(() => this.runTick(true), 400);
  }
  listen(path, cb) {
    const l = { path: segs(path).join('/'), cb };
    this.listeners.add(l);
    setTimeout(() => cb(clone(getAt(this.tree, l.path)), '/'), 0);
    return () => this.listeners.delete(l);
  }
  notify(paths) {
    for (const l of this.listeners) {
      if (paths.some(p => { const q = segs(p).join('/'); return q === l.path || q.startsWith(`${l.path}/`) || l.path.startsWith(`${q}/`) || !l.path; })) l.cb(clone(getAt(this.tree, l.path)), '/');
    }
  }
  closeStreams() {}
  start() { this.stop(); this.timer = setInterval(() => this.loop(), 1000); this.loop(); }
  stop() { clearInterval(this.timer); this.timer = null; }

  // The server's work, on this device.
  loop() {
    if (!this.tree || this.busyLoop) return;
    this.busyLoop = true;
    try {
      const now = this.now();
      const sch = this.tree.schedule;
      if (!this.bc && now >= sch.lockAt) {
        // Catch up any match days missed while the app was closed, without a broadcast.
        let guard = 0;
        while (!this.bc && this.now() >= this.tree.schedule.lockAt && guard++ < 12) {
          const s2 = this.tree.schedule;
          const late = this.now() > s2.kickoffAt + 4 * 3600000;
          this.lockDay();
          if (late) this.finishDay(true); else break;
        }
      }
      if (this.bc) this.release(now);
      if (now - this.lastTick > 60000) this.runTick(false);
    } catch (e) { console.error(e); }
    this.busyLoop = false;
  }
  lockDay() {
    const now = this.now();
    this.tree.schedule.busy = now;
    this.day = simulateDay(this.tree, now);
    const b = buildBroadcast(this.tree, this.day);
    const K = this.day.kickoffAt, sp = this.speed;
    b.timeline.forEach(it => { it.at = K + (it.at - K) / sp; });
    b.end = K + (b.end - K) / sp;
    this.bc = b; this.sent = 0;
    const { sc, ...head } = b.header;
    this.tree.live = { h: { ...head, speed: sp, endsAt: b.end }, sc };
    this.notify(['live', 'schedule']);
    if (this.onEvent) this.onEvent('locked');
  }
  release(now) {
    const b = this.bc, changed = new Set();
    if (this.tree.live.h.status === 'pre' && now >= b.header.kickoffAt) { this.tree.live.h.status = 'live'; changed.add('live/h'); if (this.onEvent) this.onEvent('kickoff'); }
    while (this.sent < b.timeline.length && b.timeline[this.sent].at <= now) {
      const it = b.timeline[this.sent++];
      setAt(this.tree, it.path, it.value);
      changed.add(it.path);
    }
    if (changed.size) this.notify([...changed]);
    if (this.sent >= b.timeline.length && now >= b.end + 3000) this.finishDay(false);
  }
  finishDay(quiet) {
    const b = this.bc;
    if (!b) return;
    while (this.sent < b.timeline.length) { const it = b.timeline[this.sent++]; setAt(this.tree, it.path, it.value); }
    this.tree.live.h.status = 'done';
    const now = Math.max(this.now(), b.end);
    const out = applyMatchday(this.tree, this.day, now);
    const season = this.day.season;
    this.tree.results[`s${season}`] = { ...(this.tree.results[`s${season}`] || {}), ...out.results };
    this.tree.replays[`s${season}`] = { ...(this.tree.replays[`s${season}`] || {}), ...out.replays };
    const mgr = this.tree.managers.local;
    if (mgr) mgr.seen = now;
    const du = dailyUpdate(this.tree, now, out.played);
    applyAiBids(this.tree, du.bids, now);
    if (du.ended) { delete this.tree.replays[`s${season - 1}`]; this.tree.replays.f = {}; }
    this.bc = null; this.day = null;
    this.notify(['']);
    this.save();
    if (this.onEvent && !quiet) this.onEvent('finished');
  }
  runTick(force) {
    const now = this.now();
    this.lastTick = now;
    if (this.bc) return;
    const acts = [];
    for (const [cid, a] of Object.entries(this.tree.actions || {})) for (const [aid, x] of Object.entries(a || {})) acts.push({ ...x, cid, aid });
    if (!force && !acts.length && !Object.keys(this.tree.market.list).length && !Object.keys(this.tree.offers).length && !Object.keys(this.tree.friendlies).length) return;
    const out = tick(this.tree, now, acts);
    for (const a of out.done) { if (this.tree.actions[a.cid]) delete this.tree.actions[a.cid][a.aid]; }
    this.tree.replays.f = { ...(this.tree.replays.f || {}), ...out.replays };
    this.notify(['']);
    this.saveSoon();
  }
  // ---------- Practice clock controls ----------
  setSpeed(n) { this.speed = n; this.saveSoon(); }
  jump(ms) { this.offset += Math.max(0, ms); this.saveSoon(); this.loop(); }
  jumpToLock() { if (this.bc) return; const s = this.tree.schedule; if (s.lockAt > this.now()) this.jump(s.lockAt - this.now() - 20 * 60000 > 0 ? s.lockAt - this.now() - 20 * 60000 : 0); }
  kickoffNow() {
    if (this.bc) return;
    const now = this.now(), s = this.tree.schedule;
    s.lockAt = now; s.kickoffAt = now + 8000;
    this.loop();
  }
  finishNow() { if (this.bc) { this.finishDay(false); } }
}
