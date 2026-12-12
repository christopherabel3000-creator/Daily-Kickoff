// Server helpers for the GitHub Actions jobs: configuration, the Firebase REST connection with the
// service account, loading the world, and writing back only what changed.
import crypto from 'node:crypto';
import { FIREBASE } from '../js/config.js';
import { newStats } from '../js/engine/players.js';
import { arr } from '../js/engine/world.js';

export const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

export function config() {
  const url = (process.env.FIREBASE_DB_URL || FIREBASE.databaseURL || '').replace(/\/$/, '');
  let sa = null;
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON. Paste the whole key file into the secret.'); }
  }
  const admin = process.env.FAKE_ADMIN_TOKEN || null; // tests only
  return { url, sa, admin, ready: !!(url && (sa || admin)) };
}

const b64u = s => Buffer.from(s).toString('base64url');

export async function connect(cfg) {
  let token = null, exp = 0;
  async function authQ() {
    if (cfg.admin) return `access_token=${encodeURIComponent(cfg.admin)}`;
    if (!token || Date.now() > exp - 5 * 60000) {
      const now = Math.floor(Date.now() / 1000);
      const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const claim = b64u(JSON.stringify({ iss: cfg.sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
      const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(cfg.sa.private_key).toString('base64url');
      const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }) });
      const j = await r.json();
      if (!j.access_token) throw new Error(`Could not sign in to Google with the service account: ${JSON.stringify(j).slice(0, 200)}`);
      token = j.access_token; exp = Date.now() + (j.expires_in || 3600) * 1000;
    }
    return `access_token=${encodeURIComponent(token)}`;
  }
  async function req(method, path, body, { q = [], headers = {} } = {}) {
    const url = `${cfg.url}/${path}.json?${[await authQ(), ...q].join('&')}`;
    let lastErr;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
        if (r.status === 412) return { conflict: true, etag: r.headers.get('etag') };
        const text = await r.text();
        if (!r.ok) {
          const e = new Error(`${method} /${path}: ${r.status} ${text.slice(0, 300)}`);
          if (r.status < 500) throw Object.assign(e, { fatal: true });
          throw e;
        }
        return { value: text ? JSON.parse(text) : null, etag: r.headers.get('etag') };
      } catch (e) {
        lastErr = e;
        if (e.fatal) throw e;
        await sleep(1500 * (attempt + 1));
      }
    }
    throw lastErr;
  }
  async function patch(updates) {
    const entries = Object.entries(updates);
    let chunk = {}, size = 0, n = 0;
    const flush = async () => { if (n) await req('PATCH', '', chunk, { q: ['print=silent'] }); chunk = {}; size = 0; n = 0; };
    for (const [k, v] of entries) {
      const s = JSON.stringify(v ?? null).length + k.length;
      if (n && (size + s > 1500000 || n >= 2500)) await flush();
      chunk[k] = v === undefined ? null : v; size += s; n++;
    }
    await flush();
  }
  return {
    get: async (path, { shallow = false } = {}) => (await req('GET', path, undefined, { q: shallow ? ['shallow=true'] : [] })).value,
    getEtag: path => req('GET', path, undefined, { headers: { 'X-Firebase-ETag': 'true' } }),
    put: (path, v, { ifMatch } = {}) => req('PUT', path, v, { q: ['print=silent'], headers: ifMatch ? { 'if-match': ifMatch } : {} }),
    patch,
    del: path => req('DELETE', path, undefined, { q: ['print=silent'] }),
  };
}

export const STATE_KEYS = ['meta', 'calendar', 'schedule', 'leagues', 'tables', 'fixtures', 'cup', 'clubs', 'squads', 'youth', 'private', 'plans', 'market', 'offers', 'friendlies', 'managers', 'hall', 'awards', 'hidden', 'news'];

export async function loadState(db, keys = STATE_KEYS) {
  const parts = await Promise.all(keys.map(k => db.get(k)));
  const s = {};
  keys.forEach((k, i) => { s[k] = parts[i]; });
  return normalize(s);
}

// Firebase drops empty objects and arrays, so put back the containers the engine expects.
export function normalize(s) {
  for (const k of ['leagues', 'tables', 'clubs', 'squads', 'youth', 'private', 'plans', 'offers', 'friendlies', 'news', 'managers', 'hall', 'awards', 'fixtures', 'actions']) s[k] = s[k] || {};
  s.market = s.market || {};
  for (const k of ['list', 'byp', 'free', 'hist']) s.market[k] = s.market[k] || {};
  s.hidden = s.hidden || {}; s.hidden.p = s.hidden.p || {};
  s.meta = s.meta || {};
  s.cup = s.cup || { round: 0, rounds: 1 };
  s.cup.alive = arr(s.cup.alive); s.cup.byes = arr(s.cup.byes);
  if (s.calendar) s.calendar.days = arr(s.calendar.days);
  for (const lid in s.leagues) s.leagues[lid].clubs = arr(s.leagues[lid].clubs);
  for (const cid in s.clubs) {
    const c = s.clubs[cid];
    c.fac = c.fac || { tr: 1, yo: 1, me: 1 };
    s.squads[cid] = s.squads[cid] || {};
    s.youth[cid] = s.youth[cid] || {};
    const pv = s.private[cid] = s.private[cid] || {};
    pv.staff = pv.staff || { coach: 1, gk: 1, fit: 1, phys: 1, scout: 1, youth: 1 };
    pv.fam = pv.fam || {}; pv.fam.f = pv.fam.f || {}; pv.fam.s = pv.fam.s || {};
    pv.train = pv.train || { g: {}, tac: 20 }; pv.train.g = pv.train.g || {};
    for (const k of ['proj', 'ledger', 'inbox', 'set', 'scout', 'est']) pv[k] = pv[k] || {};
    pv.bal = pv.bal || 0;
    for (const p of Object.values(s.squads[cid])) fixPlayer(p);
    for (const p of Object.values(s.youth[cid])) fixPlayer(p);
  }
  for (const p of Object.values(s.market.free)) fixPlayer(p);
  for (const l of Object.values(s.market.list)) { l.bid = l.bid || 0; l.n = l.n || 0; }
  for (const o of Object.values(s.offers)) o.give = arr(o.give);
  for (const m of Object.values(s.managers)) m.devs = m.devs || {};
  return s;
}
function fixPlayer(p) {
  p.st = { ...newStats(), ...(p.st || {}) };
  p.form = arr(p.form);
  p.car = p.car || { apps: 0, g: 0 };
  p.sus = p.sus || 0; p.yc = p.yc || 0;
}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
function same(a, b) { return JSON.stringify(a ?? null) === JSON.stringify(b ?? null); }
function empty(v) { return v === null || v === undefined || (typeof v === 'object' && Object.keys(v).length === 0); }

// The database paths that changed between two versions of the world (depth-limited, never overlapping).
export function diff(a, b, path = '', out = {}, depth = 0, maxDepth = 3) {
  if (same(a, b) || (empty(a) && empty(b))) return out;
  if (isObj(a) && isObj(b) && depth < maxDepth) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], path ? `${path}/${k}` : k, out, depth + 1, maxDepth);
    return out;
  }
  out[path] = b === undefined || empty(b) ? null : b;
  return out;
}
export const clone = v => JSON.parse(JSON.stringify(v ?? null));

export async function saveState(db, before, after) {
  const d = {};
  for (const k of STATE_KEYS) diff(before[k], after[k], k, d, 1);
  await db.patch(d);
  return Object.keys(d).length;
}
