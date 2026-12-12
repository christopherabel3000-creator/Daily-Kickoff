// The shared world: leagues, clubs, the calendar, fixtures, the cup, tables, and the end of a season.
import { seed, rand, randInt, shuffle, pick, chance } from './rng.js';
import { COUNTRY, townName, clubName, groundName, clubColors, shortName, leagueName } from './data.js';
import { makePlayer, makeProspect, squadTemplate, recomputeOvr, wageFor, OUTFIELD, GK_ATTRS, newStats, SEASON_DAYS } from './players.js';
import { autoPick, lineupStrength } from './tactics.js';
import { nextSlot } from './time.js';
import { ECON } from './club.js';

export const LEAGUE_SIZE = 16;
export const START_QUALITY = 45;
export const PRESEASON_DAYS = 3;

export function newId(state, prefix) { state.meta.nextId = (state.meta.nextId || 1) + 1; return prefix + state.meta.nextId; }
export const vals = o => (o ? Object.values(o) : []);
export const arr = a => (Array.isArray(a) ? a.filter(x => x != null) : a && typeof a === 'object' ? Object.values(a).filter(x => x != null) : []);

// ---------- Creating the world ----------

export function createWorld({ seed: s = 20261212, now = Date.now() } = {}) {
  seed(s);
  const state = {
    meta: { v: 1, seed: s, country: COUNTRY, created: now, season: 1, nextId: 1, towns: [] },
    leagues: {}, tables: {}, clubs: {}, squads: {}, youth: {}, private: {}, plans: {}, actions: {},
    market: { list: {}, byp: {}, free: {}, hist: {} }, offers: {}, friendlies: {}, news: {}, managers: {},
    hall: {}, awards: {}, hidden: { p: {} }, fixtures: {}, results: {}, cup: {},
  };
  const used = new Set();
  const top = addLeague(state, 1, 0, null, used, now);
  addLeague(state, 2, 0, top, used, now);
  addLeague(state, 2, 1, top, used, now);
  state.meta.towns = [...used];
  startSeason(state, 1, 0, now);
  refreshOpenClubs(state);
  return state;
}

export function addLeague(state, tier, idx, parent, used, now) {
  const lid = newId(state, 'l');
  state.leagues[lid] = { name: leagueName(tier, idx), tier, idx, parent: parent || null, clubs: [] };
  for (let i = 0; i < LEAGUE_SIZE; i++) state.leagues[lid].clubs.push(addClub(state, lid, tier, used, now));
  return lid;
}

export function addClub(state, lid, tier, used, now) {
  const cid = newId(state, 'c');
  const town = townName(used);
  const name = clubName(town);
  state.clubs[cid] = {
    name, short: shortName(name), colors: clubColors(), lid, tier, ground: groundName(town), cap: ECON.startCapacity,
    fac: { tr: 3, yo: 3, me: 3 }, rep: 30, mgr: null, open: false, founded: now,
  };
  const squad = {};
  for (const code of squadTemplate()) {
    const id = newId(state, 'p');
    const { p, h } = makePlayer(id, { quality: START_QUALITY, code, cid, now, season: state.meta.season || 1 });
    squad[id] = p; state.hidden.p[id] = h;
  }
  equalize(squad, START_QUALITY, state.hidden.p);
  state.squads[cid] = squad;
  state.youth[cid] = {};
  for (let i = 0; i < 2; i++) {
    const id = newId(state, 'p');
    const { p, h } = makeProspect(id, { academy: 3, coach: 4, cid, now, season: state.meta.season || 1 });
    state.youth[cid][id] = p; state.hidden.p[id] = h;
  }
  state.private[cid] = {
    bal: ECON.startBalance, ticket: ECON.refPrice[Math.min(tier, 5)],
    staff: { coach: 4, gk: 4, fit: 4, phys: 4, scout: 4, youth: 4 },
    train: { g: { GK: 'goalkeeping', CB: 'balanced', FB: 'balanced', CM: 'balanced', WG: 'balanced', ST: 'balanced' }, tac: 20 },
    fam: { f: {}, s: {} }, set: { autoXI: false },
  };
  return cid;
}

// Every club starts weak and equal: shift each squad so its best eleven has the same strength.
function equalize(squad, target, hidden) {
  const ps = Object.values(squad);
  const byId = Object.fromEntries(ps.map(p => [p.id, p]));
  for (let pass = 0; pass < 3; pass++) {
    const { xi } = autoPick(ps, '4-4-2', { rotate: false });
    const d = Math.round((target - lineupStrength(byId, xi, '4-4-2')) * 10) / 10;
    if (Math.abs(d) < 0.3) break;
    for (const p of ps) {
      const keys = p.pos === 'GK' ? [...GK_ATTRS, 'pos', 'cmp'] : OUTFIELD;
      for (const k of keys) p.a[k] = Math.max(1, Math.min(99, Math.round(p.a[k] + d)));
      recomputeOvr(p, hidden[p.id]);
      p.con.w = wageFor(p);
    }
  }
}

// ---------- Calendar ----------

export function cupRounds(nClubs) { return Math.max(1, Math.ceil(Math.log2(Math.max(2, nClubs)))); }

// Day codes for a season: P preseason, L league match day, C cup round.
export function seasonDays(nClubs, preseason) {
  const R = cupRounds(nClubs), total = 30 + R;
  const cupAt = new Set();
  for (let k = 0; k < R; k++) cupAt.add(Math.min(total - 2, Math.floor((k + 0.6) * total / R)));
  const days = [];
  for (let i = 1; i <= preseason; i++) days.push(`P${i}`);
  let l = 0, c = 0;
  for (let i = 0; i < total; i++) days.push(cupAt.has(i) ? `C${++c}` : `L${++l}`);
  return days;
}
export function dayLabel(code) {
  const n = +code.slice(1);
  if (code[0] === 'L') return `League match day ${n} of 30`;
  if (code[0] === 'C') return `Cup ${cupRoundName(n, null)}`;
  return `Preseason day ${n}`;
}
export function cupRoundName(r, R) {
  if (R) { const left = R - r; if (left === 0) return 'final'; if (left === 1) return 'semi-finals'; if (left === 2) return 'quarter-finals'; }
  return `round ${r}`;
}

// ---------- Fixtures ----------

export function roundRobin(ids) {
  const t = ids.slice();
  if (t.length % 2) t.push(null);
  const n = t.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = t[i], b = t[n - 1 - i];
      if (a && b) pairs.push((i === 0 ? r % 2 === 0 : (r + i) % 2 === 0) ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    t.splice(1, 0, t.pop());
  }
  const second = rounds.map(rd => rd.map(([a, b]) => [b, a]));
  return [...rounds, ...second];
}

export function startSeason(state, season, preseason, now) {
  state.meta.season = season;
  const nClubs = Object.keys(state.clubs).length;
  const days = seasonDays(nClubs, preseason);
  state.calendar = { season, days, rounds: cupRounds(nClubs) };
  const fx = {};
  for (const lid in state.leagues) {
    const L = state.leagues[lid];
    const rounds = roundRobin(shuffle(arr(L.clubs).slice()));
    rounds.forEach((pairs, i) => {
      const key = `d${i + 1}`;
      fx[key] = fx[key] || {};
      pairs.forEach(([h, a], k) => { fx[key][`L${i + 1}_${lid}_${k}`] = { h, a, lid }; });
    });
    state.tables[lid] = {};
    for (const cid of arr(L.clubs)) state.tables[lid][cid] = { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, form: '' };
  }
  state.fixtures = { [`s${season}`]: fx };
  state.cup = { season, round: 0, rounds: cupRounds(nClubs), alive: [], byes: [], winner: null };
  cupDraw(state, 1);
  const slot = nextSlot(now);
  state.schedule = { season, idx: 0, code: days[0], date: slot.date, lockAt: slot.lockAt, kickoffAt: slot.kickoffAt, busy: null };
}

// Rank every club for cup byes: by division, then last season's finishing place.
export function cupRanking(state) {
  const order = [];
  const leagues = Object.entries(state.leagues).sort((a, b) => a[1].tier - b[1].tier || a[1].idx - b[1].idx);
  for (const [lid] of leagues) {
    const prev = state.meta.lastPos || {};
    const cl = arr(state.leagues[lid].clubs).slice().sort((x, y) => (prev[x] ?? 99) - (prev[y] ?? 99) || (state.clubs[y].rep - state.clubs[x].rep));
    order.push(...cl);
  }
  // Interleave clubs of the same tier so a division's byes are shared out fairly.
  const byTier = {};
  for (const cid of order) { const t = state.clubs[cid].tier; (byTier[t] = byTier[t] || []).push(cid); }
  const out = [];
  for (const t of Object.keys(byTier).sort((a, b) => a - b)) {
    const ids = byTier[t];
    const groups = {};
    ids.forEach(cid => { const l = state.clubs[cid].lid; (groups[l] = groups[l] || []).push(cid); });
    const lists = Object.values(groups);
    for (let i = 0; lists.some(g => g[i]); i++) for (const g of lists) if (g[i]) out.push(g[i]);
  }
  return out;
}

export function cupDraw(state, round) {
  const season = state.meta.season;
  const cup = state.cup;
  let pool;
  if (round === 1) {
    const rank = cupRanking(state);
    const B = Math.pow(2, cup.rounds);
    const byes = Math.max(0, B - rank.length);
    cup.byes = rank.slice(0, byes);
    pool = rank.slice(byes);
  } else pool = arr(cup.alive).slice();
  cup.round = round;
  shuffle(pool);
  const fx = {};
  for (let i = 0; i + 1 < pool.length; i += 2) fx[`C${round}_${i / 2}`] = { h: pool[i], a: pool[i + 1], cup: round };
  if (pool.length % 2 === 1) cup.byes = [...arr(cup.byes), pool[pool.length - 1]];
  const s = state.fixtures[`s${season}`] = state.fixtures[`s${season}`] || {};
  s[`c${round}`] = fx;
}

// ---------- Tables ----------

export function addResult(table, h, a, hs, as) {
  const H = table[h], A = table[a];
  if (!H || !A) return;
  H.p++; A.p++; H.gf += hs; H.ga += as; A.gf += as; A.ga += hs;
  if (hs > as) { H.w++; A.l++; H.pts += 3; H.form = (H.form + 'W').slice(-5); A.form = (A.form + 'L').slice(-5); }
  else if (hs < as) { A.w++; H.l++; A.pts += 3; H.form = (H.form + 'L').slice(-5); A.form = (A.form + 'W').slice(-5); }
  else { H.d++; A.d++; H.pts++; A.pts++; H.form = (H.form + 'D').slice(-5); A.form = (A.form + 'D').slice(-5); }
}
export function sortTable(table, clubs = {}) {
  return Object.entries(table || {}).sort(([ia, a], [ib, b]) =>
    b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || b.w - a.w || String((clubs[ia] || {}).name).localeCompare(String((clubs[ib] || {}).name))).map(([cid, row]) => ({ cid, ...row }));
}

// How many clubs go up and down between a league and the ones below it.
export function childrenOf(state, lid) { return Object.keys(state.leagues).filter(k => state.leagues[k].parent === lid).sort((a, b) => state.leagues[a].idx - state.leagues[b].idx); }
export const PROMOTE_PER_CHILD = 2;
export function movementZones(state, lid) {
  const L = state.leagues[lid];
  const kids = childrenOf(state, lid);
  return { up: L.parent ? PROMOTE_PER_CHILD : 0, down: kids.length * PROMOTE_PER_CHILD, champion: true };
}

export function lowestTier(state) { return Math.max(...Object.values(state.leagues).map(l => l.tier)); }

// ---------- New leagues ----------

// Open a new league at the bottom when the lowest division is nearly full of managers.
export function maybeAddLeague(state, now, waiting = 0) {
  const low = lowestTier(state);
  const lows = Object.keys(state.leagues).filter(k => state.leagues[k].tier === low);
  const clubsLow = lows.flatMap(k => arr(state.leagues[k].clubs));
  const free = clubsLow.filter(c => !state.clubs[c].mgr).length;
  if (free > 6 && waiting === 0) return null;
  // Under the busiest league of the tier above the bottom, or start a new tier.
  const parentTier = lows.length >= Math.pow(2, low - 1) ? low : low - 1;
  const parents = Object.keys(state.leagues).filter(k => state.leagues[k].tier === parentTier && childrenOf(state, k).length < 2);
  if (!parents.length) return null;
  parents.sort((a, b) => humans(state, b) - humans(state, a));
  const parent = parents[0];
  const tier = parentTier + 1;
  const idx = Object.values(state.leagues).filter(l => l.tier === tier).length;
  const used = new Set(state.meta.towns || []);
  const lid = addLeague(state, tier, idx, parent, used, now);
  state.meta.towns = [...used];
  return lid;
}
const humans = (state, lid) => arr(state.leagues[lid].clubs).filter(c => state.clubs[c].mgr).length;

// Which clubs a new manager may take over: computer-run clubs in the lowest division that has one.
export function refreshOpenClubs(state) {
  const tiers = [...new Set(Object.values(state.leagues).map(l => l.tier))].sort((a, b) => b - a);
  for (const cid in state.clubs) state.clubs[cid].open = false;
  for (const t of tiers) {
    const ids = Object.keys(state.clubs).filter(c => state.clubs[c].tier === t && !state.clubs[c].mgr);
    if (ids.length) { ids.forEach(c => { state.clubs[c].open = true; }); return t; }
  }
  return null;
}
export { newStats, SEASON_DAYS };
