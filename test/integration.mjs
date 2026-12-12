// End-to-end: the real database rules, the GitHub Actions jobs and two managers, all against the local
// stand-in for Firebase. Checks the lock, ownership, auctions, offers, friendlies, actions and a full match day.
import { spawn } from 'node:child_process';
import { startFakeFirebase } from './fake-firebase.mjs';
import { endsAt } from '../js/engine/market.js';

const fb = await startFakeFirebase();
let offset = 0;
const results = [];
const ok = (c, m) => { results.push([!!c, m]); if (!c) console.log('  FAIL', m); };
const SV = { '.sv': 'timestamp' };

// The stand-in Firebase runs in this process, so jobs must run asynchronously.
function job(name, env = {}) {
  return new Promise(resolve => {
    const ch = spawn('node', ['server/run.mjs', name], { env: { ...process.env, FIREBASE_DB_URL: fb.dbUrl, FAKE_ADMIN_TOKEN: 'admin', FAKE_NOW_OFFSET: String(offset), ...env } });
    let out = '';
    ch.stdout.on('data', d => { out += d; }); ch.stderr.on('data', d => { out += d; });
    const timer = setTimeout(() => ch.kill(), 600000);
    ch.on('close', code => { clearTimeout(timer); if (code !== 0 || process.env.VERBOSE) console.log(out); resolve({ status: code, out }); });
  });
}
function setTime(ms) { offset = ms - Date.now(); fb.setNow(ms); }
async function signUp(email) {
  const r = await fetch(`${fb.authBase}/accounts:signUp?key=x`, { method: 'POST', body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) });
  const j = await r.json();
  return { uid: j.localId, token: j.idToken };
}
async function rest(method, path, body, user) {
  const r = await fetch(`${fb.dbUrl}/${path}.json?${user ? `auth=${user.token}` : 'access_token=admin'}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
}
const get = (p, u) => rest('GET', p, undefined, u).then(r => r.body);
const patch = (u, updates) => rest('PATCH', '', updates, u);

console.log('Create world');
ok((await job('create')).status === 0, 'create job runs');
const sched = await get('schedule');
ok(sched && sched.lockAt > Date.now(), 'schedule has a future lock');
setTime(sched.lockAt - 3 * 3600000);

const A = await signUp('a@example.com'), B = await signUp('b@example.com');
ok((await rest('GET', 'clubs', undefined, { token: '' })).status === 401, 'clubs need sign-in');
const clubs = await get('clubs', A);
const open = Object.keys(clubs).filter(c => clubs[c].open && !clubs[c].mgr);
ok(open.length === 32, `32 open clubs in the lowest division (got ${open.length})`);
const claim = (u, cid, name) => patch(u, { [`clubs/${cid}/mgr`]: u.uid, [`clubs/${cid}/takenAt`]: SV, [`clubs/${cid}/mgrName`]: name, [`managers/${u.uid}/cid`]: cid, [`managers/${u.uid}/name`]: name, [`managers/${u.uid}/joined`]: SV, [`managers/${u.uid}/seen`]: SV, [`managers/${u.uid}/devs/dev-${u.uid}`]: true });
const cA = open[0], cB = open[1];
ok((await claim(A, cA, 'Chris')).status === 200, 'A claims an open club');
ok((await claim(A, open[2], 'Chris')).status === 401, 'A cannot claim a second club');
ok((await claim(B, cA, 'Sam')).status === 401, 'B cannot take A\'s club');
ok((await claim(B, cB, 'Sam')).status === 200, 'B claims another club');
const topClub = Object.keys(clubs).find(c => clubs[c].tier === 1);
const C = await signUp('c@example.com');
ok((await claim(C, topClub, 'Cheat')).status === 401, 'nobody can claim a top-division club');
ok((await patch(A, { [`clubs/${cA}/name`]: 'Acworth Albion', [`clubs/${cA}/colors`]: ['navy', 'gold'] })).status === 200, 'A renames the club in the first week');
ok((await patch(B, { [`clubs/${cA}/name`]: 'Hacked' })).status === 401, 'B cannot rename A\'s club');
ok((await patch(A, { [`clubs/${cA}/rep`]: 99 })).status === 401, 'managers cannot change reputation');
ok((await patch(A, { [`private/${cA}/bal`]: 99999999 })).status === 401, 'managers cannot change their balance');
ok((await rest('GET', `private/${cB}`, undefined, A)).status === 401, 'A cannot read B\'s private data');
ok((await rest('GET', `hidden`, undefined, A)).status === 401, 'hidden potential is unreadable');

const squadA = await get(`squads/${cA}`, A);
const ids = Object.keys(squadA);
const plan = { f: '4-3-3', style: 'press', ment: 3, press: 2, tempo: 1, xi: ids.slice(0, 11), bench: ids.slice(11, 18), orders: [{ w: { sc: 'trail', by: 1, min: 60 }, d: { off: ids[9], on: ids[12], f: '4-2-3-1' } }], at: SV };
ok((await rest('PUT', `plans/${cA}`, plan, A)).status === 200, 'A saves a lineup before the lock');
ok((await rest('PUT', `plans/${cA}`, plan, B)).status === 401, 'B cannot save A\'s lineup');
ok((await rest('GET', `plans/${cA}`, undefined, B)).status === 401, 'B cannot see A\'s lineup');
ok((await patch(A, { [`private/${cA}/train`]: { g: { GK: 'goalkeeping', CB: 'defending', FB: 'physical', CM: 'technical', WG: 'attacking', ST: 'attacking' }, tac: 30 }, [`private/${cA}/ticket`]: 11 })).status === 200, 'A sets training and ticket price');
ok((await patch(A, { [`actions/${cA}/a1`]: { t: 'build', what: 'tr', at: SV } })).status === 200, 'A queues a building request');
ok((await patch(A, { [`actions/${cB}/a2`]: { t: 'build', what: 'tr', at: SV } })).status === 401, 'A cannot queue requests for B');

// Auctions.
const pidA = ids[20], pA = squadA[pidA];
const listing = (lid, start) => ({ [`market/list/${lid}`]: { pid: pidA, seller: cA, sn: 'Acworth Albion', name: `${pA.f} ${pA.l}`, pos: pA.pos, age: pA.age, ovr: pA.ovr, val: pA.val, start, bid: 0, n: 0, at: SV }, [`market/byp/${pidA}`]: lid });
ok((await patch(A, listing('t1', Math.floor(pA.val * 0.3)))).status === 401, 'listing below half value is refused');
ok((await patch(B, listing('t1', pA.val))).status === 401, 'B cannot list A\'s player');
ok((await patch(A, listing('t1', pA.val))).status === 200, 'A lists a player for 48 hours');
const L0 = await get('market/list/t1', A);
const bid = (u, cid, amt, l) => patch(u, { 'market/list/t1/bid': amt, 'market/list/t1/bidder': cid, 'market/list/t1/bn': 'x', 'market/list/t1/n': (l.n || 0) + 1, 'market/list/t1/prev': l.bidder ? { c: l.bidder, b: l.bid } : null });
ok((await bid(A, cA, pA.val, L0)).status === 401, 'A cannot bid on his own player');
ok((await bid(B, cB, pA.val - 1000, L0)).status === 401, 'a bid under the starting price is refused');
ok((await bid(B, cB, pA.val, L0)).status === 200, 'B bids the starting price');
const L1 = await get('market/list/t1', B);
ok(endsAt(L1) === endsAt(L0) + 600000, 'each bid adds 10 minutes');
ok((await bid(B, cB, pA.val + 50000, L1)).status === 401, 'B cannot bid against himself');
const D = await signUp('d@example.com');
const cD = open[3];
await claim(D, cD, 'Dee');
ok((await bid(D, cD, L1.bid + 500, L1)).status === 401, 'a bid must rise by 5% and at least $1,000');
ok((await bid(D, cD, Math.ceil(L1.bid * 1.05 / 1000) * 1000 + 1000, L1)).status === 200, 'D outbids B');
ok((await patch(A, { 'market/list/t1': null, [`market/byp/${pidA}`]: null })).status === 401, 'a listing with bids cannot be withdrawn');

// Offers and friendlies.
const pidB = Object.keys(await get(`squads/${cB}`, B))[15];
ok((await patch(A, { 'offers/o1': { from: cA, to: cB, pid: pidB, amt: 1, give: [], st: 'open', at: SV, name: 'x' } })).status === 200, 'A makes an offer (value checks happen on the server)');
ok((await patch(A, { 'offers/o1/st': 'accepted' })).status === 401, 'A cannot accept his own offer');
ok((await patch(B, { 'offers/o1/st': 'accepted' })).status === 200, 'B accepts the offer');
ok((await patch(A, { 'friendlies/f1': { from: cA, to: cB, mode: 'instant', st: 'pending', at: SV } })).status === 200, 'A challenges B to a friendly');
ok((await patch(A, { 'friendlies/f1/st': 'accepted' })).status === 401, 'A cannot accept his own challenge');
ok((await patch(B, { 'friendlies/f1/st': 'accepted' })).status === 200, 'B accepts the friendly');
ok((await patch(A, { 'friendlies/f2': { from: cA, to: topClub, mode: 'instant', st: 'pending', at: SV } })).status === 401, 'friendlies are only against clubs with managers');

console.log('Tick');
ok((await job('tick')).status === 0, 'tick job runs');
const pvA = await get(`private/${cA}`, A);
ok(pvA.proj && pvA.proj.tr, 'the building request was carried out');
ok(!(await get(`actions/${cA}`, A)), 'processed requests are cleared');
const o1 = await get('offers/o1', A);
ok(o1 && o1.st === 'failed', `an offer worth far less than the player fails on the server (${o1 && o1.st}: ${o1 && o1.note})`);
const f1 = await get('friendlies/f1', A);
ok(f1 && f1.st === 'played' && Array.isArray(f1.res), 'the instant friendly was played');
ok(!!(await get(`replays/f/F_f1`, A)), 'its full commentary is saved');

console.log('Lock and match day');
setTime(sched.lockAt + 60000);
ok((await rest('PUT', `plans/${cA}`, plan, A)).status === 401, 'lineups cannot change after 5:30 PM');
setTime(sched.lockAt - 10000);
const md = await job('matchday', { MODE: 'fast', SPEED: '4000' });
ok(md.status === 0, 'match day job runs (fast)');
const live = await get('live', A);
ok(live && live.h.status === 'done', 'the broadcast finished');
const fid = Object.keys(live.h.fx).find(f => live.h.fx[f].h === cA || live.h.fx[f].a === cA);
ok(fid && live.ln[fid] && Object.keys(live.ln[fid]).length > 100, `A's match had commentary (${fid && live.ln[fid] ? Object.keys(live.ln[fid]).length : 0} lines)`);
const s2 = await get('schedule', A);
ok(s2.idx === 1 && !s2.busy, 'the schedule moved on and is no longer busy');
const res = await get(`results/s1/${fid}`, A);
ok(res && typeof res.hs === 'number', 'the result was saved');
ok(!!(await get(`replays/s1/${fid}`, A)), 'the replay was saved');
const tables = await get('tables', A);
ok(Object.values(tables).every(t => Object.values(t).every(r => r.p === 1)), 'every club has played one league match');
setTime(s2.lockAt - 3600000);
ok((await rest('PUT', `plans/${cA}`, plan, A)).status === 200, 'lineups open again for the next day');

console.log('Auction settles after 48 hours');
setTime(endsAt(await get('market/list/t1', A)) + 120000);
ok((await job('tick')).status === 0, 'tick job runs');
ok(!(await get('market/list/t1', A)), 'the auction closed');
const sqD = await get(`squads/${cD}`, D);
ok(sqD && sqD[pidA], 'the player moved to the highest bidder');
ok((await get(`managers/${A.uid}`, A)).cid === cA, 'A still manages his club');

console.log('Account deletion');
ok((await patch(D, { [`actions/${cD}/r1`]: { t: 'resign', at: SV }, [`managers/${D.uid}`]: null })).status === 200, 'D resigns and deletes his manager record');
await job('tick');
const cDnow = await get(`clubs/${cD}`, A);
ok(!cDnow.mgr && cDnow.open, 'D\'s club is open for a new manager');

const st = await (await fetch(`${fb.url}/__stats`)).json();
console.log(`stats: ${st.reads} reads, ${st.writes} writes, ${st.denied} denied, ${(st.bytesOut / 1024).toFixed(0)} KB out`);
await fb.close();
const failed = results.filter(r => !r[0]);
console.log(`${results.length - failed.length}/${results.length} integration checks passed`);
process.exit(failed.length ? 1 : 0);
