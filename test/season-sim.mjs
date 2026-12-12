// Runs the world for several seasons with the real server logic and checks it stays healthy.
import { createWorld, sortTable, arr } from '../js/engine/world.js';
import { simulateDay, applyMatchday, dailyUpdate, tick, buildBroadcast, applyAiBids } from '../js/engine/server.js';
import { money } from '../js/engine/players.js';
import { DAY } from '../js/engine/time.js';

const SEASONS = +process.argv[2] || 2;
let now = Date.UTC(2026, 11, 12, 15, 0);
const state = createWorld({ seed: 7, now });
const t0 = Date.now();
let days = 0, lines = 0, goals = 0, matches = 0;
const fail = [];
const check = (c, msg) => { if (!c) fail.push(msg); };
// A couple of human managers so the human paths run too.
const cids = Object.keys(state.clubs);
state.managers.u1 = { name: 'Chris', cid: cids[20], seen: now, devs: { d1: true } };
state.clubs[cids[20]].mgr = 'u1'; state.clubs[cids[20]].mgrName = 'Chris'; state.clubs[cids[20]].takenAt = now;
state.managers.u2 = { name: 'Sam', cid: cids[40], seen: now, devs: { d2: true } };
state.clubs[cids[40]].mgr = 'u2'; state.clubs[cids[40]].mgrName = 'Sam'; state.clubs[cids[40]].takenAt = now;
while (state.meta.season <= SEASONS) {
  now = state.schedule.lockAt;
  state.schedule.busy = now;
  const day = simulateDay(state, now);
  const b = buildBroadcast(state, day);
  lines += b.timeline.length;
  for (const m of day.matches) { goals += m.res.score[0] + m.res.score[1]; matches++; }
  now = b.end + 120000;
  const out = applyMatchday(state, day, now);
  state.managers.u1.seen = now; state.managers.u2.seen = now;
  const du = dailyUpdate(state, now, out.played);
  applyAiBids(state, du.bids, now);
  // Some activity for the human clubs: queue a few requests now and then.
  if (days % 9 === 3) {
    const sq = Object.values(state.squads[cids[20]]);
    tick(state, now + 60000, [{ cid: cids[20], aid: 'a' + days, t: 'build', what: 'tr', at: now }, { cid: cids[20], aid: 'b' + days, t: 'scout', pid: sq[0].id, at: now }]);
  }
  for (let k = 1; k <= 4; k++) tick(state, now + k * 3600000, []);
  days++;
  for (const cid in state.clubs) {
    const n = Object.keys(state.squads[cid]).length;
    check(n >= 14 && n <= 30, `squad size ${n} at ${cid} day ${days}`);
  }
}
const bals = Object.values(state.private).map(p => p.bal).sort((a, b) => a - b);
const ovr = Object.values(state.squads).map(sq => { const o = Object.values(sq).map(p => p.ovr).sort((a, b) => b - a); return o.slice(0, 11).reduce((s, x) => s + x, 0) / 11; }).sort((a, b) => a - b);
console.log({ seasons: SEASONS, days, matches, goalsPerMatch: (goals / matches).toFixed(2), linesPerDay: Math.round(lines / days), secs: ((Date.now() - t0) / 1000).toFixed(1) });
console.log('balances min/median/max', money(bals[0]), money(bals[bals.length >> 1]), money(bals[bals.length - 1]));
console.log('best-XI ovr min/median/max', ovr[0].toFixed(1), ovr[ovr.length >> 1].toFixed(1), ovr[ovr.length - 1].toFixed(1));
console.log('free agents', Object.keys(state.market.free).length, 'listings', Object.keys(state.market.list).length, 'transfers', Object.keys(state.market.hist).length, 'leagues', Object.keys(state.leagues).length);
console.log('hall', JSON.stringify(state.hall).slice(0, 400));
console.log('season', state.meta.season, 'schedule', state.schedule.code, state.schedule.date, 'cup round', state.cup.round, 'byes', arr(state.cup.byes).length);
const lg = Object.keys(state.leagues).map(l => [state.leagues[l].name, arr(state.leagues[l].clubs).length]);
console.log(lg);
const u1 = state.private[cids[20]];
console.log('human club inbox', Object.keys(u1.inbox || {}).length, 'ledger', Object.keys(u1.ledger || {}).length, 'fac', JSON.stringify(state.clubs[cids[20]].fac));
console.log('news sample', Object.values(state.news).slice(-3).map(n => n.t));
console.log(fail.length ? `FAIL ${fail.length}: ${fail.slice(0, 5).join(' | ')}` : 'all checks passed');
process.exit(fail.length ? 1 : 0);
