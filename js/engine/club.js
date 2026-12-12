// Running a club: money, crowds, staff, facilities, stadium building, training, fitness, youth,
// contracts, the inbox and the news. Also the computer manager's day-to-day decisions.
import { rand, chance, pick, randInt } from './rng.js';
import { roundNice, trainDay, groupOf, FOCUS, makeProspect, retires, wageDemand, wageFor, value, newStats, potentialRange, money, fullName, SEASON_DAYS } from './players.js';
import { DAY } from './time.js';

export const ECON = {
  startBalance: 500000,
  startCapacity: 5000,
  maxCapacity: 90000,
  refPrice: [0, 25, 10, 9, 8, 7, 6, 6],
  baseDemand: [0, 14000, 3000, 2000, 1500, 1100, 900, 800],
  sponsorDay: [0, 7000, 2500, 1800, 1300, 1000, 800, 700],
  prizeBase: [0, 900000, 200000, 120000, 80000, 60000, 50000, 40000],
  seatUpkeep: 0.12, facUpkeep: 60,
  cupWinner: 400000,
  debtBan: -250000,
  squadMin: 16, squadMax: 30,
};
const T = t => Math.min(Math.max(1, t), 7);
export const staffWage = lvl => roundNice(300 + 140 * lvl + 12 * lvl * lvl);
export const facCost = L => roundNice(20000 * Math.pow(1.25, L));
export const facDays = L => 2 + Math.ceil(L / 2);
export const seatCost = cap => 250 + cap * 0.01;
export const stadiumCost = (cap, seats) => roundNice(seats * seatCost(cap));
export const STADIUM_STEPS = { 500: 3, 1000: 5, 2000: 8, 5000: 14 };
export const cupPrize = r => roundNice(15000 * Math.pow(1.6, r));
export const STAFF = {
  coach: { name: 'Head coach', desc: 'Raises training quality for outfield players and sharpens the team a little on match day.' },
  gk: { name: 'Goalkeeping coach', desc: 'Raises training quality for goalkeepers.' },
  fit: { name: 'Fitness coach', desc: 'Players recover more fitness each day.' },
  phys: { name: 'Physio', desc: 'Injuries heal faster and happen less often.' },
  scout: { name: 'Scout', desc: 'Narrower potential estimates, and more scouting reports each day.' },
  youth: { name: 'Youth coach', desc: 'Better prospects in the yearly youth intake, and better youth training.' },
};
export const FACILITIES = {
  tr: { name: 'Training ground', desc: 'Raises training quality for every player.' },
  yo: { name: 'Youth academy', desc: 'More and better prospects in each youth intake.' },
  me: { name: 'Medical centre', desc: 'Faster recovery from injuries, fewer injuries, and quicker daily fitness recovery.' },
};
export const hireFee = lvl => staffWage(lvl) * 2;
export const scoutReportsPerDay = lvl => 3 + Math.floor(lvl / 4);

// ---------- Ledger, inbox and news ----------

function key(state, now, p = 'k') { state.meta.seq = (state.meta.seq || 0) + 1; return `${p}${Math.floor(now).toString(36)}${String(state.meta.seq % 100000).padStart(5, '0')}`; }
export function ledger(state, cid, d, a, now) {
  const pv = state.private[cid];
  if (!pv) return;
  pv.bal = Math.round((pv.bal || 0) + a);
  if (!isHuman(state, cid)) return;
  pv.ledger = pv.ledger || {};
  pv.ledger[key(state, now, 'g')] = { at: now, d, a: Math.round(a) };
  prune(pv.ledger, 60);
}
export function inbox(state, cid, t, b, now) {
  if (!isHuman(state, cid)) return;
  const pv = state.private[cid];
  pv.inbox = pv.inbox || {};
  pv.inbox[key(state, now, 'm')] = { at: now, t, b: b || '' };
  prune(pv.inbox, 50);
}
export function news(state, t, cids, now) {
  state.news = state.news || {};
  state.news[key(state, now, 'n')] = { at: now, t, c: cids || [] };
  prune(state.news, 150);
}
function prune(obj, n) {
  const ks = Object.keys(obj).sort();
  for (let i = 0; i < ks.length - n; i++) delete obj[ks[i]];
}
export const isHuman = (state, cid) => !!(state.clubs[cid] && state.clubs[cid].mgr);
export const aiRuns = (state, cid) => !state.clubs[cid].mgr || !!state.clubs[cid].cpu;

// ---------- Crowds and money ----------

export function attendance(state, cid, { cup = false } = {}) {
  const c = state.clubs[cid], pv = state.private[cid] || {};
  const tier = T(c.tier);
  const price = pv.ticket || ECON.refPrice[tier];
  const row = state.tables[c.lid] && state.tables[c.lid][cid];
  const form = row ? row.form || '' : '';
  const pts = [...form].reduce((s, ch) => s + (ch === 'W' ? 3 : ch === 'D' ? 1 : 0), 0);
  const formF = form.length ? 0.85 + 0.3 * pts / (3 * form.length) : 1;
  const repF = 0.8 + (c.rep || 30) / 250;
  const priceF = Math.pow(ECON.refPrice[tier] / Math.max(1, price), 1.3);
  const demand = ECON.baseDemand[tier] * formF * repF * priceF * (cup ? 1.15 : 1) * (0.94 + 0.12 * rand());
  return Math.max(150, Math.min(c.cap, Math.round(demand)));
}
export function wageBill(state, cid) {
  const players = Object.values(state.squads[cid] || {}).reduce((s, p) => s + ((p.con && p.con.w) || 0), 0);
  const st = state.private[cid].staff || {};
  const staff = Object.values(st).reduce((s, l) => s + staffWage(l), 0);
  return { players, staff };
}
export function dailyCosts(state, cid) {
  const c = state.clubs[cid];
  const w = wageBill(state, cid);
  const upkeep = c.cap * ECON.seatUpkeep + (c.fac.tr + c.fac.yo + c.fac.me) * ECON.facUpkeep;
  return { wages: (w.players + w.staff) / 7, upkeep, sponsor: ECON.sponsorDay[T(c.tier)] };
}
export function prizeFor(tier, pos) { const b = ECON.prizeBase[T(tier)]; return roundNice(b * (17 - pos) / 16 * (pos === 1 ? 1.5 : 1)); }

// ---------- One day at a club ----------

export function trainingQuality(state, cid, group) {
  const st = state.private[cid].staff, f = state.clubs[cid].fac;
  const coach = group === 'GK' ? st.gk : st.coach;
  return 0.62 + 0.028 * coach + 0.02 * f.tr;
}

export function clubDay(state, cid, now, played = {}) {
  const c = state.clubs[cid], pv = state.private[cid];
  const st = pv.staff, train = pv.train || { g: {}, tac: 20 };
  const tac = Math.max(0, Math.min(50, train.tac ?? 20)) / 100;
  const hidden = state.hidden.p;
  for (const p of Object.values(state.squads[cid] || {})) {
    const g = groupOf(p.pos);
    let focus = (train.g || {})[g] || 'balanced';
    if (focus === 'goalkeeping' && p.pos !== 'GK') focus = 'balanced';
    const h = hidden[p.id] || (hidden[p.id] = { pot: p.ovr, prone: 1 });
    trainDay(p, h, { q: trainingQuality(state, cid, g), focus, played: played[p.id] || 0, tactical: tac });
    const rec = 20 + st.fit * 0.45 + c.fac.me * 0.3 + ((FOCUS[focus] || {}).rec || 0);
    p.cond = Math.min(100, Math.round((p.cond ?? 100) + rec));
    if (p.inj) {
      p.inj.d -= 1;
      if (p.inj.d <= 0) { p.inj = null; inbox(state, cid, `${fullName(p)} is fit again`, `${fullName(p)} has recovered and can play in the next match.`, now); }
    }
    // Morale drifts back towards normal; players left out for long spells get restless.
    const idle = played[p.id] ? 0 : 1;
    p.idle = idle ? (p.idle || 0) + 1 : 0;
    if (p.idle > 6 && p.ovr >= teamLevel(state, cid)) p.mor = Math.max(15, (p.mor ?? 65) - 1);
    else p.mor = Math.round((p.mor ?? 65) + ((65 - (p.mor ?? 65)) * 0.08));
  }
  // Youth train with the youth coach.
  for (const p of Object.values(state.youth[cid] || {})) {
    const h = hidden[p.id] || (hidden[p.id] = { pot: p.ovr + 10, prone: 1 });
    trainDay(p, h, { q: 0.62 + 0.03 * st.youth + 0.02 * c.fac.yo, focus: 'balanced', played: 0, tactical: 0 });
  }
  // Team tactics familiarity: the plan's formation and style improve, the rest fade slowly.
  const plan = state.plans[cid];
  const fam = pv.fam = pv.fam || { f: {}, s: {} };
  fam.f = fam.f || {}; fam.s = fam.s || {};
  for (const k in fam.f) fam.f[k] = Math.max(0, Math.round((fam.f[k] - 0.4) * 10) / 10);
  for (const k in fam.s) fam.s[k] = Math.max(0, Math.round((fam.s[k] - 0.4) * 10) / 10);
  if (plan && plan.f) fam.f[plan.f] = Math.min(100, (fam.f[plan.f] || 30) + tac * 10);
  if (plan && plan.style) fam.s[plan.style] = Math.min(100, (fam.s[plan.style] || 30) + tac * 10);
  for (const k in fam.f) if (fam.f[k] <= 0) delete fam.f[k];
  for (const k in fam.s) if (fam.s[k] <= 0) delete fam.s[k];
  // Money.
  const d = dailyCosts(state, cid);
  ledger(state, cid, 'Daily: sponsors and TV', d.sponsor, now);
  ledger(state, cid, 'Daily: wages', -d.wages, now);
  ledger(state, cid, 'Daily: stadium and facilities upkeep', -d.upkeep, now);
  // Projects that finish today.
  const proj = pv.proj || {};
  for (const k of Object.keys(proj)) {
    const pj = proj[k];
    if (pj.done > now) continue;
    if (k === 'stadium') { c.cap = Math.min(ECON.maxCapacity, c.cap + pj.seats); inbox(state, cid, 'Stadium expansion finished', `${pj.seats.toLocaleString('en-US')} new seats are open. Capacity is now ${c.cap.toLocaleString('en-US')}.`, now); }
    else if (FACILITIES[k]) { c.fac[k] = Math.min(20, c.fac[k] + 1); inbox(state, cid, `${FACILITIES[k].name} upgraded`, `Your ${FACILITIES[k].name.toLowerCase()} is now level ${c.fac[k]} of 20.`, now); }
    delete proj[k];
  }
  pv.proj = proj;
  // Debt brings a transfer ban until the balance recovers.
  const wasBan = !!pv.ban;
  pv.ban = pv.bal < ECON.debtBan ? 1 : pv.bal >= 0 ? 0 : (pv.ban || 0);
  if (pv.ban && !wasBan) inbox(state, cid, 'Transfer ban', `The club is more than ${money(-ECON.debtBan)} in debt, so the league has banned you from buying players or starting building work until the balance is back above zero. You can still sell.`, now);
  if (!pv.ban && wasBan) inbox(state, cid, 'Transfer ban lifted', 'The balance is back above zero, so the ban is over.', now);
  // Potential estimates for the club's own players.
  const est = {};
  for (const p of [...Object.values(state.squads[cid] || {}), ...Object.values(state.youth[cid] || {})]) {
    const h = hidden[p.id];
    if (h) est[p.id] = potentialRange(h.pot, p.ovr, st.scout, p.age, cid + p.id);
  }
  pv.est = est;
  pv.scoutsToday = 0;
}
function teamLevel(state, cid) {
  const ovrs = Object.values(state.squads[cid] || {}).map(p => p.ovr).sort((a, b) => b - a);
  return ovrs[10] || 0;
}

// ---------- Projects, staff and contracts (from managers' actions or the computer) ----------

export function startBuild(state, cid, what, seats, now) {
  const c = state.clubs[cid], pv = state.private[cid];
  pv.proj = pv.proj || {};
  if (pv.ban) return 'The club has a transfer ban because of debt, so building work cannot start.';
  if (what === 'stadium') {
    if (pv.proj.stadium) return 'The stadium is already being expanded.';
    if (!STADIUM_STEPS[seats]) return 'Choose 500, 1,000, 2,000 or 5,000 seats.';
    if (c.cap + seats > ECON.maxCapacity) return 'That would take the stadium past its maximum size.';
    const cost = stadiumCost(c.cap, seats);
    if (pv.bal < cost) return `That costs ${money(cost)}, more than the club has.`;
    ledger(state, cid, `Stadium expansion (${seats.toLocaleString('en-US')} seats)`, -cost, now);
    pv.proj.stadium = { seats, cost, start: now, done: now + STADIUM_STEPS[seats] * DAY };
    return null;
  }
  if (!FACILITIES[what]) return 'Unknown project.';
  if (pv.proj[what]) return `The ${FACILITIES[what].name.toLowerCase()} is already being upgraded.`;
  const L = c.fac[what];
  if (L >= 20) return 'That facility is already at the top level.';
  const cost = facCost(L);
  if (pv.bal < cost) return `That costs ${money(cost)}, more than the club has.`;
  ledger(state, cid, `${FACILITIES[what].name} upgrade to level ${L + 1}`, -cost, now);
  pv.proj[what] = { cost, start: now, done: now + facDays(L) * DAY, to: L + 1 };
  return null;
}
export function hireStaff(state, cid, role, lvl, now) {
  const pv = state.private[cid];
  if (!STAFF[role] || !(lvl >= 1 && lvl <= 20)) return 'Choose a role and a level from 1 to 20.';
  if (pv.staff[role] === lvl) return 'That is the level you already have.';
  const fee = lvl > pv.staff[role] ? hireFee(lvl) : 0;
  if (fee && pv.bal < fee) return `Hiring at level ${lvl} needs a signing fee of ${money(fee)}.`;
  if (fee) ledger(state, cid, `New ${STAFF[role].name.toLowerCase()} (level ${lvl}): signing fee`, -fee, now);
  pv.staff[role] = lvl;
  return null;
}
export function renew(state, cid, pid, w, yrs, now) {
  const p = state.squads[cid] && state.squads[cid][pid];
  if (!p) return 'That player is not at the club.';
  const season = state.meta.season;
  if (p.con && p.con.e > season + 1) return `${fullName(p)}'s contract runs until the end of season ${p.con.e}. Renewals open in its final two seasons.`;
  const dem = wageDemand(p);
  if (w < dem) return `${fullName(p)} wants at least ${money(dem)} a week.`;
  yrs = Math.max(1, Math.min(4, yrs || 2));
  p.con = { w: Math.round(w), e: season + yrs };
  p.mor = Math.min(100, (p.mor ?? 65) + 8);
  return null;
}
export function releasePlayer(state, cid, pid, now) {
  const p = state.squads[cid] && state.squads[cid][pid];
  if (!p) return 'That player is not at the club.';
  if (Object.keys(state.squads[cid]).length <= ECON.squadMin) return `You need at least ${ECON.squadMin} players.`;
  const seasons = Math.max(0, (p.con ? p.con.e : state.meta.season) - state.meta.season) + 0.5;
  const pay = roundNice((p.con ? p.con.w : 0) * 5.7 * seasons * 0.5);
  ledger(state, cid, `${fullName(p)} released (settlement)`, -pay, now);
  delete state.squads[cid][pid];
  toFreeAgent(state, p, now);
  return null;
}
export function toFreeAgent(state, p, now) {
  p.club = null; p.listed = null;
  p.ask = wageDemand(p);
  p.fa = now;
  state.market.free[p.id] = p;
}

export function promoteYouth(state, cid, pid, now) {
  const p = state.youth[cid] && state.youth[cid][pid];
  if (!p) return 'That prospect is not in the academy.';
  if (p.age < 16) return `${fullName(p)} must be 16 to sign a professional contract.`;
  if (Object.keys(state.squads[cid]).length >= ECON.squadMax) return `The squad is full (${ECON.squadMax} players).`;
  delete state.youth[cid][pid];
  delete p.yth;
  p.club = cid; p.jd = now; p.st = newStats();
  p.con = { w: wageFor(p), e: state.meta.season + 3 };
  state.squads[cid][pid] = p;
  return null;
}
export function releaseYouth(state, cid, pid) {
  if (!state.youth[cid] || !state.youth[cid][pid]) return 'That prospect is not in the academy.';
  delete state.youth[cid][pid];
  delete state.hidden.p[pid];
  return null;
}

// A club never drops below the minimum squad: academy players step up first, then trialists sign.
export function ensureSquad(state, cid, now, newId) {
  const sq = state.squads[cid];
  const need = () => ECON.squadMin - Object.keys(sq).length;
  if (need() <= 0) return;
  const added = [];
  const ys = Object.values(state.youth[cid] || {}).filter(p => p.age >= 16).sort((a, b) => b.ovr - a.ovr);
  for (const p of ys) { if (need() <= 0) break; if (!promoteYouth(state, cid, p.id, now)) added.push(`${fullName(p)} (academy)`); }
  const free = Object.values(state.market.free).sort((a, b) => a.ask - b.ask || b.ovr - a.ovr);
  for (const p of free) {
    if (need() <= 0) break;
    delete state.market.free[p.id]; delete p.ask; delete p.fa;
    p.club = cid; p.jd = now; p.con = { w: wageFor(p), e: state.meta.season };
    sq[p.id] = p; added.push(`${fullName(p)} (free agent)`);
  }
  while (need() > 0) {
    const id = newId(state, 'p');
    const { p, h } = makeProspect(id, { academy: 3, coach: 3, cid, now, season: state.meta.season });
    p.age = 18; delete p.yth; p.st = newStats(); p.con = { w: wageFor(p), e: state.meta.season };
    sq[id] = p; state.hidden.p[id] = h; added.push(`${fullName(p)} (trialist)`);
  }
  if (added.length) inbox(state, cid, 'Squad topped up', `The squad had fallen below ${ECON.squadMin} players, so these players have signed short contracts: ${added.join(', ')}.`, now);
}
export function contractWarning(state, cid, now) {
  const season = state.meta.season;
  const out = Object.values(state.squads[cid] || {}).filter(p => p.con && p.con.e <= season);
  if (out.length) inbox(state, cid, 'Contracts ending soon', `These players' contracts end when the season finishes, and they will leave unless you renew them on their player pages: ${out.map(p => `${fullName(p)} (${p.pos}, rated ${p.ovr})`).join(', ')}.`, now);
}

// ---------- End of a season at a club ----------

export function clubSeasonEnd(state, cid, now, newId) {
  const c = state.clubs[cid], pv = state.private[cid];
  const season = state.meta.season; // the season that just ended
  const left = [];
  for (const p of Object.values(state.squads[cid] || {})) {
    p.car = p.car || { apps: 0, g: 0 };
    p.car.apps += (p.st && p.st.apps) || 0; p.car.g += (p.st && p.st.g) || 0;
    p.st = newStats(); p.yc = 0; p.idle = 0;
    p.age++;
    if (retires(p)) { left.push(`${fullName(p)} (${p.age}) has retired.`); delete state.squads[cid][p.id]; delete state.hidden.p[p.id]; continue; }
    if (p.con && p.con.e <= season) {
      left.push(`${fullName(p)} has left on a free transfer after his contract ran out.`);
      delete state.squads[cid][p.id];
      toFreeAgent(state, p, now);
      continue;
    }
    p.val = value(p);
  }
  // The academy: everyone gets older; 19-year-olds who were never signed move on.
  for (const p of Object.values(state.youth[cid] || {})) {
    p.age++;
    if (p.age >= 19) { left.push(`${fullName(p)} has left the academy after not being offered a contract.`); delete state.youth[cid][p.id]; delete state.hidden.p[p.id]; }
  }
  const n = 2 + Math.floor(c.fac.yo / 5) + (pv.staff.youth >= 12 ? 1 : 0);
  const names = [];
  state.youth[cid] = state.youth[cid] || {};
  for (let i = 0; i < n; i++) {
    const id = newId(state, 'p');
    const { p, h } = makeProspect(id, { academy: c.fac.yo, coach: pv.staff.youth, cid, now, season: season + 1 });
    state.youth[cid][id] = p; state.hidden.p[id] = h;
    names.push(`${fullName(p)} (${p.pos}, ${p.age})`);
  }
  inbox(state, cid, 'Youth intake', `${n} new prospects have joined the academy: ${names.join(', ')}.${left.length ? ` Also this summer: ${left.join(' ')}` : ''}`, now);
}

// ---------- The computer manager ----------

export function aiClubDay(state, cid, now, season) {
  const pv = state.private[cid], c = state.clubs[cid];
  pv.train = { g: { GK: 'goalkeeping', CB: 'balanced', FB: 'balanced', CM: 'balanced', WG: 'balanced', ST: 'balanced' }, tac: 20 };
  const squad = Object.values(state.squads[cid] || {});
  const weekly = wageBill(state, cid);
  const income = ECON.sponsorDay[T(c.tier)] * 7;
  // Renew the useful players whose contracts are running out, near the end of the season.
  const daysLeft = (state.calendar.days.length - 1) - state.schedule.idx;
  if (daysLeft <= 8) {
    const keepers = squad.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 18).map(p => p.id);
    for (const p of squad) if (p.con && p.con.e <= season && keepers.includes(p.id) && p.age <= 31) renew(state, cid, p.id, wageDemand(p), randInt(1, 3), now);
  }
  // Spend some spare money on the club, never all of it.
  if (!c.mgr && chance(0.12)) {
    const spare = pv.bal - 4 * (weekly.players + weekly.staff);
    const opts = [];
    if (!(pv.proj || {}).stadium && c.cap < ECON.baseDemand[T(c.tier)] * 1.1) opts.push(['stadium', 1000, stadiumCost(c.cap, 1000)]);
    for (const k of ['tr', 'yo', 'me']) if (!(pv.proj || {})[k] && c.fac[k] < 20) opts.push([k, 0, facCost(c.fac[k])]);
    const choice = opts.filter(o => o[2] < spare * 0.5).sort((a, b) => a[2] - b[2])[0];
    if (choice) startBuild(state, cid, choice[0], choice[1], now);
    const roles = Object.keys(STAFF);
    const role = pick(roles);
    if (pv.staff[role] < 14 && staffWage(pv.staff[role] + 1) * 30 < spare * 0.3 && income > weekly.staff * 0.6) hireStaff(state, cid, role, pv.staff[role] + 1, now);
  }
}

// The computer promotes its best prospects at the start of a season.
export function aiYouth(state, cid, now) {
  const est = state.private[cid].est || {};
  const ys = Object.values(state.youth[cid] || {}).filter(p => p.age >= 16).sort((a, b) => ((est[b.id] || [0, 0])[1] - (est[a.id] || [0, 0])[1]));
  for (const p of ys) {
    const size = Object.keys(state.squads[cid]).length;
    const hi = (est[p.id] || [0, 0])[1];
    if (size < 22 || (hi >= 62 && size < 26) || (p.age >= 18 && hi >= 55 && size < 25)) promoteYouth(state, cid, p.id, now);
  }
}
export { SEASON_DAYS };
