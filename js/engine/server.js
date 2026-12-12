// The server's work, shared by the GitHub Actions job and the offline practice world:
// lock and simulate a match day, build the live broadcast, apply results, run the daily update,
// end a season, and process managers' queued actions every few minutes.
import { hash, seed as seedRng, withSeed, rand } from './rng.js';
import { simulate, realOffset } from './match.js';
import { autoPick, effectivePlan, aiPlan, FORMATIONS } from './tactics.js';
import { fullName, money, value, wageFor, posName } from './players.js';
import { cleanName } from './data.js';
import { DAY, slotAfter, nextSlot, fmtClock } from './time.js';
import {
  newId, arr, addResult, sortTable, cupDraw, cupRoundName, childrenOf, startSeason, PRESEASON_DAYS, PROMOTE_PER_CHILD,
  maybeAddLeague, refreshOpenClubs, dayLabel, lowestTier,
} from './world.js';
import {
  ECON, attendance, clubDay, aiClubDay, aiYouth, clubSeasonEnd, ledger, inbox, news, isHuman, aiRuns, prizeFor, cupPrize,
  startBuild, hireStaff, renew, releasePlayer, promoteYouth, releaseYouth, scoutReportsPerDay, ensureSquad, contractWarning,
} from './club.js';
import { settleListings, processOffers, signFreeAgents, topUpFreeAgents, aiMarket, applyBid, canBid } from './market.js';
import { potentialRange } from './players.js';

export const INACTIVE_CPU_DAYS = 7;
export const INACTIVE_RELEASE_DAYS = 28;

// ---------- Today's matches ----------

export function todaysFixtures(state) {
  const sch = state.schedule, code = sch.code || '';
  const s = state.fixtures[`s${state.meta.season}`] || {};
  const out = [];
  if (code[0] === 'L') for (const [fid, f] of Object.entries(s[`d${code.slice(1)}`] || {})) out.push({ fid, h: f.h, a: f.a, comp: 'L', lid: f.lid });
  if (code[0] === 'C') for (const [fid, f] of Object.entries(s[`c${code.slice(1)}`] || {})) out.push({ fid, h: f.h, a: f.a, comp: 'C', round: f.cup });
  for (const [fid, f] of Object.entries(state.friendlies || {})) {
    if (f.mode === 'live' && f.st === 'scheduled' && f.season === state.meta.season && f.day === sch.idx && !out.some(x => [x.h, x.a].some(c => c === f.from || c === f.to))) out.push({ fid: `F_${fid}`, h: f.from, a: f.to, comp: 'F', friendly: fid });
  }
  return out;
}

export function teamSpec(state, cid) {
  const c = state.clubs[cid], pv = state.private[cid] || {};
  const squad = state.squads[cid] || {};
  const players = Object.values(squad);
  let plan;
  if (aiRuns(state, cid)) { plan = aiPlan({ id: cid }, players, pv.aiF ? { f: pv.aiF } : null); pv.aiF = plan.f; }
  else {
    let saved = state.plans[cid] || null;
    if (pv.set && pv.set.autoXI) { const f = saved && FORMATIONS[saved.f] ? saved.f : '4-4-2'; const auto = autoPick(players, f, { rotate: true }); saved = { ...(saved || {}), f, xi: auto.xi, bench: auto.bench }; }
    plan = saved && saved.xi ? saved : { ...(saved || {}), ...autoPick(players, (saved && saved.f) || '4-4-2', { rotate: true }), f: (saved && saved.f) || '4-4-2' };
  }
  const eff = effectivePlan(plan, players, { rotate: aiRuns(state, cid) });
  const fam = pv.fam || { f: {}, s: {} };
  return {
    id: cid, name: c.name, players: squad, plan: eff,
    fam: { f: (fam.f || {})[eff.f] ?? 30, s: (fam.s || {})[eff.style] ?? 30 },
    coach: (pv.staff || {}).coach ?? 4, med: c.fac.me, physio: (pv.staff || {}).phys ?? 4,
  };
}

// Simulate every match of the day. Deterministic: the same locked lineups always give the same results.
export function simulateDay(state, now) {
  const season = state.meta.season, sch = state.schedule;
  const R = state.cup.rounds;
  const matches = [];
  for (const fx of todaysFixtures(state)) {
    const h = teamSpec(state, fx.h), a = teamSpec(state, fx.a);
    const sd = hash(`${state.meta.seed}:${season}:${sch.idx}:${fx.fid}`);
    const att = fx.comp === 'F' ? Math.round(withSeed(sd, () => attendance(state, fx.h)) * 0.35) : withSeed(sd, () => attendance(state, fx.h, { cup: fx.comp === 'C' }));
    const res = simulate({
      home: h, away: a, seed: sd, knockout: fx.comp === 'C', friendly: fx.comp === 'F', comp: fx.comp,
      ground: state.clubs[fx.h].ground, attendance: att, hidden: state.hidden.p,
      roundName: fx.comp === 'C' ? `the cup ${cupRoundName(fx.round, R)}` : null,
    });
    matches.push({ ...fx, att, res, plans: [h.plan, a.plan] });
  }
  return { season, idx: sch.idx, code: sch.code, date: sch.date, kickoffAt: sch.kickoffAt, matches };
}

// ---------- The live broadcast ----------

const PH = { 0: 'pre', 1: '1H', 2: 'HT', 3: '2H', 4: 'ET', 5: 'ET', 6: 'ET', 7: 'ET', 8: 'P', 9: 'P', 10: 'FT' };
export function liveKey(season, idx) { return `s${season}_d${idx}`; }

// Header (written at lock, no results) and a timeline of database updates released on the real clock.
export function buildBroadcast(state, day) {
  const fx = {}, sc = {};
  const timeline = []; // { at: ms, path, value }
  const K = day.kickoffAt;
  const scoreAt = {}; // fid -> [[sec, h, a, clock, ph, pens]]
  for (const m of day.matches) {
    const { res } = m;
    fx[m.fid] = { h: m.h, a: m.a, hn: state.clubs[m.h].name, an: state.clubs[m.a].name, comp: m.comp, ...(m.lid ? { lid: m.lid } : {}), ...(m.round ? { round: m.round } : {}) };
    sc[m.fid] = { h: 0, a: 0, c: '', ph: 'pre' };
    const snaps = [];
    let hs = 0, as = 0, n = 0;
    for (const e of res.events) {
      const sec = realOffset(res.plen, e.p, e.s);
      if (e.k === 'goal') { if (e.side === 0) hs++; else as++; }
      const ph = e.k === 'ft' ? 'FT' : PH[e.p];
      const line = [sec, e.c, e.t, e.k, e.side ?? -1, e.key ? 1 : 0, e.snd || ''];
      timeline.push({ at: K + sec * 1000, path: `live/ln/${m.fid}/l${String(n++).padStart(4, '0')}`, value: line });
      const last = snaps[snaps.length - 1];
      if (!last || last[1] !== hs || last[2] !== as || last[4] !== ph || e.k === 'ko' || e.k === 'ko2') {
        const pens = e.k === 'shootout' ? (e.t.match(/(\d+), [^0-9]+ (\d+)\.$/) || []).slice(1).map(Number) : null;
        snaps.push([sec, hs, as, e.c, ph, pens && pens.length === 2 ? pens : (last && last[5]) || null]);
      }
    }
    scoreAt[m.fid] = snaps;
    for (const s of snaps) timeline.push({ at: K + s[0] * 1000 + 1, path: `live/sc/${m.fid}`, value: { h: s[1], a: s[2], c: s[3], ph: s[4], ...(s[5] ? { pen: s[5] } : {}) } });
  }
  // Half-time extras: the other scores at that moment, and the league as it stands.
  const scoreOf = (fid, sec) => { const sn = scoreAt[fid]; let r = [0, 0, '', 'pre']; for (const s of sn) { if (s[0] <= sec) r = s.slice(1); else break; } return r; };
  for (const m of day.matches) {
    const htSec = realOffset(m.res.plen, 2, 0);
    const group = day.matches.filter(x => x.fid !== m.fid && x.comp === m.comp && (m.comp !== 'L' || x.lid === m.lid));
    const els = group.map(x => { const [h, a, c, ph] = scoreOf(x.fid, htSec + 300); return `${state.clubs[x.h].name} ${h}, ${state.clubs[x.a].name} ${a}${ph === 'HT' ? ' at half-time' : ph === '1H' || ph === '2H' ? ` (${c})` : ''}`; });
    let n = m.res.events.length;
    const push = (sec, text, k) => timeline.push({ at: K + sec * 1000, path: `live/ln/${m.fid}/l${String(n++).padStart(4, '0')}`, value: [sec, 'HT', text, k, -1, 0, ''] });
    if (els.length) push(htSec + 300, `Around the grounds: ${els.slice(0, 7).join('; ')}${els.length > 7 ? `; and ${els.length - 7} more` : ''}.`, 'htshow');
    if (m.comp === 'L' && state.tables[m.lid]) {
      const t = JSON.parse(JSON.stringify(state.tables[m.lid]));
      for (const x of [m, ...group]) { const [h, a] = scoreOf(x.fid, htSec + 420); addResult(t, x.h, x.a, h, a); }
      const rows = sortTable(t, state.clubs);
      const pos = cid => rows.findIndex(r => r.cid === cid) + 1;
      const top = rows[0];
      push(htSec + 420, `As it stands in the ${state.leagues[m.lid].name}: ${state.clubs[top.cid].name} top on ${top.pts} points. ${state.clubs[m.h].name} would be ${ord(pos(m.h))} and ${state.clubs[m.a].name} ${ord(pos(m.a))}.`, 'htshow');
    }
  }
  timeline.sort((a, b) => a.at - b.at);
  const end = timeline.length ? timeline[timeline.length - 1].at : K;
  const header = { key: liveKey(day.season, day.idx), season: day.season, idx: day.idx, code: day.code, label: dayLabel(day.code || 'P1'), status: 'pre', kickoffAt: K, endsAt: end, fx, sc };
  return { header, timeline, end };
}
const ord = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

// ---------- After the final whistle ----------

export function applyMatchday(state, day, now) {
  const season = day.season;
  const played = {};
  const resultsOut = {}, replaysOut = {};
  const leagueLines = {};
  const R = state.cup.rounds;
  const cupWinners = [];
  for (const m of day.matches) {
    const { res } = m;
    const [hs, as] = res.score;
    const sq = [state.squads[m.h] || {}, state.squads[m.a] || {}];
    const clubIds = [m.h, m.a];
    const names = {};
    for (const side of [0, 1]) for (const p of Object.values(sq[side])) names[p.id] = fullName(p);
    // Results and replays.
    const scorers = res.events.filter(e => e.k === 'goal').map(e => [e.c, names[e.pid] || '', e.side, e.ast ? names[e.ast] || '' : '']);
    const rec = { h: m.h, a: m.a, hs, as, comp: m.comp, att: m.att, sc: scorers, motm: res.motm ? names[res.motm] || '' : '', xg: [res.stats[0].xg, res.stats[1].xg], day: day.idx };
    if (res.pens) rec.pens = res.pens;
    if (res.et) rec.et = 1;
    if (m.lid) rec.lid = m.lid;
    if (m.round) rec.round = m.round;
    resultsOut[m.fid] = rec;
    replaysOut[m.fid] = {
      ev: res.events.map(e => [realOffset(res.plen, e.p, e.s), e.c, e.t, e.k, e.side ?? -1, e.key ? 1 : 0, e.snd || '']),
      st: res.stats, rt: Object.fromEntries(Object.entries(res.players).map(([id, p]) => [id, [names[id] || '', p.side, p.r, p.min, p.g, p.a, p.start]])),
      ln: m.plans.map(pl => ({ f: pl.f, xi: pl.xi.map(id => names[id] || ''), bench: pl.bench.map(id => names[id] || '') })),
      hn: state.clubs[m.h].name, an: state.clubs[m.a].name, att: m.att, ground: state.clubs[m.h].ground,
    };
    if (m.comp === 'F') {
      const f = state.friendlies[m.friendly];
      if (f) { f.st = 'played'; f.res = [hs, as]; f.fid = m.fid; f.closed = now; for (const c of clubIds) inbox(state, c, 'Friendly result', `${state.clubs[m.h].name} ${hs}, ${state.clubs[m.a].name} ${as}. The full replay is on the Match page.`, now); }
      continue;
    }
    // Tables and the cup.
    if (m.comp === 'L') {
      addResult(state.tables[m.lid], m.h, m.a, hs, as);
      (leagueLines[m.lid] = leagueLines[m.lid] || []).push(`${state.clubs[m.h].name} ${hs}, ${state.clubs[m.a].name} ${as}`);
    } else if (m.comp === 'C') {
      const w = res.winner === 0 ? m.h : m.a, l = res.winner === 0 ? m.a : m.h;
      cupWinners.push(w);
      ledger(state, w, `Cup ${cupRoundName(m.round, R)} prize money`, cupPrize(m.round), now);
      const how = res.pens ? ` on penalties (${res.pens[0]}–${res.pens[1]})` : res.et ? ' after extra time' : '';
      if (m.round < R) for (const c of clubIds) inbox(state, c, c === w ? 'Through in the cup' : 'Out of the cup', `${state.clubs[m.h].name} ${hs}, ${state.clubs[m.a].name} ${as}${how}. ${c === w ? `You're through to the ${cupRoundName(m.round + 1, R)}.` : 'Your cup run is over for this season.'}`, now);
      if (m.round === R) {
        state.cup.winner = w;
        ledger(state, w, 'Cup winners\' prize', ECON.cupWinner, now);
        news(state, `${state.clubs[w].name} win the cup, beating ${state.clubs[l].name} ${Math.max(hs, as)}–${Math.min(hs, as)}${how} in the final!`, [w, l], now);
        state.hall[`s${season}`] = { ...(state.hall[`s${season}`] || {}), cup: { cid: w, name: state.clubs[w].name, runnerUp: state.clubs[l].name } };
      }
    }
    // Gate money for the home side.
    ledger(state, m.h, `Gate receipts: ${m.att.toLocaleString('en-US')} fans against ${state.clubs[m.a].name}`, m.att * (state.private[m.h].ticket || ECON.refPrice[Math.min(7, state.clubs[m.h].tier)]), now);
    // Players.
    for (const side of [0, 1]) {
      const cid = clubIds[side];
      const won = res.winner === side, lost = res.winner === 1 - side;
      // Bans already being served count down by this match.
      for (const p of Object.values(sq[side])) if (p.sus > 0) p.sus--;
      for (const [pid, r] of Object.entries(res.players)) {
        if (r.side !== side) continue;
        const p = sq[side][pid];
        if (!p) continue;
        played[pid] = r.min;
        p.cond = r.e;
        const st = p.st = p.st || {};
        if (r.start) st.apps = (st.apps || 0) + 1; else st.sub = (st.sub || 0) + 1;
        st.min = (st.min || 0) + r.min; st.g = (st.g || 0) + r.g; st.a = (st.a || 0) + r.a;
        st.xg = Math.round(((st.xg || 0) + r.xg) * 100) / 100; st.xa = Math.round(((st.xa || 0) + r.xa) * 100) / 100;
        st.rs = Math.round(((st.rs || 0) + r.r) * 10) / 10; st.y = (st.y || 0) + r.y; st.r = (st.r || 0) + r.red;
        if (res.motm === pid) st.motm = (st.motm || 0) + 1;
        p.form = [...(Array.isArray(p.form) ? p.form : []), r.r].slice(-5);
        p.mor = Math.max(5, Math.min(100, (p.mor ?? 65) + (won ? 4 : lost ? -4 : 0)));
        if (r.ban) { p.sus = (p.sus || 0) + r.ban; inbox(state, cid, `${fullName(p)} is suspended`, `${fullName(p)} was sent off and will miss the next ${r.ban === 1 ? 'match' : `${r.ban} matches`}.`, now); }
        if (r.y && !r.red) { p.yc = (p.yc || 0) + 1; if (p.yc % 5 === 0) { p.sus = (p.sus || 0) + 1; inbox(state, cid, `${fullName(p)} is suspended`, `That was ${fullName(p)}'s ${p.yc}th yellow card of the season, so he misses the next match.`, now); } }
        if (r.inj && r.inj.d > 0) {
          p.inj = { k: r.inj.k, d: r.inj.d };
          inbox(state, cid, `${fullName(p)} is injured`, `${fullName(p)} has ${r.inj.k} and is expected to be out for about ${r.inj.d} day${r.inj.d === 1 ? '' : 's'}.`, now);
        }
      }
      // Familiarity grows with use in matches.
      const pv = state.private[cid];
      const pl = m.plans[side];
      pv.fam = pv.fam || { f: {}, s: {} }; pv.fam.f = pv.fam.f || {}; pv.fam.s = pv.fam.s || {};
      pv.fam.f[pl.f] = Math.min(100, (pv.fam.f[pl.f] || 30) + 3);
      pv.fam.s[pl.style] = Math.min(100, (pv.fam.s[pl.style] || 30) + 3);
    }
    for (const [pid, r] of Object.entries(res.players)) if (r.g >= 3) news(state, `Hat-trick! ${state.squads[clubIds[r.side]][pid] ? fullName(state.squads[clubIds[r.side]][pid]) : 'A striker'} scores ${r.g} for ${state.clubs[clubIds[r.side]].name}.`, [clubIds[r.side]], now);
  }
  for (const lid in leagueLines) news(state, `${state.leagues[lid].name}: ${leagueLines[lid].join('; ')}.`, [], now);
  if ((day.code || '')[0] === 'C') {
    const round = +day.code.slice(1);
    state.cup.alive = round === 1 ? [...cupWinners, ...arr(state.cup.byes)] : cupWinners;
    state.cup.byes = [];
    if (round < R && state.cup.alive.length > 1) {
      cupDraw(state, round + 1);
      const fx = state.fixtures[`s${season}`][`c${round + 1}`];
      news(state, `The cup ${cupRoundName(round + 1, R)} draw: ${Object.values(fx).map(f => `${state.clubs[f.h].name} v ${state.clubs[f.a].name}`).join('; ')}.`, [], now);
    }
  }
  return { played, results: resultsOut, replays: replaysOut };
}

// ---------- The daily update ----------

export function dailyUpdate(state, now, played = {}) {
  const season = state.meta.season;
  // Managers: new arrivals, and those who have stopped playing.
  for (const cid in state.clubs) {
    const c = state.clubs[cid];
    if (!c.mgr) { c.cpu = false; continue; }
    const m = state.managers[c.mgr];
    if (!m || m.cid !== cid) { releaseClub(state, cid, now, 'left'); continue; }
    if (!c.welcomed) {
      c.welcomed = true; c.cpu = false;
      inbox(state, cid, `Welcome to ${c.name}`, `You're the new manager. Set your lineup, tactics and pre-match orders before 5:30 PM Eastern each day; every match kicks off at 6:00 PM Eastern and plays out live. The Club pages cover training, youth, staff, finances and the stadium.`, now);
      news(state, `${m.name || 'A new manager'} takes charge of ${c.name}.`, [cid], now);
    }
    const away = (now - (m.seen || now)) / DAY;
    if (away >= INACTIVE_RELEASE_DAYS) { releaseClub(state, cid, now, 'inactive'); continue; }
    const cpu = away >= INACTIVE_CPU_DAYS;
    if (cpu && !c.cpu) inbox(state, cid, 'The computer is running your club', `You haven't visited for ${Math.floor(away)} days, so your assistant is picking the team and running training until you're back. After ${INACTIVE_RELEASE_DAYS} days away the club is opened up for a new manager.`, now);
    if (!cpu && c.cpu) inbox(state, cid, 'Welcome back', 'You are in charge again.', now);
    c.cpu = cpu;
    const ok = cleanName(c.name, 3, 28);
    if (!ok && c.orig) c.name = c.orig;
  }
  const daysLeft = (state.calendar.days.length - 1) - state.schedule.idx;
  for (const cid in state.clubs) {
    clubDay(state, cid, now, played);
    if (aiRuns(state, cid)) aiClubDay(state, cid, now, season);
    else if (daysLeft === 10 || daysLeft === 3) contractWarning(state, cid, now);
    ensureSquad(state, cid, now, newId);
  }
  // Computer bids are returned, not applied: the caller places them so a manager's bid made at the same
  // moment is never overwritten (the server uses a conditional write).
  const bids = aiMarket(state, now);
  topUpFreeAgents(state, now, newId);
  // On to the next day.
  const days = state.calendar.days;
  let ended = false;
  if (state.schedule.idx >= days.length - 1) { seasonEnd(state, now); ended = true; }
  else {
    state.schedule.idx++;
    state.schedule.code = days[state.schedule.idx];
    let s = slotAfter(state.schedule.date);
    if (s.lockAt <= now + 5 * 60000) s = nextSlot(now);
    Object.assign(state.schedule, { date: s.date, lockAt: s.lockAt, kickoffAt: s.kickoffAt });
  }
  state.schedule.busy = null;
  refreshOpenClubs(state);
  return { bids, ended };
}

export function releaseClub(state, cid, now, why) {
  const c = state.clubs[cid];
  const uid = c.mgr;
  const m = uid && state.managers[uid];
  if (m && m.cid === cid) { m.cid = null; m.left = { cid, name: c.name, at: now, why }; }
  c.mgr = null; c.mgrName = null; c.cpu = false; c.welcomed = false; c.takenAt = null;
  delete state.plans[cid];
  if (state.private[cid]) { state.private[cid].inbox = {}; state.private[cid].ledger = {}; }
  news(state, why === 'inactive' ? `${c.name} are looking for a new manager after a long absence.` : `${c.name} are looking for a new manager.`, [cid], now);
}

// ---------- The end of a season ----------

export function seasonEnd(state, now) {
  const season = state.meta.season;
  const lastPos = {};
  const hall = state.hall[`s${season}`] = state.hall[`s${season}`] || {};
  const awards = { leagues: {} };
  // Final tables, prizes, awards.
  for (const lid in state.leagues) {
    const L = state.leagues[lid];
    const rows = sortTable(state.tables[lid], state.clubs);
    rows.forEach((r, i) => {
      lastPos[r.cid] = i + 1;
      ledger(state, r.cid, `Prize money: ${ord(i + 1)} in the ${L.name}`, prizeFor(L.tier, i + 1), now);
      const c = state.clubs[r.cid];
      c.rep = Math.max(5, Math.min(100, Math.round((c.rep || 30) + (L.tier === 1 ? 4 : 0) + (9 - i) * 0.5 - (L.tier - 1) * 0.6)));
    });
    const champ = rows[0];
    const players = arr(L.clubs).flatMap(cid => Object.values(state.squads[cid] || {}).map(p => ({ p, cid })));
    const top = players.slice().sort((a, b) => (b.p.st.g || 0) - (a.p.st.g || 0) || (b.p.st.a || 0) - (a.p.st.a || 0))[0];
    const rated = players.filter(x => (x.p.st.apps || 0) >= 10);
    const best = rated.slice().sort((a, b) => (b.p.st.rs / (b.p.st.apps + (b.p.st.sub || 0))) - (a.p.st.rs / (a.p.st.apps + (a.p.st.sub || 0))))[0];
    const young = rated.filter(x => x.p.age <= 21).sort((a, b) => (b.p.st.rs / (b.p.st.apps + (b.p.st.sub || 0))) - (a.p.st.rs / (a.p.st.apps + (a.p.st.sub || 0))))[0];
    const aw = { champion: { cid: champ.cid, name: state.clubs[champ.cid].name, pts: champ.pts } };
    if (top && top.p.st.g) aw.topScorer = { name: fullName(top.p), club: state.clubs[top.cid].name, g: top.p.st.g };
    if (best) aw.player = { name: fullName(best.p), club: state.clubs[best.cid].name, avg: Math.round(best.p.st.rs / (best.p.st.apps + (best.p.st.sub || 0)) * 100) / 100 };
    if (young) aw.young = { name: fullName(young.p), club: state.clubs[young.cid].name, age: young.p.age };
    awards.leagues[lid] = { name: L.name, tier: L.tier, ...aw };
    news(state, `${state.clubs[champ.cid].name} are champions of the ${L.name} with ${champ.pts} points!`, [champ.cid], now);
    for (const r of rows.slice(0, 1)) inbox(state, r.cid, 'Champions!', `You've won the ${L.name}.`, now);
    if (L.tier === 1) hall.champ = { cid: champ.cid, name: state.clubs[champ.cid].name, pts: champ.pts, mgr: state.clubs[champ.cid].mgrName || null };
    if (L.tier === 1 && aw.topScorer) hall.top = aw.topScorer;
  }
  state.awards[`s${season}`] = awards;
  // Promotion and relegation.
  const moves = [];
  for (const lid in state.leagues) {
    const kids = childrenOf(state, lid);
    if (!kids.length) continue;
    const rows = sortTable(state.tables[lid], state.clubs);
    const down = rows.slice(-kids.length * PROMOTE_PER_CHILD).map(r => r.cid);
    down.forEach((cid, i) => moves.push([cid, kids[i % kids.length], 'down']));
    for (const k of kids) {
      const kr = sortTable(state.tables[k], state.clubs).slice(0, PROMOTE_PER_CHILD).map(r => r.cid);
      kr.forEach(cid => moves.push([cid, lid, 'up']));
    }
  }
  for (const [cid, to, dir] of moves) {
    const from = state.clubs[cid].lid;
    state.leagues[from].clubs = arr(state.leagues[from].clubs).filter(x => x !== cid);
    state.leagues[to].clubs = [...arr(state.leagues[to].clubs), cid];
    state.clubs[cid].lid = to; state.clubs[cid].tier = state.leagues[to].tier;
    inbox(state, cid, dir === 'up' ? 'Promoted!' : 'Relegated', dir === 'up' ? `You've been promoted to the ${state.leagues[to].name}.` : `You've been relegated to the ${state.leagues[to].name}.`, now);
  }
  if (moves.length) news(state, `Going up: ${moves.filter(x => x[2] === 'up').map(x => state.clubs[x[0]].name).join(', ')}. Going down: ${moves.filter(x => x[2] === 'down').map(x => state.clubs[x[0]].name).join(', ')}.`, [], now);
  // Clubs: contracts, ageing, retirements, youth intake.
  for (const cid in state.clubs) clubSeasonEnd(state, cid, now, newId);
  state.meta.lastPos = lastPos;
  // Grow the world if the bottom division is nearly all managers.
  const waiting = Object.values(state.managers).filter(m => m.wait).length;
  const added = maybeAddLeague(state, now, waiting);
  if (added) news(state, `A new league opens: the ${state.leagues[added].name}, with 16 new clubs looking for managers.`, [], now);
  startSeason(state, season + 1, PRESEASON_DAYS, now);
  for (const cid in state.clubs) { if (aiRuns(state, cid)) aiYouth(state, cid, now); ensureSquad(state, cid, now, newId); }
  news(state, `Season ${season + 1} begins with ${PRESEASON_DAYS} preseason days, then 30 league match days and ${state.cup.rounds} cup rounds.`, [], now);
}

// ---------- Every few minutes: managers' requests, auctions, offers, friendlies ----------

export const ACTIONS = ['build', 'staff', 'renew', 'release', 'promote', 'yrelease', 'sign', 'scout', 'resign'];

// actions: [{ cid, aid, t, ...params, at }]
export function tick(state, now, actions = []) {
  const done = [], signs = [], replays = {};
  for (const a of actions.sort((x, y) => (x.at || 0) - (y.at || 0))) {
    done.push(a);
    const cid = a.cid;
    if (!state.clubs[cid] || !state.clubs[cid].mgr) continue;
    let err = null, ok = null;
    switch (a.t) {
      case 'build': err = startBuild(state, cid, a.what, +a.seats || 0, now); ok = a.what === 'stadium' ? `Work has started on ${(+a.seats).toLocaleString('en-US')} new seats.` : 'The upgrade work has started.'; break;
      case 'staff': err = hireStaff(state, cid, a.role, +a.lvl, now); ok = 'Your new member of staff has started.'; break;
      case 'renew': { const p = (state.squads[cid] || {})[a.pid]; err = renew(state, cid, a.pid, +a.w, +a.yrs, now); ok = p ? `${fullName(p)} has signed a new contract on ${money(+a.w)} a week.` : null; break; }
      case 'release': { const p = (state.squads[cid] || {})[a.pid]; err = releasePlayer(state, cid, a.pid, now); ok = p ? `${fullName(p)} has been released.` : null; break; }
      case 'promote': { const p = (state.youth[cid] || {})[a.pid]; err = promoteYouth(state, cid, a.pid, now); ok = p ? `${fullName(p)} has signed his first professional contract.` : null; break; }
      case 'yrelease': err = releaseYouth(state, cid, a.pid); break;
      case 'sign': signs.push({ cid, pid: a.pid, w: +a.w, yrs: +a.yrs, at: a.at || now }); continue;
      case 'scout': err = scoutReport(state, cid, a.pid, now); break;
      case 'resign': releaseClub(state, cid, now, 'resigned'); continue;
      default: err = 'Unknown request.';
    }
    if (err) inbox(state, cid, 'Request not carried out', err, now);
    else if (ok) inbox(state, cid, 'Done', ok, now);
  }
  for (const [r, err] of signFreeAgents(state, signs, now)) if (err) inbox(state, r.cid, 'Signing not completed', err, now);
  settleListings(state, now);
  processOffers(state, now);
  friendlies(state, now, replays);
  refreshOpenClubs(state);
  return { done, replays };
}

function scoutReport(state, cid, pid, now) {
  const pv = state.private[cid];
  const lim = scoutReportsPerDay(pv.staff.scout);
  if ((pv.scoutsToday || 0) >= lim) return `Your scout can write ${lim} reports a day. Try again tomorrow.`;
  let p = null;
  for (const sq of Object.values(state.squads)) if (sq[pid]) { p = sq[pid]; break; }
  if (!p) p = state.market.free[pid];
  const h = state.hidden.p[pid];
  if (!p || !h) return 'That player could not be found.';
  pv.scout = pv.scout || {};
  pv.scout[pid] = { r: potentialRange(h.pot, p.ovr, pv.staff.scout, p.age, cid + pid), at: now, n: fullName(p) };
  const ks = Object.keys(pv.scout).sort((a, b) => pv.scout[a].at - pv.scout[b].at);
  for (let i = 0; i < ks.length - 40; i++) delete pv.scout[ks[i]];
  pv.scoutsToday = (pv.scoutsToday || 0) + 1;
  inbox(state, cid, `Scout report: ${fullName(p)}`, `Your scout puts ${fullName(p)}'s potential at ${pv.scout[pid].r[0]} to ${pv.scout[pid].r[1]}.`, now);
  return null;
}

// Friendlies: an instant one is played at once (no injuries, cards or fitness costs); a live one joins the
// next day when both clubs are free, and plays out at 6:00 PM with everything else.
function friendlies(state, now, replays) {
  for (const [fid, f] of Object.entries(state.friendlies || {})) {
    if (!state.clubs[f.from] || !state.clubs[f.to]) { delete state.friendlies[fid]; continue; }
    if (f.st === 'pending' && now - f.at > 3 * DAY) { f.st = 'expired'; f.closed = now; continue; }
    if (['played', 'declined', 'expired', 'cancelled'].includes(f.st) && now - (f.closed || f.at) > 4 * DAY) { delete state.friendlies[fid]; continue; }
    if (f.st !== 'accepted') continue;
    if (f.mode === 'instant') {
      const h = teamSpec(state, f.from), a = teamSpec(state, f.to);
      const res = simulate({ home: h, away: a, seed: hash(`${state.meta.seed}:F:${fid}`), friendly: true, comp: 'F', ground: state.clubs[f.from].ground, attendance: 0 });
      const names = {};
      for (const sq of [h.players, a.players]) for (const p of Object.values(sq)) names[p.id] = fullName(p);
      replays[`F_${fid}`] = {
        ev: res.events.map(e => [realOffset(res.plen, e.p, e.s), e.c, e.t, e.k, e.side ?? -1, e.key ? 1 : 0, e.snd || '']),
        st: res.stats, rt: Object.fromEntries(Object.entries(res.players).map(([id, p]) => [id, [names[id] || '', p.side, p.r, p.min, p.g, p.a, p.start]])),
        ln: [h.plan, a.plan].map(pl => ({ f: pl.f, xi: pl.xi.map(id => names[id] || ''), bench: pl.bench.map(id => names[id] || '') })),
        hn: state.clubs[f.from].name, an: state.clubs[f.to].name, att: 0, ground: state.clubs[f.from].ground,
      };
      f.st = 'played'; f.res = res.score; f.fid = `F_${fid}`; f.closed = now;
      for (const c of [f.from, f.to]) inbox(state, c, 'Friendly played', `${state.clubs[f.from].name} ${res.score[0]}, ${state.clubs[f.to].name} ${res.score[1]}. The full commentary is on the Friendlies page.`, now);
    } else {
      const day = freeDayFor(state, f.from, f.to);
      if (day == null) { f.st = 'cancelled'; f.closed = now; for (const c of [f.from, f.to]) inbox(state, c, 'Friendly cancelled', 'There is no day left this season when both clubs are free.', now); continue; }
      f.st = 'scheduled'; f.season = state.meta.season; f.day = day;
      for (const c of [f.from, f.to]) inbox(state, c, 'Friendly arranged', `${state.clubs[f.from].name} v ${state.clubs[f.to].name} will be played live at 6:00 PM Eastern on ${dayLabel(state.calendar.days[day]).toLowerCase()}.`, now);
    }
  }
}
// The first day (today included, if lineups haven't locked) with no competitive match for either club.
export function freeDayFor(state, a, b) {
  const days = state.calendar.days, s = state.fixtures[`s${state.meta.season}`] || {};
  const start = state.schedule.idx + (state.schedule.busy ? 1 : 0);
  for (let i = start; i < days.length; i++) {
    const code = days[i];
    if (code[0] === 'L') continue;
    if (code[0] === 'C') {
      const r = +code.slice(1);
      if (r < state.cup.round) continue;
      const fx = s[`c${r}`];
      const alive = new Set(arr(state.cup.alive));
      if (r === state.cup.round && fx) { if (Object.values(fx).some(f => [f.h, f.a].includes(a) || [f.h, f.a].includes(b))) continue; }
      else if (r > state.cup.round && (alive.has(a) || alive.has(b) || arr(state.cup.byes).includes(a) || arr(state.cup.byes).includes(b))) continue;
    }
    const taken = Object.values(state.friendlies || {}).some(f => f.st === 'scheduled' && f.day === i && [f.from, f.to].some(c => c === a || c === b));
    if (!taken) return i;
  }
  return null;
}

// Clubs a manager may take over right now.
export function applyAiBids(state, bids, now) {
  for (const b of bids) if (!canBid(state, b.cid, b.lid, b.amount, now)) applyBid(state, b.cid, b.lid, b.amount);
}
export function openClubs(state) { return Object.keys(state.clubs).filter(c => state.clubs[c].open && !state.clubs[c].mgr); }
export { lowestTier };
