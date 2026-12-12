// Firebase drops empty objects and arrays; put back the containers the engine expects.
import { newStats } from './players.js';
import { arr } from './world.js';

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

