// Entry point for the GitHub Actions jobs:
//   node server/run.mjs matchday   (daily: waits for 5:30 PM Eastern, simulates, broadcasts live from 6:00 PM)
//   node server/run.mjs tick       (every 15 minutes: managers' requests, auctions, offers, friendlies)
//   node server/run.mjs create     (once: builds the world)
//   node server/run.mjs status
// MODE=now or MODE=fast with matchday plays the next match day straight away (fast runs 60 times quicker).
import { config, connect, loadState, saveState, normalize, clone, sleep, log, STATE_KEYS } from './lib.mjs';
import { createWorld } from '../js/engine/world.js';
import { simulateDay, buildBroadcast, applyMatchday, dailyUpdate, tick, liveKey } from '../js/engine/server.js';
import { endsAt, nextBid, SETTLE_GRACE } from '../js/engine/market.js';
import { nextSlot, HOUR, fmtClock, fmtDay } from '../js/engine/time.js';

const job = process.argv[2] || 'status';
const MODE = process.env.MODE || 'auto';
const SPEED = MODE === 'fast' ? +(process.env.SPEED || 60) : 1;
const OFFSET = +(process.env.FAKE_NOW_OFFSET || 0); // tests only
const nowMs = () => Date.now() + OFFSET;

async function main() {
  const cfg = config();
  if (!cfg.ready) { log('Daily Kickoff is not connected to Firebase yet (no database URL or no FIREBASE_SERVICE_ACCOUNT secret), so there is nothing to do. See SETUP.md.'); return; }
  const db = await connect(cfg);
  if (job === 'create') return create(db);
  if (job === 'status') return status(db);
  if (job === 'tick') return runTick(db);
  if (job === 'matchday') return matchday(db);
  throw new Error(`Unknown job ${job}`);
}

async function create(db) {
  const meta = await db.get('meta');
  if (meta && process.env.CONFIRM !== 'RESET') { log('A world already exists. To wipe it and start again, run this job with confirm set to RESET.'); return; }
  if (meta) { log('Wiping the old world.'); for (const k of [...STATE_KEYS, 'live', 'results', 'replays', 'actions']) await db.del(k); }
  const state = createWorld({ seed: (Date.now() % 1e9) | 0, now: nowMs() });
  const d = {};
  for (const k of STATE_KEYS) {
    const v = state[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && ['squads', 'private', 'youth', 'hidden'].includes(k)) for (const [kk, vv] of Object.entries(v)) d[`${k}/${kk}`] = vv;
    else d[k] = v ?? null;
  }
  d.live = { h: { status: 'none' } };
  await db.patch(d);
  log(`World created: ${Object.keys(state.clubs).length} clubs in ${Object.keys(state.leagues).length} leagues. First lineup lock: ${fmtDay(state.schedule.lockAt)} ${fmtClock(state.schedule.lockAt)} Eastern.`);
}

async function status(db) {
  const [meta, sched, live] = await Promise.all([db.get('meta'), db.get('schedule'), db.get('live/h')]);
  if (!meta) return log('No world yet.');
  log(`Season ${meta.season}, day ${sched.idx + 1} (${sched.code}), lock ${fmtDay(sched.lockAt)} ${fmtClock(sched.lockAt)} ET, busy ${sched.busy ? 'yes' : 'no'}, live ${live ? live.status : 'none'}`);
}

async function runTick(db) {
  const sched = await db.get('schedule');
  if (!sched) return log('No world yet.');
  if (sched.busy && nowMs() - sched.busy < 4 * HOUR) return log('A match day is being played; the next run will catch up.');
  const now = nowMs();
  const [acts, list, offers, fr] = await Promise.all([db.get('actions'), db.get('market/list'), db.get('offers'), db.get('friendlies')]);
  let work = !!(acts && Object.keys(acts).length);
  work = work || Object.values(list || {}).some(l => endsAt(l) + SETTLE_GRACE <= now);
  work = work || Object.values(fr || {}).some(f => f.st === 'accepted' || (f.st === 'pending' && now - f.at > 3 * 24 * HOUR));
  if (!work && offers && Object.keys(offers).length) {
    const clubs = await db.get('clubs');
    work = Object.values(offers).some(o => o.st === 'accepted' || (o.st === 'open' && (now - o.at > 48 * HOUR || !(clubs[o.to] || {}).mgr || (clubs[o.to] || {}).cpu)));
  }
  if (!work) return log('Nothing to do.');
  const state = await loadState(db);
  const before = clone(state);
  const actions = [];
  for (const [cid, a] of Object.entries(acts || {})) for (const [aid, x] of Object.entries(a || {})) actions.push({ ...x, cid, aid });
  const out = tick(state, now, actions);
  const n = await saveState(db, before, state);
  const extra = {};
  for (const a of out.done) extra[`actions/${a.cid}/${a.aid}`] = null;
  for (const [fid, rep] of Object.entries(out.replays)) extra[`replays/f/${fid}`] = rep;
  if (Object.keys(extra).length) await db.patch(extra);
  log(`Processed ${actions.length} request(s); ${n} database paths updated.`);
}

async function matchday(db) {
  let sched = await db.get('schedule');
  if (!sched) return log('No world yet. Run the Create world job first.');
  const liveH = await db.get('live/h');
  const key = liveKey(sched.season, sched.idx);
  const resuming = !!(liveH && liveH.key === key && (liveH.status === 'pre' || liveH.status === 'live'));
  if (resuming) log(`Resuming the broadcast for ${key}.`);
  if (!resuming) {
    if (MODE === 'now' || MODE === 'fast') {
      const now = nowMs();
      sched.lockAt = now; sched.kickoffAt = now + 1000 * +(process.env.KICKOFF_IN || 120);
      await db.patch({ 'schedule/lockAt': sched.lockAt, 'schedule/kickoffAt': sched.kickoffAt });
      log('Test run: lineups locked now, kickoff in two minutes.');
    } else {
      const now = nowMs();
      if (sched.lockAt - now > 5 * HOUR) return log(`Not today: the next lineup lock is ${fmtDay(sched.lockAt)} at ${fmtClock(sched.lockAt)} Eastern.`);
      if (now > sched.kickoffAt + 2 * HOUR) {
        const s = nextSlot(now);
        await db.patch({ 'schedule/date': s.date, 'schedule/lockAt': s.lockAt, 'schedule/kickoffAt': s.kickoffAt, 'schedule/busy': null });
        return log(`This match day was missed. It moves to ${fmtDay(s.lockAt)}: lock ${fmtClock(s.lockAt)}, kickoff ${fmtClock(s.kickoffAt)} Eastern.`);
      }
      if (sched.lockAt > now) { log(`Waiting for the lineup lock at ${fmtClock(sched.lockAt)} Eastern.`); await sleep(sched.lockAt - now + 1500); }
    }
  }
  await db.patch({ 'schedule/busy': nowMs() });
  const state = await loadState(db);
  sched = state.schedule;
  const day = simulateDay(state, nowMs());
  const b = buildBroadcast(state, day);
  const K = day.kickoffAt;
  const t = it => (SPEED === 1 ? it.at : K + (it.at - K) / SPEED);
  log(`${day.matches.length} matches simulated for ${b.header.label}. Broadcast ${fmtClock(K)} to about ${fmtClock(t({ at: b.end }))} Eastern.`);
  const { sc, ...head } = b.header;
  if (!resuming) await db.put('live', { h: { ...head, speed: SPEED }, sc });
  let i = 0, live = resuming && liveH.status === 'live';
  while (i < b.timeline.length) {
    const now = nowMs();
    const batch = {};
    while (i < b.timeline.length && t(b.timeline[i]) <= now) { batch[b.timeline[i].path] = b.timeline[i].value; i++; }
    if (!live && now >= K) { batch['live/h/status'] = 'live'; live = true; }
    if (Object.keys(batch).length) await db.patch(batch);
    const next = i < b.timeline.length ? t(b.timeline[i]) : now;
    await sleep(Math.min(2000, Math.max(200, next - nowMs())));
  }
  await db.patch({ 'live/h/status': 'done' });
  log('Final whistle everywhere. Updating the world.');
  const fresh = await loadState(db);
  const before = clone(fresh);
  const now = nowMs();
  const out = applyMatchday(fresh, day, now);
  const du = dailyUpdate(fresh, now, out.played);
  const extra = {};
  for (const [fid, r] of Object.entries(out.results)) extra[`results/s${day.season}/${fid}`] = r;
  for (const [fid, r] of Object.entries(out.replays)) extra[`replays/s${day.season}/${fid}`] = r;
  if (du.ended) { extra[`replays/s${day.season - 1}`] = null; extra['replays/f'] = null; }
  await db.patch(extra);
  const n = await saveState(db, before, fresh);
  let placed = 0;
  for (const bid of du.bids) {
    const r = await db.getEtag(`market/list/${bid.lid}`);
    const l = r && r.value;
    if (!l || nowMs() >= endsAt(l) || l.bidder === bid.cid || bid.amount < nextBid(l)) continue;
    const nl = { ...l, prev: l.bidder ? { c: l.bidder, b: l.bid } : null, bid: bid.amount, bidder: bid.cid, bn: fresh.clubs[bid.cid].name, n: (l.n || 0) + 1 };
    const w = await db.put(`market/list/${bid.lid}`, nl, { ifMatch: r.etag });
    if (!w.conflict) placed++;
  }
  log(`Done: ${n} paths updated, ${placed} computer bid(s) placed. Next lock ${fmtDay(fresh.schedule.lockAt)} ${fmtClock(fresh.schedule.lockAt)} Eastern.`);
}

main().catch(e => { console.error(e); process.exit(1); });
