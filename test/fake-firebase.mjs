// A stand-in for Firebase used only in tests: the Realtime Database REST API (GET, PUT, PATCH, DELETE,
// multi-path updates, server timestamps, ETags, shallow reads, server-sent-event streaming) enforced by the
// real database.rules.json, plus the Auth REST endpoints the app uses. Not part of the game.
import http from 'node:http';
import fs from 'node:fs';
import { URL } from 'node:url';

String.prototype.contains = String.prototype.contains || function (s) { return this.includes(s); };
String.prototype.beginsWith = String.prototype.beginsWith || function (s) { return this.startsWith(s); };
String.prototype.matches = String.prototype.matches || function (re) { return re.test(this); };

const clone = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
const segs = p => String(p || '').split('/').filter(Boolean);
function getAt(tree, path) { let n = tree; for (const s of segs(path)) { if (n == null || typeof n !== 'object') return null; n = n[s]; } return n === undefined ? null : n; }
function prune(v) {
  if (v === null || typeof v !== 'object') return v;
  const out = Array.isArray(v) ? {} : {};
  const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v);
  for (const [k, x] of entries) { const p = prune(x); if (p !== null && p !== undefined) out[k] = p; }
  return Object.keys(out).length ? out : null;
}
function setAt(tree, path, value) {
  const s = segs(path);
  if (!s.length) return prune(value) || {};
  const root = tree || {};
  let n = root;
  for (let i = 0; i < s.length - 1; i++) { if (n[s[i]] == null || typeof n[s[i]] !== 'object') n[s[i]] = {}; n = n[s[i]]; }
  const v = prune(value);
  if (v === null) {
    delete n[s[s.length - 1]];
    // Firebase keeps no empty objects: remove parents left empty.
    for (let i = s.length - 1; i > 0; i--) {
      const parent = getAt(root, s.slice(0, i).join('/'));
      if (parent && typeof parent === 'object' && !Object.keys(parent).length) { const gp = i > 1 ? getAt(root, s.slice(0, i - 1).join('/')) : root; delete gp[s[i - 1]]; } else break;
    }
  } else n[s[s.length - 1]] = v;
  return root;
}
// Read a stored tree the way Firebase returns it: objects with keys 0..n-1 become arrays.
function out(v) {
  if (v === null || typeof v !== 'object') return v;
  const ks = Object.keys(v);
  const o = {};
  for (const k of ks) o[k] = out(v[k]);
  if (ks.length && ks.every(k => /^\d+$/.test(k))) {
    const max = Math.max(...ks.map(Number));
    if (max < ks.length * 2) { const a = []; for (let i = 0; i <= max; i++) a.push(o[i] === undefined ? null : o[i]); return a; }
  }
  return o;
}
function resolveSv(v, now) {
  if (v && typeof v === 'object') {
    if (v['.sv'] === 'timestamp') return now;
    if (v['.sv'] && v['.sv'].increment !== undefined) return { __inc: v['.sv'].increment };
    const o = Array.isArray(v) ? [] : {};
    for (const k in v) o[k] = resolveSv(v[k], now);
    return o;
  }
  return v;
}

class Snap {
  constructor(tree, path) { this.tree = tree; this.path = segs(path); }
  val() { const v = getAt(this.tree, this.path.join('/')); return v === null ? null : out(clone(v)); }
  child(p) { return new Snap(this.tree, [...this.path, ...segs(String(p))].join('/')); }
  parent() { return new Snap(this.tree, this.path.slice(0, -1).join('/')); }
  exists() { return getAt(this.tree, this.path.join('/')) !== null; }
  hasChild(p) { return this.child(p).exists(); }
  hasChildren(list) { const v = getAt(this.tree, this.path.join('/')); if (!v || typeof v !== 'object') return false; return list ? list.every(k => v[k] !== undefined && v[k] !== null) : Object.keys(v).length > 0; }
  isNumber() { return typeof getAt(this.tree, this.path.join('/')) === 'number'; }
  isString() { return typeof getAt(this.tree, this.path.join('/')) === 'string'; }
  isBoolean() { return typeof getAt(this.tree, this.path.join('/')) === 'boolean'; }
  getPriority() { return null; }
}

export class Rules {
  constructor(rules) { this.rules = rules.rules || rules; this.cache = new Map(); }
  fn(expr) {
    if (expr === true || expr === false) return () => expr;
    if (!this.cache.has(expr)) this.cache.set(expr, new Function('root', 'data', 'newData', 'auth', 'now', '__v', `with (__v) { return (${expr}); }`));
    return this.cache.get(expr);
  }
  eval(expr, ctx) { try { return this.fn(expr)(ctx.root, ctx.data, ctx.newData, ctx.auth, ctx.now, ctx.vars) === true; } catch { return false; } }
  // Walk rule nodes along a path, yielding [ruleNode, path so far, vars].
  *walk(path) {
    let node = this.rules, vars = {};
    yield [node, '', { ...vars }];
    const s = segs(path);
    let p = '';
    for (const seg of s) {
      if (!node) return;
      let next = node[seg];
      if (next === undefined) { const w = Object.keys(node).find(k => k.startsWith('$')); if (w) { next = node[w]; vars = { ...vars, [w]: seg }; } }
      node = next; p = p ? `${p}/${seg}` : seg;
      if (node === undefined) return;
      yield [node, p, { ...vars }];
    }
  }
  canRead(tree, path, auth, now) {
    for (const [node, p, vars] of this.walk(path)) {
      if (node && node['.read'] !== undefined && this.eval(node['.read'], { root: new Snap(tree, ''), data: new Snap(tree, p), newData: new Snap(tree, p), auth, now, vars })) return true;
    }
    return false;
  }
  canWrite(oldTree, newTree, path, auth, now) {
    for (const [node, p, vars] of this.walk(path)) {
      if (node && node['.write'] !== undefined && this.eval(node['.write'], { root: new Snap(oldTree, ''), data: new Snap(oldTree, p), newData: new Snap(newTree, p), auth, now, vars })) return true;
    }
    return false;
  }
  validate(oldTree, newTree, path, auth, now) {
    // Ancestors (with their merged new values), the written node, and everything written under it.
    for (const [node, p, vars] of this.walk(path)) {
      if (node && node['.validate'] !== undefined && getAt(newTree, p) !== null && !this.eval(node['.validate'], { root: new Snap(oldTree, ''), data: new Snap(oldTree, p), newData: new Snap(newTree, p), auth, now, vars })) return `validate failed at /${p}`;
    }
    const below = (node, p, vars, v) => {
      if (!node || v === null || typeof v !== 'object') return null;
      for (const k of Object.keys(v)) {
        let n = node[k], vs = vars;
        if (n === undefined) { const w = Object.keys(node).find(x => x.startsWith('$')); if (w) { n = node[w]; vs = { ...vars, [w]: k }; } }
        if (!n) continue;
        const cp = p ? `${p}/${k}` : k;
        if (n['.validate'] !== undefined && v[k] !== null && !this.eval(n['.validate'], { root: new Snap(oldTree, ''), data: new Snap(oldTree, cp), newData: new Snap(newTree, cp), auth, now, vars: vs })) return `validate failed at /${cp}`;
        const r = below(n, cp, vs, v[k]); if (r) return r;
      }
      return null;
    };
    const at = this.nodeAt(path);
    return at ? below(at[0], path, at[1], getAt(newTree, path)) : null;
  }
  nodeAt(path) {
    let node = this.rules, vars = {};
    for (const seg of segs(path)) {
      if (!node) return null;
      let next = node[seg];
      if (next === undefined) { const w = Object.keys(node).find(k => k.startsWith('$')); if (w) { next = node[w]; vars = { ...vars, [w]: seg }; } }
      if (next === undefined) return null;
      node = next;
    }
    return [node, vars];
  }
}

function b64u(s) { return Buffer.from(s).toString('base64url'); }
function parseToken(t) { try { const [h] = String(t).split('.'); const o = JSON.parse(Buffer.from(h, 'base64url').toString()); return o.uid ? o : null; } catch { return null; } }

export function startFakeFirebase({ port = 0, rulesPath = new URL('../database.rules.json', import.meta.url), seedData = null, log = false } = {}) {
  const rules = new Rules(JSON.parse(fs.readFileSync(rulesPath, 'utf8')));
  let tree = prune(clone(seedData)) || {};
  let offset = 0;
  const nowMs = () => Date.now() + offset;
  const users = {}; // email -> { uid, password }
  const streams = new Set();
  let uidN = 0;
  const stats = { reads: 0, writes: 0, denied: 0, bytesOut: 0 };

  function token(uid, email) { return { idToken: `${b64u(JSON.stringify({ uid, email, exp: nowMs() + 3600000 }))}.fake`, refreshToken: `r-${uid}`, localId: uid, email, expiresIn: '3600' }; }
  function notify(changed) {
    for (const st of streams) {
      for (const p of changed) {
        const sp = st.path;
        if (p === sp || p.startsWith(sp ? `${sp}/` : '') || sp === '') {
          const rel = sp ? p.slice(sp.length) || '/' : `/${p}`;
          send(st, 'put', { path: rel.startsWith('/') ? rel : `/${rel}`, data: out(clone(getAt(tree, p))) });
        } else if (sp.startsWith(p ? `${p}/` : '') || p === '') {
          send(st, 'put', { path: '/', data: out(clone(getAt(tree, sp))) });
        }
      }
    }
  }
  function send(st, event, data) { const s = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; stats.bytesOut += s.length; st.res.write(s); }

  function applyUpdates(updates, auth, admin) {
    const now = nowMs();
    const oldTree = tree;
    let newTree = clone(tree) || {};
    const paths = [];
    for (const [p, v0] of Object.entries(updates)) {
      let v = resolveSv(v0, now);
      if (v && typeof v === 'object' && v.__inc !== undefined) v = (getAt(oldTree, p) || 0) + v.__inc;
      newTree = setAt(newTree, p, clone(v));
      paths.push(segs(p).join('/'));
    }
    if (!admin) {
      for (const p of paths) {
        if (!rules.canWrite(oldTree, newTree, p, auth, now)) { stats.denied++; return { ok: false, why: `permission denied at /${p}` }; }
        const bad = rules.validate(oldTree, newTree, p, auth, now);
        if (bad) { stats.denied++; return { ok: false, why: bad }; }
      }
    }
    tree = newTree;
    stats.writes++;
    notify(paths);
    return { ok: true };
  }

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,PATCH,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'ETag, Date');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    let body = '';
    for await (const c of req) body += c;
    const json = (code, obj, headers = {}) => { const s = JSON.stringify(obj); stats.bytesOut += s.length; res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(s); };
    if (log) console.log(req.method, u.pathname, u.search.slice(0, 60));
    // Test controls.
    if (u.pathname === '/__time') { if (u.searchParams.has('offset')) offset = +u.searchParams.get('offset'); if (u.searchParams.has('at')) offset = +u.searchParams.get('at') - Date.now(); return json(200, { now: nowMs(), offset }); }
    if (u.pathname === '/__stats') return json(200, { ...stats, streams: streams.size });
    if (u.pathname === '/__dump') return json(200, tree);
    // Auth.
    if (u.pathname.startsWith('/v1/accounts:') || u.pathname === '/v1/token') {
      const b = req.headers['content-type'] && req.headers['content-type'].includes('urlencoded') ? Object.fromEntries(new URLSearchParams(body)) : (body ? JSON.parse(body) : {});
      const err = m => json(400, { error: { code: 400, message: m } });
      const op = u.pathname.slice('/v1/'.length);
      if (op === 'accounts:signUp') {
        if (!b.email || !b.password) return err('MISSING_EMAIL');
        if (users[b.email]) return err('EMAIL_EXISTS');
        if (b.password.length < 6) return err('WEAK_PASSWORD : Password should be at least 6 characters');
        const uid = `user${++uidN}${Math.random().toString(36).slice(2, 8)}`;
        users[b.email] = { uid, password: b.password };
        return json(200, token(uid, b.email));
      }
      if (op === 'accounts:signInWithPassword') {
        const x = users[b.email];
        if (!x || x.password !== b.password) return err('INVALID_LOGIN_CREDENTIALS');
        return json(200, token(x.uid, b.email));
      }
      if (op === 'token') {
        const uid = String(b.refresh_token || '').replace(/^r-/, '');
        const email = Object.keys(users).find(e => users[e].uid === uid);
        if (!email) return err('INVALID_REFRESH_TOKEN');
        const t = token(uid, email);
        return json(200, { id_token: t.idToken, refresh_token: t.refreshToken, user_id: uid, expires_in: '3600' });
      }
      if (op === 'accounts:delete') { const t = parseToken(b.idToken); const e = t && Object.keys(users).find(k => users[k].uid === t.uid); if (e) delete users[e]; return json(200, {}); }
      if (op === 'accounts:sendOobCode') return json(200, { email: b.email });
      return err('UNKNOWN');
    }
    // Database.
    if (!u.pathname.startsWith('/db')) return json(404, { error: 'not found' });
    let path = decodeURIComponent(u.pathname.slice(3)).replace(/\.json$/, '');
    path = segs(path).join('/');
    const at = u.searchParams.get('access_token');
    const admin = !!(at && at.startsWith('admin'));
    const auth = admin ? null : parseToken(u.searchParams.get('auth'));
    const now = nowMs();
    res.setHeader('Date', new Date(now).toUTCString());
    if (req.method === 'GET') {
      stats.reads++;
      if (!admin && !rules.canRead(tree, path, auth, now)) { stats.denied++; return json(401, { error: 'Permission denied' }); }
      if ((req.headers.accept || '').includes('text/event-stream')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        const st = { path, res, auth };
        streams.add(st);
        send(st, 'put', { path: '/', data: out(clone(getAt(tree, path))) });
        const ka = setInterval(() => res.write('event: keep-alive\ndata: null\n\n'), 15000);
        req.on('close', () => { clearInterval(ka); streams.delete(st); });
        return;
      }
      let v = out(clone(getAt(tree, path)));
      if (u.searchParams.get('shallow') === 'true' && v && typeof v === 'object') v = Object.fromEntries(Object.keys(v).map(k => [k, true]));
      const lim = u.searchParams.get('limitToLast');
      if (lim && v && typeof v === 'object') { const ks = Object.keys(v).sort().slice(-+lim); v = Object.fromEntries(ks.map(k => [k, v[k]])); }
      const headers = req.headers['x-firebase-etag'] ? { ETag: etag(getAt(tree, path)) } : {};
      return json(200, v, headers);
    }
    let data = null;
    try { data = body ? JSON.parse(body) : null; } catch { return json(400, { error: 'Invalid data' }); }
    if (req.headers['if-match'] && req.headers['if-match'] !== etag(getAt(tree, path))) return json(412, out(clone(getAt(tree, path))), { ETag: etag(getAt(tree, path)) });
    let updates;
    const method = req.method === 'POST' && u.searchParams.get('x-http-method-override') ? u.searchParams.get('x-http-method-override').toUpperCase() : req.method;
    if (method === 'PUT') updates = { [path]: data };
    else if (method === 'PATCH') { updates = {}; for (const [k, v] of Object.entries(data || {})) updates[[path, k].filter(Boolean).join('/')] = v; }
    else if (method === 'DELETE') updates = { [path]: null };
    else if (method === 'POST') { const k = `-N${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`; updates = { [[path, k].filter(Boolean).join('/')]: data }; }
    const r = applyUpdates(updates, auth, admin);
    if (!r.ok) return json(401, { error: `Permission denied: ${r.why}` });
    if (u.searchParams.get('print') === 'silent') { res.writeHead(204); return res.end(); }
    return json(200, method === 'PATCH' ? data : method === 'DELETE' ? null : out(clone(getAt(tree, path))));
  });
  function etag(v) { let h = 0; const s = JSON.stringify(v ?? null); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return `"${(h >>> 0).toString(16)}"`; }

  return new Promise(resolve => server.listen(port, '127.0.0.1', () => {
    const p = server.address().port;
    resolve({
      port: p, url: `http://127.0.0.1:${p}`, dbUrl: `http://127.0.0.1:${p}/db`, authBase: `http://127.0.0.1:${p}/v1`,
      setNow: ms => { offset = ms - Date.now(); }, now: nowMs, dump: () => tree, load: t => { tree = prune(clone(t)) || {}; }, stats,
      close: () => { for (const st of streams) st.res.end(); return new Promise(r => server.close(r)); },
    });
  }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = +(process.argv[2] || 9199);
  startFakeFirebase({ port, log: process.argv.includes('--log') }).then(f => console.log(`Fake Firebase on ${f.url} (database ${f.dbUrl}, auth ${f.authBase})`));
}
