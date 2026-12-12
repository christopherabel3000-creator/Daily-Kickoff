// Match engine, adapted from Ninety Minutes. It plays a match minute by minute from the players'
// attributes, positions, fitness and tactics, carries out each side's pre-match orders, and writes a
// timed commentary line for nearly every minute. Nothing changes during a match except through orders.
//
// Every line has a period p and seconds s into that period. Periods: 0 before kickoff (s negative),
// 1 first half, 2 half-time, 3 second half, 4 break before extra time, 5 and 7 extra-time halves,
// 6 extra-time break, 8 break before penalties, 9 shootout, 10 after the final whistle.
import { rand, chance, pick, weighted, seed as seedRng, randInt } from './rng.js';
import { familiarity, roleScore, ratingAt, rollInjury } from './players.js';
import { FORMATIONS, reshape } from './tactics.js';
import * as C from './commentary.js';

export const BREAKS = { 2: 900, 4: 300, 6: 60, 8: 120 };

const UNIT_W = {
  GK: [0, 0, 0, 0], CB: [1, 0.15, 0, 0.05], RB: [0.7, 0.3, 0.3, 0.05], LB: [0.7, 0.3, 0.3, 0.05],
  RWB: [0.5, 0.4, 0.5, 0.1], LWB: [0.5, 0.4, 0.5, 0.1], DM: [0.7, 0.8, 0.1, 0.1], CM: [0.3, 1, 0.4, 0.2],
  RM: [0.25, 0.7, 0.8, 0.3], LM: [0.25, 0.7, 0.8, 0.3], AM: [0.1, 0.8, 1, 0.5],
  RW: [0.1, 0.4, 1, 0.6], LW: [0.1, 0.4, 1, 0.6], ST: [0.05, 0.2, 0.6, 1],
};
const BASE = [0, 0, 0, 0];
for (const r of FORMATIONS['4-4-2']) UNIT_W[r].forEach((v, i) => { BASE[i] += v; });
const S = {
  def: a => a.tac * 0.25 + a.mar * 0.25 + a.pos * 0.2 + a.hea * 0.1 + a.str * 0.1 + a.pac * 0.1,
  mid: a => a.pas * 0.35 + a.vis * 0.2 + a.wor * 0.2 + a.dri * 0.1 + a.sta * 0.05 + a.cmp * 0.1,
  att: a => a.dri * 0.3 + a.pas * 0.2 + a.vis * 0.15 + a.cro * 0.15 + a.pac * 0.2,
  fin: a => a.fin * 0.55 + a.cmp * 0.25 + a.pos * 0.2,
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ENG_PIVOT = 70, ENG_C = 0.5;
const eng = x => (x >= ENG_PIVOT ? x : ENG_PIVOT - (ENG_PIVOT - x) * ENG_C);
const PSTART = { 1: 0, 3: 45, 5: 90, 7: 105 };
const PLEN = { 1: 45, 3: 45, 5: 15, 7: 15 };

// ---------- Setup ----------

function makeTeam(m, spec, side) {
  const plan = spec.plan;
  const slots = FORMATIONS[plan.f];
  const t = {
    side, id: spec.id, name: spec.name, formation: plan.f, style: plan.style || 'balanced',
    on: slots.map((role, i) => ({ role, pid: plan.xi[i] || null })), bench: (plan.bench || []).filter(Boolean),
    orders: plan.orders || [], fired: [], auto: plan.auto || { inj: true },
    base: { ment: plan.ment ?? 2, press: plan.press ?? 1, tempo: plan.tempo ?? 1 },
    tac: { ment: plan.ment ?? 2, press: plan.press ?? 1, tempo: plan.tempo ?? 1 }, shift: null,
    cap: plan.cap || null, pk: plan.pk || null,
    subsLeft: 5, windowsLeft: 3, windowOpen: false, used: [], off: [],
    energy: {}, rating: {}, injured: new Set(), cantGoOn: new Set(), inj: {}, yellow: new Set(), sentOff: new Set(), banLen: {},
    goals: {}, assists: {}, xg: {}, xa: {}, minOn: {}, minOff: {}, started: new Set(),
    st: { shots: 0, on: 0, xg: 0, corners: 0, fouls: 0, yel: 0, red: 0, poss: 0, offside: 0, saves: 0 },
    recent: [], // per-minute possession and shots, for observations
    famF: 0.94 + 0.06 * (((spec.fam && spec.fam.f) ?? 50) * 0.5 + ((spec.fam && spec.fam.s) ?? 50) * 0.5) / 100,
    coachF: 0.985 + 0.0015 * (spec.coach ?? 5), med: spec.med ?? 3, physio: spec.physio ?? 5,
    units: null, pq: 0, fpac: 55,
  };
  for (const id of [...t.on.map(s => s.pid), ...t.bench]) if (id && m.P[id]) { t.energy[id] = m.P[id].cond ?? 100; t.rating[id] = 6.5; }
  for (const s of t.on) if (s.pid) { t.minOn[s.pid] = 0; t.started.add(s.pid); }
  return t;
}

export function simulate(opts) {
  const { home, away, knockout = false, friendly = false } = opts;
  seedRng(opts.seed || 1);
  const m = {
    P: { ...home.players, ...away.players }, knockout, friendly, comp: opts.comp || 'L', neutral: !!opts.neutral,
    ground: opts.ground, attendance: opts.attendance, roundName: opts.roundName,
    period: 1, pmin: 0, added: { 1: randInt(1, 4), 3: randInt(3, 7), 5: randInt(0, 2), 7: randInt(1, 3) }, score: [0, 0],
    events: [], cur: [], over: false, pens: null, quiet: 0, nextObs: randInt(8, 12), dirty: true, htScore: null, htStats: null, best: null,
    hidden: opts.hidden || null, et: false, recentT: [],
  };
  m.teams = [makeTeam(m, home, 0), makeTeam(m, away, 1)];
  // Before kickoff.
  const pre = C.preMatch(m);
  pre.forEach((t, i) => m.events.push({ p: 0, s: -40 * (pre.length - i) - 15, c: 'Pre-match', t, k: 'pre', side: null, key: i === 0 }));
  m.teams.forEach(t => computeUnits(m, t));
  m.cur.push({ k: 'ko', side: null, t: C.kickoff(m), key: true, snd: 'whistle' });
  for (const p of [1, 3, 5, 7]) {
    if (p === 5) {
      if (!(knockout && m.score[0] === m.score[1])) break;
      m.et = true;
      addBreak(m, 4, [[0, C.endNinety(m), 'whistle2']]);
    }
    if (p === 3 || p === 7) {
      // Orders set to happen at half-time, then the restart.
      m.period = p; m.pmin = 0;
      for (const t of m.teams) { t.windowOpen = false; checkOrders(m, t, true); }
      flushInto(m, p - 1, p === 3 ? 840 : 30);
      m.cur.push({ k: 'ko2', side: null, t: C.restart(m), key: true, snd: 'whistle' });
    }
    if (p === 5) { m.teams.forEach(t => { t.subsLeft++; t.windowsLeft++; }); m.period = 5; m.pmin = 0; m.cur.push({ k: 'ko2', side: null, t: C.restart(m), key: true, snd: 'whistle' }); }
    playPeriod(m, p);
    if (p === 1) halftime(m);
    if (p === 5) addBreak(m, 6, [[0, C.etHalf(m), 'whistle2']]);
  }
  if (knockout && m.score[0] === m.score[1]) shootout(m);
  finish(m);
  return result(m);
}

function addBreak(m, p, lines) {
  for (const [s, t, snd] of lines) m.events.push({ p, s, c: p === 2 ? 'HT' : 'Break', t, k: 'break', side: null, key: true, snd });
}

function playPeriod(m, p) {
  m.period = p;
  const len = PLEN[p], extra = m.added[p];
  for (let pm = 1; pm <= len + extra; pm++) {
    m.pmin = pm;
    for (const t of m.teams) t.windowOpen = false;
    minute(m, pm, len, extra);
    flushMinute(m, p, pm, len);
  }
  for (const t of m.teams) for (const s of t.on) if (s.pid) t.minOff[s.pid] = PSTART[p] + len;
}

function clockStr(p, pm, len) { const st = PSTART[p]; return pm <= len ? `${st + pm}'` : `${st + len}+${pm - len}'`; }
function clockMinute(m) { return PSTART[m.period] + Math.min(m.pmin, PLEN[m.period]); }

function ev(m, k, side, t, key = false, extra = {}) {
  m.cur.push({ k, side, t, key, ...extra });
  m.recentT.push(t); if (m.recentT.length > 30) m.recentT.shift();
}
// Call a line generator again if it repeats something said in the last few minutes.
function fresh(m, fn) {
  let t = fn();
  for (let i = 0; i < 4 && m.recentT.includes(t); i++) t = fn();
  return t;
}

// Give this minute's lines their seconds, keeping linked lines close together.
function flushMinute(m, p, pm, len) {
  const list = m.cur;
  m.cur = [];
  if (!list.length) return;
  const offs = [];
  let t = 2 + rand() * 9;
  for (let i = 0; i < list.length; i++) {
    if (i > 0) t += list[i].link ? 5 + rand() * 4 : 8 + rand() * 9;
    offs.push(t);
  }
  const last = offs[offs.length - 1];
  const k = last > 57 ? 55 / last : 1;
  list.forEach((e, i) => {
    const sec = Math.round((pm - 1) * 60 + offs[i] * k);
    const out = { p, s: sec, c: clockStr(p, pm, len), t: e.t, k: e.k, side: e.side ?? null, key: !!e.key, snd: e.snd || null };
    if (e.pid) { out.pid = e.pid; out.ast = e.ast; }
    m.events.push(out);
  });
}
function flushInto(m, p, s) {
  const list = m.cur;
  m.cur = [];
  list.forEach((e, i) => m.events.push({ p, s: s + i * 8, c: p === 2 ? 'HT' : 'Break', t: e.t, k: e.k, side: e.side ?? null, key: !!e.key, snd: e.snd || null }));
}

// ---------- Strength ----------

function cond(m, t, id) {
  const e = t.energy[id] ?? 100;
  const inj = t.injured.has(id) ? 0.7 : 1;
  const p = m.P[id];
  const mor = p && p.mor !== undefined ? 0.97 + 0.06 * p.mor / 100 : 1;
  return (0.72 + 0.28 * e / 100) * inj * mor;
}
const onPitch = t => t.on.filter(s => s.pid);

function computeUnits(m, t) {
  const u = [0, 0, 0, 0], ws = [0, 0, 0, 0];
  let gk = 25;
  for (const s of t.on) {
    if (!s.pid) continue;
    const p = m.P[s.pid];
    const f = familiarity(p, s.role) * cond(m, t, s.pid);
    if (s.role === 'GK') { gk = roleScore(p, 'GK') * f; continue; }
    const w = UNIT_W[s.role];
    u[0] += w[0] * S.def(p.a) * f; u[1] += w[1] * S.mid(p.a) * f; u[2] += w[2] * S.att(p.a) * f; u[3] += w[3] * S.fin(p.a) * f;
    for (let i = 0; i < 4; i++) ws[i] += w[i];
  }
  for (let i = 0; i < 4; i++) u[i] = ws[i] > 0 ? (u[i] / ws[i]) * Math.pow(ws[i] / BASE[i], 0.45) : 20;
  const tc = t.tac, ment = tc.ment - 2, press = tc.press - 1;
  u[2] *= 1 + 0.05 * ment; u[3] *= 1 + 0.04 * ment;
  u[0] *= 1 - 0.035 * ment + 0.01 * press;
  u[1] *= 1 + 0.01 * ment + 0.03 * press;
  const outf = onPitch(t).filter(s => s.role !== 'GK').map(s => m.P[s.pid].a);
  const avgA = f => (outf.length ? outf.reduce((x, a) => x + f(a), 0) / outf.length : 50);
  t.pq = clamp((avgA(a => (a.pas + a.vis + a.cmp) / 3) - 50) / 25, -1, 1);
  const fw = onPitch(t).filter(s => ['ST', 'RW', 'LW', 'AM'].includes(s.role)).map(s => m.P[s.pid].a.pac);
  t.fpac = fw.length ? fw.reduce((a, b) => a + b, 0) / fw.length : 55;
  const style = t.style;
  if (style === 'possession') u[1] *= 1 + 0.06 * t.pq;
  else if (style === 'counter') { u[0] *= 1.04; u[1] *= 0.95; }
  else if (style === 'direct') u[1] *= 0.985;
  else if (style === 'park') { u[0] *= 1.18; u[1] *= 0.95; u[2] *= 0.85; u[3] *= 0.92; }
  const o = m.teams[1 - t.side];
  if (o) {
    const oPress = (o.tac.press - 1) + (o.style === 'press' ? 1 : 0);
    if (oPress > 0 && style !== 'direct') u[1] *= 1 - 0.035 * oPress * (1 - clamp(0.5 + 0.5 * t.pq, -0.5, 1.2));
  }
  const home = !m.neutral && t.side === 0 ? 1.035 : 1;
  const k = home * t.famF * t.coachF;
  t.units = { def: eng(u[0]) * k, mid: eng(u[1]) * k, att: eng(u[2]) * k, fin: eng(u[3]) * k, gk: eng(gk) * home };
}

const STYLE_ATT = { balanced: 1, possession: 0.88, counter: 0.94, direct: 1.07, press: 1.04, park: 0.84 };

// ---------- A minute ----------

function minute(m, pm, len, extra) {
  const [A, B] = m.teams;
  for (const t of m.teams) drain(m, t);
  if (m.dirty || pm % 5 === 0) { computeUnits(m, A); computeUnits(m, B); m.dirty = false; }
  const ma = A.units.mid, mb = B.units.mid;
  const pA = Math.pow(ma, 2.2) / (Math.pow(ma, 2.2) + Math.pow(mb, 2.2));
  A.st.poss += pA; B.st.poss += 1 - pA;
  const before = m.cur.length;
  const shotsBefore = [A.st.shots, B.st.shots];
  if (m.restartBy != null) { if (chance(0.7)) ev(m, 'restart', m.restartBy, C.restartAfterGoal(m, m.teams[m.restartBy])); m.restartBy = null; }
  const press = (A.tac.press + B.tac.press) / 2 - 1;
  if (chance(0.21 * (1 + 0.2 * press))) foul(m, chance(pA) ? B : A);
  const tempo = (A.tac.tempo + B.tac.tempo) / 2 - 1;
  const mentA = A.tac.ment - 2, mentB = B.tac.ment - 2;
  if (chance(0.43 * (1 + 0.1 * tempo) * (1 + 0.04 * (mentA + mentB)))) {
    const homeF = m.neutral ? 1 : 1.12;
    const wA = pA * (1 + 0.08 * mentA) * homeF * (STYLE_ATT[A.style] || 1), wB = (1 - pA) * (1 + 0.08 * mentB) * (STYLE_ATT[B.style] || 1);
    const att = rand() < wA / (wA + wB) ? A : B;
    attack(m, att, m.teams[1 - att.side]);
  }
  if (!m.friendly) for (const t of m.teams) for (const s of onPitch(t)) {
    if (t.injured.has(s.pid)) continue;
    const p = m.P[s.pid];
    const prone = (m.hidden && m.hidden[s.pid] && m.hidden[s.pid].prone) || 1;
    if (chance(0.00021 * prone * (1 - Math.min(0.4, t.med * 0.012)) * (1 + Math.max(0, 75 - t.energy[s.pid]) / 25))) injury(m, t, s, p);
  }
  for (const t of m.teams) { checkOrders(m, t, false); autoInjury(m, t); }
  A.recent.push([pA, A.st.shots - shotsBefore[0]]); B.recent.push([1 - pA, B.st.shots - shotsBefore[1]]);
  if (A.recent.length > 10) { A.recent.shift(); B.recent.shift(); }
  const happened = m.cur.length > before;
  const cm = clockMinute(m);
  if ([15, 30, 60, 75].includes(cm) && pm <= len) ev(m, 'stat', null, C.statLine(m, cm));
  else if (!happened && cm >= m.nextObs && pm <= len) { observe(m); m.nextObs = cm + randInt(8, 13); }
  else if (!happened) {
    if (chance(0.8)) quietLine(m, pA);
  } else if (chance(0.04)) { const c = fresh(m, () => C.crowd(m)); if (!m.recentT.includes(c)) ev(m, 'crowd', null, c); }
  if (pm === len && extra > 0) ev(m, 'added', null, C.added(extra));
}

function quietLine(m, pA) {
  const t = chance(pA) ? m.teams[0] : m.teams[1];
  const ps = onPitch(t).filter(s => s.role !== 'GK');
  if (ps.length < 2) return;
  const r = rand();
  if (r < 0.08) { const gk = onPitch(t).find(s => s.role === 'GK'); if (gk) return ev(m, 'flavour', t.side, fresh(m, () => C.keeperFlavour(m, t, gk.pid))); }
  if (r < 0.14 && (t.style === 'press' || t.tac.press === 2)) { const a = weighted(ps, s => UNIT_W[s.role][2] + 0.2); return ev(m, 'flavour', t.side, fresh(m, () => C.pressFlavour(m, t, a.pid))); }
  if (r < 0.17) { const c = fresh(m, () => C.crowd(m)); if (!m.recentT.includes(c)) return ev(m, 'crowd', null, c); }
  const a = weighted(ps, s => UNIT_W[s.role][1] + 0.1), b = weighted(ps.filter(s => s !== a), s => UNIT_W[s.role][2] + 0.1);
  ev(m, 'flavour', t.side, fresh(m, () => C.flavour(m, t, a.pid, b && b.pid)));
}

function observe(m) {
  const [A, B] = m.teams;
  const poss = A.recent.reduce((s, x) => s + x[0], 0) / Math.max(1, A.recent.length);
  const shA = A.recent.reduce((s, x) => s + x[1], 0), shB = B.recent.reduce((s, x) => s + x[1], 0);
  const cm = clockMinute(m);
  const tiredSide = m.teams.find(t => cm >= 65 && avgEnergy(t) < 58);
  let t = null, kind = 'even';
  if (tiredSide && chance(0.5)) { t = tiredSide; kind = 'tired'; }
  else if (shA >= shB + 3 || shB >= shA + 3) { t = shA > shB ? A : B; kind = 'pressure'; }
  else if (poss > 0.58 || poss < 0.42) { t = poss > 0.5 ? A : B; kind = 'midfield'; }
  else {
    const styled = m.teams.filter(x => ['counter', 'press', 'direct', 'park'].includes(x.style));
    if (styled.length && chance(0.6)) { t = pick(styled); kind = t.style; }
  }
  ev(m, 'obs', t ? t.side : null, fresh(m, () => C.observation(m, t || A, kind)));
}
const avgEnergy = t => { const ids = onPitch(t).map(s => s.pid); return ids.length ? ids.reduce((s, id) => s + t.energy[id], 0) / ids.length : 100; };

function drain(m, t) {
  const o = m.teams[1 - t.side];
  for (const s of t.on) {
    if (!s.pid) continue;
    const a = m.P[s.pid].a;
    const pressF = (1 + 0.25 * (t.tac.press - 1)) * (t.style === 'press' ? 1.15 : 1) * (o.style === 'possession' ? 1.05 : 1);
    const roleF = s.role === 'GK' ? 0.3 : 1;
    const loss = (0.3 + 0.1 * a.wor / 100) * pressF * roleF * (1.3 - 0.65 * a.sta / 100);
    t.energy[s.pid] = Math.max(15, t.energy[s.pid] - loss);
  }
}

// ---------- Half-time and the end ----------

function halftime(m) {
  const [A, B] = m.teams;
  m.htScore = m.score.slice();
  m.htStats = [{ ...A.st }, { ...B.st }];
  for (const t of m.teams) for (const id in t.energy) t.energy[id] = Math.min(100, t.energy[id] + 6);
  let best = null, bs = -1;
  for (const t of m.teams) for (const id in t.rating) if (t.started.has(id) && t.rating[id] > bs) { bs = t.rating[id]; best = id; }
  m.best = bs > 6.9 ? best : null;
  m.events.push({ p: 2, s: 0, c: 'HT', t: C.halftime(m), k: 'ht', side: null, key: true, snd: 'whistle2' });
  m.events.push({ p: 2, s: 50, c: 'HT', t: C.htStats(m), k: 'htshow', side: null, key: false });
  C.pundit(m, m.best).forEach((t, i) => m.events.push({ p: 2, s: 140 + i * 35, c: 'HT', t, k: 'htshow', side: null, key: false }));
  m.events.push({ p: 2, s: 860, c: 'HT', t: pick([`The teams are making their way back out.`, `Here come the players for the second half.`]), k: 'htshow', side: null, key: false });
}

function finish(m) {
  m.over = true;
  const res = m.pens ? (m.pens.winner === 0 ? 1 : -1) : m.score[0] - m.score[1];
  for (const t of m.teams) {
    const r = t.side === 0 ? res : -res;
    for (const id in t.rating) if (played(t, id)) t.rating[id] = clamp(t.rating[id] + (r > 0 ? 0.3 : r < 0 ? -0.3 : 0), 3, 10);
  }
  let best = null, bs = -1;
  for (const t of m.teams) for (const id in t.rating) if (played(t, id)) {
    const v = t.rating[id] + (t.goals[id] || 0) * 0.05;
    if (v > bs) { bs = v; best = id; }
  }
  m.motm = best;
  const tot = m.teams[0].st.poss + m.teams[1].st.poss || 1;
  m.teams[0].st.possPct = Math.round(100 * m.teams[0].st.poss / tot); m.teams[1].st.possPct = 100 - m.teams[0].st.possPct;
  if (!m.pens) m.events.push({ p: 10, s: 0, c: 'FT', t: C.fulltime(m), k: 'ft', side: null, key: true, snd: 'whistle3' });
  if (best) m.events.push({ p: 10, s: 25, c: 'FT', t: C.motm(m, best), k: 'motm', side: null, key: true });
  m.events.push({ p: 10, s: 45, c: 'FT', t: C.ftWrap(m), k: 'wrap', side: null, key: false });
}
const played = (t, id) => t.on.some(s => s.pid === id) || t.off.includes(id);

// ---------- Events ----------

const rate = (t, id, d) => { if (id && t.rating[id] !== undefined) t.rating[id] = clamp(t.rating[id] + d, 3, 10); };

function foul(m, D) {
  const A = m.teams[1 - D.side];
  const fouler = weighted(onPitch(D), s => (s.role === 'GK' ? 0.05 : 1) * (0.5 + m.P[s.pid].a.tac / 100) * (UNIT_W[s.role][0] + 0.3));
  const victim = weighted(onPitch(A), s => (s.role === 'GK' ? 0.02 : 1) * (0.4 + m.P[s.pid].a.dri / 100));
  if (!fouler || !victim) return;
  D.st.fouls++;
  rate(D, fouler.pid, -0.05);
  const red = chance(0.002);
  const yellow = !red && chance(0.1 * (1 + 0.15 * (D.tac.press - 1)));
  const dangerous = chance(0.08);
  const fid = fouler.pid, vid = victim.pid;
  if (red || (yellow && D.yellow.has(fid))) {
    const second = !red;
    D.st.red++; if (second) D.st.yel++;
    D.banLen[fid] = second ? 1 : 3;
    rate(D, fid, -1.5);
    sendOff(m, D, fid);
    ev(m, 'red', D.side, second ? C.secondYellow(m, D, fid) : C.red(m, D, fid, A, vid), true, { snd: 'card' });
    ev(m, 'react', D.side, C.cardReaction(m, D), false, { link: true });
  } else if (yellow) {
    D.yellow.add(fid); D.st.yel++;
    rate(D, fid, -0.4);
    ev(m, 'yellow', D.side, C.yellow(m, D, fid, A, vid), true, { snd: 'card' });
  } else if (dangerous || chance(0.5)) ev(m, 'foul', D.side, C.foul(m, D, fid, A, vid, dangerous));
  if (dangerous && !m.over) setPiece(m, A, D, 'freekick');
}

function sendOff(m, t, id) {
  t.sentOff.add(id);
  const s = t.on.find(x => x.pid === id);
  if (s) { s.pid = null; t.off.push(id); t.minOff[id] = clockMinute(m); }
  if (s && s.role === 'GK') {
    const out = onPitch(t).filter(x => x.role !== 'GK');
    const sub = t.bench.find(id => m.P[id] && m.P[id].pos === 'GK');
    if (sub && canSub(t, false) && out.length) {
      // Bring on the reserve keeper for the most attacking outfield player.
      const victim = out.sort((a, b) => UNIT_W[b.role][2] - UNIT_W[a.role][2])[0];
      const vrole = victim.role, vid = victim.pid;
      makeSub(m, t, vid, sub, 'GK', false);
      s.role = vrole;
      ev(m, 'sub', t.side, C.autoSub(m, t, vid, sub, 'GK'), true, { snd: 'sub', link: true });
    } else {
      const keeper = out.sort((a, b) => m.P[b.pid].a.han - m.P[a.pid].a.han)[0];
      if (keeper) { const r = keeper.role; keeper.role = 'GK'; s.role = r; }
    }
  }
  m.dirty = true;
}

function injury(m, t, s, p) {
  const roll = rollInjury(t.med, t.physio);
  t.inj[s.pid] = roll;
  ev(m, 'injury', t.side, C.injury(m, t, s.pid), true, { snd: 'whistle' });
  if (roll.d >= 3) {
    t.injured.add(s.pid); t.cantGoOn.add(s.pid);
    t.energy[s.pid] = Math.min(t.energy[s.pid], 40);
    ev(m, 'injury2', t.side, C.injuryOff(m, t, s.pid), false, { link: true });
  } else {
    t.energy[s.pid] = Math.max(15, t.energy[s.pid] - 8);
    ev(m, 'injury2', t.side, C.injuryOn(m, t, s.pid), false, { link: true });
  }
  m.dirty = true;
}

function chooseType(m, A, D) {
  const wide = onPitch(A).filter(s => ['RM', 'LM', 'RW', 'LW', 'RWB', 'LWB', 'RB', 'LB'].includes(s.role));
  const mids = onPitch(A).filter(s => ['CM', 'AM', 'DM'].includes(s.role));
  const avg = (arr, k) => (arr.length ? arr.reduce((x, s) => x + m.P[s.pid].a[k], 0) / arr.length : 30);
  const crossW = (0.5 + wide.length * 0.18) * (avg(wide, 'cro') / 60);
  const throughW = 0.8 * (avg(mids, 'vis') / 60) * (D.style === 'press' ? 1.15 : 1);
  const dribbleW = 0.7 * (avg(wide.concat(mids), 'dri') / 60);
  const longW = 0.45 * (1 + 0.2 * (A.tac.ment - 2));
  const cutW = 0.35 * (wide.length ? 1 : 0.3);
  const SM = { possession: { through: 1.15, dribble: 1.1, long: 0.6, cross: 0.9, cutback: 1.15, longball: 0.3 }, counter: { through: 1.35, dribble: 1.1, cross: 0.8, longball: 1.5 }, direct: { longball: 4, cross: 1.15, through: 0.85, dribble: 0.85, cutback: 0.8 }, press: { through: 1.1, cutback: 1.1, longball: 0.8 }, park: { longball: 2, long: 1.2, through: 0.9 } }[A.style] || {};
  const types = [['cross', crossW * (SM.cross || 1)], ['through', throughW * (SM.through || 1)], ['dribble', dribbleW * (SM.dribble || 1)], ['long', longW * (SM.long || 1)], ['cutback', cutW * (SM.cutback || 1)], ['longball', 0.22 * (SM.longball || 1)]];
  return weighted(types, x => x[1])[0];
}
const SHOOT_W = { ST: 2.2, AM: 1.5, RW: 1.5, LW: 1.5, RM: 0.8, LM: 0.8, CM: 0.75, DM: 0.35, RB: 0.25, LB: 0.25, RWB: 0.4, LWB: 0.4, CB: 0.15, GK: 0 };
const HEAD_W = { ST: 3, AM: 0.8, RW: 0.7, LW: 0.7, RM: 0.5, LM: 0.5, CM: 0.6, DM: 0.4, RB: 0.2, LB: 0.2, RWB: 0.3, LWB: 0.3, CB: 0.6, GK: 0 };
const BASE_XG = { cross: 0.072, through: 0.2, dribble: 0.11, long: 0.03, cutback: 0.16, corner: 0.05, freekick: 0.05, header: 0.072, pen: 0.78, knock: 0.085 };

function attack(m, A, D) {
  if (!onPitch(A).length || !onPitch(D).length) return;
  const ratio = A.units.att / Math.max(10, D.units.def);
  const pShot = clamp(0.5 * Math.pow(ratio, 0.8), 0.15, 0.8);
  if (!chance(pShot)) {
    if (chance(0.2)) return setPiece(m, A, D, 'corner');
    const stopper = weighted(onPitch(D), s => UNIT_W[s.role][0] + 0.05);
    rate(D, stopper.pid, 0.05);
    if (chance(0.6)) ev(m, 'move', A.side, C.breakdown(m, A, D, stopper.pid));
    if (chance(0.025)) { A.st.offside++; const o = weighted(onPitch(A), s => SHOOT_W[s.role] + 0.1); ev(m, 'offside', A.side, C.offside(m, A, o.pid)); }
    return;
  }
  let type = chooseType(m, A, D);
  const out = onPitch(A).filter(s => s.role !== 'GK');
  if (!out.length) return;
  let knock = null, overTop = false;
  if (type === 'longball') {
    const target = out.filter(s => s.role === 'ST').sort((a, b) => (m.P[b.pid].a.hea + m.P[b.pid].a.str) - (m.P[a.pid].a.hea + m.P[a.pid].a.str))[0];
    if (target && (m.P[target.pid].a.hea + m.P[target.pid].a.str) / 2 > 55) knock = target;
    else { type = 'through'; overTop = true; }
  }
  const creator = knock || weighted(out, s => {
    const a = m.P[s.pid].a;
    const k = type === 'cross' || type === 'cutback' ? a.cro : type === 'dribble' ? a.dri : a.pas * 0.6 + a.vis * 0.4;
    const wideRole = ['RM', 'LM', 'RW', 'LW', 'RWB', 'LWB', 'RB', 'LB'].includes(s.role);
    const roleW = type === 'cross' || type === 'cutback' ? (wideRole ? 1.5 : 0.25) : type === 'dribble' ? UNIT_W[s.role][2] + 0.1 : UNIT_W[s.role][1] + UNIT_W[s.role][2] * 0.5;
    return roleW * Math.pow(k / 50, 2);
  });
  const header = type === 'cross' && chance(0.6);
  let shooter = type === 'dribble' || type === 'long' ? creator : weighted(out.filter(s => s !== creator).concat(out.length === 1 ? [creator] : []), s => {
    const a = m.P[s.pid].a;
    const pace = overTop ? Math.pow(a.pac / 55, 1.5) : 1;
    return (header ? HEAD_W[s.role] * Math.pow(a.hea / 50, 1.3) : SHOOT_W[s.role] * Math.pow(a.fin / 50, 1.3)) * pace;
  });
  if (type === 'long') shooter = weighted(out, s => (UNIT_W[s.role][1] + 0.3) * Math.pow(m.P[s.pid].a.fin / 50, 2));
  if (!shooter || !creator) return;
  const defn = weighted(onPitch(D).filter(s => s.role !== 'GK').concat(onPitch(D).length === 1 ? onPitch(D) : []), s => UNIT_W[s.role][0] + 0.05);
  if (chance(0.55)) ev(m, 'build', A.side, C.buildUp(m, A, creator.pid, knock ? 'knock' : type));
  if ((type === 'dribble' || type === 'through') && chance(0.03)) {
    D.st.fouls++;
    const dg = chance(0.06), yel = !dg && chance(0.35);
    ev(m, 'penwon', A.side, C.penaltyAwarded(m, A, shooter.pid, D, defn.pid), true, { snd: 'whistle', link: true });
    if (dg && defn.pid) { const did = defn.pid; D.st.red++; D.banLen[did] = 1; sendOff(m, D, did); ev(m, 'red', D.side, C.dogso(m, D, did), true, { snd: 'card', link: true }); }
    if (yel && defn.pid) {
      const did = defn.pid;
      if (D.yellow.has(did)) { D.st.red++; D.banLen[did] = 1; sendOff(m, D, did); ev(m, 'red', D.side, C.secondYellow(m, D, did), true, { snd: 'card', link: true }); }
      else { D.yellow.add(did); D.st.yel++; ev(m, 'yellow', D.side, C.yellowPen(m, D, did), true, { snd: 'card', link: true }); }
    }
    const taker = penTaker(m, A);
    ev(m, 'pen', A.side, C.penaltyStep(m, A, taker.pid), false, { link: true });
    return shot(m, A, D, taker, null, 'pen', defn);
  }
  if (knock) return shot(m, A, D, shooter, knock, 'knock', defn);
  if (overTop) return shot(m, A, D, shooter, creator === shooter ? null : creator, 'through', defn, 0.8);
  shot(m, A, D, shooter, creator === shooter ? null : creator, header ? 'header' : type, defn);
}

function penTaker(m, t) {
  const out = onPitch(t).filter(x => x.role !== 'GK');
  const s = t.pk && out.find(x => x.pid === t.pk);
  if (s) return s;
  return out.slice().sort((a, b) => (m.P[b.pid].a.fin + m.P[b.pid].a.cmp) - (m.P[a.pid].a.fin + m.P[a.pid].a.cmp))[0];
}

function setPiece(m, A, D, kind) {
  if (kind === 'corner') A.st.corners++;
  const out = onPitch(A).filter(s => s.role !== 'GK');
  if (!out.length) return;
  if (kind === 'freekick' && chance(0.3)) {
    const taker = out.slice().sort((a, b) => (m.P[b.pid].a.fin + m.P[b.pid].a.cro) - (m.P[a.pid].a.fin + m.P[a.pid].a.cro))[0];
    ev(m, 'fk', A.side, C.freekickLineUp(m, A, taker.pid), false, { link: true });
    return shot(m, A, D, taker, null, 'freekick', null);
  }
  const taker = out.slice().sort((a, b) => m.P[b.pid].a.cro - m.P[a.pid].a.cro)[0];
  ev(m, kind === 'corner' ? 'corner' : 'fk', A.side, kind === 'corner' ? C.corner(m, A, taker.pid) : C.freekickCross(m, A, taker.pid), false, { link: kind !== 'corner' });
  const best6 = (t, f) => { const v = onPitch(t).filter(x => x.role !== 'GK').map(x => f(m.P[x.pid].a)).sort((a, b) => b - a).slice(0, 6); return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length) * 0.6 + 8; };
  const airF = a => a.hea * 0.6 + a.str * 0.4;
  const air = best6(A, airF) * (0.9 + 0.2 * m.P[taker.pid].a.cro / 100), dair = best6(D, airF);
  if (!chance(0.33 * (air / Math.max(10, dair)))) {
    if (chance(0.6)) ev(m, 'clear', D.side, C.cleared(m, D, weighted(onPitch(D), s => m.P[s.pid].a.hea).pid), false, { link: true });
    return;
  }
  const others = out.filter(s => s.pid !== taker.pid);
  const hd = weighted(others, s => ({ CB: 1.6, ST: 2 }[s.role] || 0.5) * Math.pow(airF(m.P[s.pid].a) / 50, 2));
  if (!hd) return;
  const defn = weighted(onPitch(D).filter(s => s.role !== 'GK'), s => UNIT_W[s.role][0] + 0.05);
  shot(m, A, D, hd, taker, 'corner', defn);
}

function shot(m, A, D, shooterSlot, creatorSlot, type, defSlot, mul = 1) {
  const sid = shooterSlot.pid, sp = m.P[sid], cf = cond(m, A, sid);
  const isHeader = type === 'header' || type === 'corner';
  const skill = (isHeader ? sp.a.hea * 0.6 + sp.a.str * 0.2 + sp.a.pos * 0.2 : sp.a.fin * 0.6 + sp.a.cmp * 0.25 + (type === 'dribble' ? sp.a.dri : sp.a.pos) * 0.15) * cf;
  let defSkill = 50;
  if (defSlot && defSlot.pid) {
    const d = m.P[defSlot.pid].a, dc = cond(m, D, defSlot.pid);
    defSkill = (isHeader ? d.hea * 0.5 + d.str * 0.2 + d.mar * 0.3 : d.mar * 0.4 + d.tac * 0.3 + d.pos * 0.3) * dc;
  }
  let xg = BASE_XG[type] * mul;
  const skillF = type === 'pen' ? 1 : Math.exp((eng(skill) - eng(defSkill)) / 55);
  xg *= skillF;
  if (type !== 'pen') {
    if (creatorSlot && creatorSlot.pid) xg *= 0.85 + 0.3 * m.P[creatorSlot.pid].a[type === 'cross' || type === 'corner' || type === 'header' ? 'cro' : 'pas'] / 100;
  } else xg *= 0.9 + 0.2 * (sp.a.fin + sp.a.cmp) / 200;
  xg *= 1 - 0.04 * (A.tac.tempo - 1);
  if (A.style === 'possession') xg *= 1.04;
  else if (A.style === 'counter' && (type === 'through' || type === 'dribble')) xg *= (1 + 0.07 * (D.tac.ment - 2)) * (0.9 + 0.2 * A.fpac / 100) * (D.style === 'park' ? 0.9 : D.style === 'possession' ? 1.1 : 1);
  else if (A.style === 'direct' && (type === 'knock' || mul === 0.8)) xg *= 1.15;
  if (D.style === 'press' && type === 'through') xg *= 1.12;
  if (D.style === 'park') xg *= 0.9;
  xg = clamp(xg, 0.01, 0.85);
  const xgShown = clamp(xg / skillF, 0.01, 0.95);
  A.st.shots++; A.st.xg += xgShown;
  A.xg[sid] = (A.xg[sid] || 0) + xgShown;
  if (creatorSlot && creatorSlot.pid && creatorSlot.pid !== sid) A.xa[creatorSlot.pid] = (A.xa[creatorSlot.pid] || 0) + xgShown;
  const gkSlot = onPitch(D).find(s => s.role === 'GK');
  const big = xg >= 0.22;
  const ctx = { A, D, sid, cid: creatorSlot ? creatorSlot.pid : null, did: defSlot ? defSlot.pid : null, gid: gkSlot ? gkSlot.pid : null, type, big };
  const blocked = type !== 'pen' && type !== 'freekick' && chance((isHeader ? 0.08 : 0.2) * Math.sqrt(D.units.def / Math.max(10, A.units.att)));
  if (blocked && ctx.did) {
    rate(D, ctx.did, 0.1);
    ev(m, 'block', A.side, C.blocked(m, ctx), big, { snd: big ? 'ooh' : null, link: true });
    if (chance(0.35)) setPiece(m, A, D, 'corner');
    return;
  }
  const onT = clamp(0.3 + xg * 0.8 + (eng(skill) - 60) / 250, 0.18, 0.9);
  if (!chance(onT)) {
    rate(A, sid, big ? -0.25 : -0.03);
    ctx.post = chance(big ? 0.12 : 0.05);
    ev(m, 'miss', A.side, C.miss(m, ctx), big || ctx.post, { snd: big || ctx.post ? 'ooh' : null, link: true });
    if (big && chance(0.5)) ev(m, 'react', A.side, C.missReaction(m, A, sid), false, { link: true });
    return;
  }
  A.st.on++;
  const gkMod = 1.22 * Math.exp((58 - D.units.gk) / 70);
  const pGoal = clamp(xg / onT * gkMod, 0.02, 0.96);
  if (chance(pGoal)) return goal(m, ctx);
  D.st.saves++;
  rate(D, ctx.gid, big ? 0.4 : 0.15);
  rate(A, sid, 0.05);
  ev(m, 'save', A.side, C.save(m, ctx), big || type === 'pen', { snd: big || type === 'pen' ? 'ooh' : null, link: true });
  if (chance(0.3)) setPiece(m, A, D, 'corner');
}

function goal(m, ctx) {
  const { A, D, sid, cid } = ctx;
  m.score[A.side]++;
  A.goals[sid] = (A.goals[sid] || 0) + 1;
  const assist = cid && chance(0.95) ? cid : null;
  if (assist) A.assists[assist] = (A.assists[assist] || 0) + 1;
  rate(A, sid, 1.0); rate(A, assist, 0.6);
  for (const s of onPitch(D)) rate(D, s.pid, s.role === 'GK' ? -0.35 : UNIT_W[s.role][0] > 0.5 ? -0.15 : -0.05);
  ev(m, 'goal', A.side, C.goal(m, { ...ctx, cid: assist }), true, { snd: 'goal', link: true, pid: sid, ast: assist || null });
  ev(m, 'react', A.side, C.goalReaction(m, { ...ctx, cid: assist }), false, { link: true });
  if (chance(0.6)) ev(m, 'react', A.side, C.goalAnalysis(m, ctx), false, { link: true });
  m.restartBy = D.side;
  m.dirty = true;
}

// ---------- Orders and substitutions ----------

function scoreOk(sc, by, diff) {
  by = by || 1;
  switch (sc) {
    case 'trail': return diff <= -by;
    case 'lead': return diff >= by;
    case 'level': return diff === 0;
    case 'notwin': return diff <= 0;
    case 'notlose': return diff >= 0;
    default: return true;
  }
}
function findTired(t, who, at) {
  const cands = onPitch(t).filter(s => s.role !== 'GK' || who !== 'any').filter(s => (who === 'any' || s.pid === who) && t.energy[s.pid] < at);
  cands.sort((a, b) => t.energy[a.pid] - t.energy[b.pid]);
  return cands[0] ? cands[0].pid : null;
}
function findInjured(t, who) {
  const s = onPitch(t).find(s => t.injured.has(s.pid) && (who === 'any' || s.pid === who));
  return s ? s.pid : null;
}
function bestSubFor(m, t, role) {
  let best = null, bs = -1;
  for (const id of t.bench) {
    const p = m.P[id];
    if (!p) continue;
    if ((role === 'GK') !== (p.pos === 'GK') && t.bench.some(x => (role === 'GK') === (m.P[x].pos === 'GK'))) continue;
    const r = ratingAt(p, role) * (0.8 + 0.2 * (t.energy[id] ?? 100) / 100);
    if (r > bs) { bs = r; best = id; }
  }
  return best;
}
function canSub(t, atBreak) { return t.subsLeft > 0 && (atBreak || t.windowsLeft > 0 || t.windowOpen); }
function makeSub(m, t, off, on, role, atBreak) {
  const slot = t.on.find(s => s.pid === off);
  if (!slot) return null;
  slot.pid = on;
  if (role) slot.role = role;
  const cm = m.period === 2 || atBreak ? PSTART[m.period] : clockMinute(m);
  t.minOff[off] = cm; t.minOn[on] = cm;
  t.bench = t.bench.filter(x => x !== on);
  t.off.push(off); t.used.push(on);
  t.subsLeft--;
  if (!atBreak && !t.windowOpen) { t.windowsLeft--; t.windowOpen = true; }
  t.cantGoOn.delete(off);
  m.dirty = true;
  return { off, on, role: slot.role };
}
function checkOrders(m, t, atBreak) {
  const cm = atBreak ? PSTART[m.period] : clockMinute(m);
  const o2 = m.teams[1 - t.side];
  const diff = m.score[t.side] - m.score[o2.side];
  for (let i = 0; i < t.orders.length; i++) {
    if (t.fired[i]) continue;
    const o = t.orders[i], w = o.w || {}, d = o.d || {};
    if (cm < (w.min || 0)) continue;
    if (!scoreOk(w.sc, w.by, diff)) continue;
    if (w.red === 'us' && !t.sentOff.size) continue;
    if (w.red === 'them' && !o2.sentOff.size) continue;
    let tired = null, inj = null;
    if (w.tired) { tired = findTired(t, w.tired, w.tiredAt || 60); if (!tired) continue; }
    if (w.inj) { inj = findInjured(t, w.inj); if (!inj) continue; }
    t.fired[i] = true;
    const acts = [];
    if (d.off && canSub(t, atBreak)) {
      let off = d.off === 'tired' ? (tired || findTired(t, 'any', 101)) : d.off === 'inj' ? (inj || findInjured(t, 'any')) : d.off;
      const slot = off && t.on.find(s => s.pid === off);
      if (slot) {
        let on = d.on && d.on !== 'best' && t.bench.includes(d.on) ? d.on : bestSubFor(m, t, slot.role);
        if (on) { const r = makeSub(m, t, off, on, slot.role, atBreak); if (r) acts.push({ sub: r }); }
      }
    }
    if (d.f && d.f !== t.formation && FORMATIONS[d.f]) {
      const ids = reshape(m.P, t.on.map(s => s.pid), d.f);
      t.on = FORMATIONS[d.f].map((role, k) => ({ role, pid: ids[k] || null }));
      t.formation = d.f;
      const sub = acts.find(a => a.sub);
      if (sub) { const s2 = t.on.find(s => s.pid === sub.sub.on); if (s2) sub.sub.role = s2.role; }
      acts.push({ f: d.f });
    }
    if (d.st) { shift(t, d.st); acts.push({ st: d.st }); }
    if (acts.length) ev(m, 'order', t.side, C.orderLine(m, t, acts), true, { snd: acts.some(a => a.sub) ? 'sub' : null });
    m.dirty = true;
  }
}
function shift(t, st) {
  t.shift = st;
  if (st === 'attack') { t.tac.ment = Math.min(4, Math.max(t.base.ment, 2) + 2); t.tac.tempo = 2; }
  else if (st === 'hold') { t.tac.ment = Math.min(t.base.ment, 1); t.tac.tempo = 0; }
  else if (st === 'slow') { t.tac.tempo = 0; t.tac.press = 0; }
  else { t.tac = { ...t.base }; t.shift = null; }
}
// The assistant replaces a player who can't carry on (unless an order already did).
function autoInjury(m, t) {
  for (const id of [...t.cantGoOn]) {
    const slot = t.on.find(s => s.pid === id);
    if (!slot) { t.cantGoOn.delete(id); continue; }
    const on = t.auto.inj !== false && canSub(t, false) ? bestSubFor(m, t, slot.role) : null;
    if (on) { const role = slot.role; makeSub(m, t, id, on, role, false); ev(m, 'sub', t.side, C.autoSub(m, t, id, on, role), true, { snd: 'sub', link: true }); }
    else {
      slot.pid = null; t.off.push(id); t.minOff[id] = clockMinute(m); t.cantGoOn.delete(id); m.dirty = true;
      ev(m, 'short', t.side, C.noSubs(m, t), true, { link: true });
    }
  }
}

// ---------- Penalty shootout ----------

function shootout(m) {
  addBreak(m, 8, [[0, C.toPens(m), 'whistle2']]);
  const order = t => {
    const o = onPitch(t).slice().sort((a, b) => (m.P[b.pid].a.fin + m.P[b.pid].a.cmp) - (m.P[a.pid].a.fin + m.P[a.pid].a.cmp)).map(s => s.pid);
    return t.pk && o.includes(t.pk) ? [t.pk, ...o.filter(x => x !== t.pk)] : o;
  };
  const ps = { score: [0, 0], taken: [0, 0], order: [order(m.teams[0]), order(m.teams[1])] };
  let side = 0, n = 0;
  while (n < 60) {
    const t = m.teams[side], o = m.teams[1 - side];
    const ord = ps.order[side];
    const taker = ord[ps.taken[side] % ord.length];
    const gk = onPitch(o).find(s => s.role === 'GK');
    const a = m.P[taker].a;
    const gkScore = gk ? roleScore(m.P[gk.pid], 'GK') : 30;
    const pScore = clamp(0.76 + (a.fin + a.cmp - 120) / 400 - (gkScore - 60) / 300 - (ps.taken[side] >= 5 ? 0.02 : 0), 0.5, 0.92);
    const scored = chance(pScore);
    ps.taken[side]++;
    if (scored) ps.score[side]++;
    m.events.push({ p: 9, s: 20 + n * 40, c: 'Pens', t: C.shootoutKick(m, t, taker, gk && gk.pid, scored, ps.score.slice()), k: 'shootout', side, key: true, snd: scored ? 'goal' : 'ooh' });
    n++;
    side = 1 - side;
    const [s0, s1] = ps.score, [t0, t1] = ps.taken;
    let done = false;
    if (t0 <= 5 && t1 <= 5) { if (s0 > s1 + (5 - t1) || s1 > s0 + (5 - t0)) done = true; }
    if (!done && t0 >= 5 && t0 === t1 && s0 !== s1) done = true;
    if (done) { ps.winner = s0 > s1 ? 0 : 1; break; }
  }
  m.pens = ps;
  m.penLen = 20 + n * 40 + 20;
  m.events.push({ p: 10, s: 0, c: 'FT', t: C.shootoutWon(m, m.teams[ps.winner], ps.score), k: 'ft', side: ps.winner, key: true, snd: 'whistle3' });
}

// ---------- Result ----------

function result(m) {
  const [A, B] = m.teams;
  const et = !!m.et;
  const plen = { 0: 0, 1: (45 + m.added[1]) * 60, 2: BREAKS[2], 3: (45 + m.added[3]) * 60 };
  if (et) { plen[4] = BREAKS[4]; plen[5] = (15 + m.added[5]) * 60; plen[6] = BREAKS[6]; plen[7] = (15 + m.added[7]) * 60; }
  if (m.pens) { plen[8] = BREAKS[8]; plen[9] = m.penLen; }
  const players = {};
  const endMin = et ? 120 : 90;
  for (const t of m.teams) {
    for (const id of Object.keys(t.rating)) {
      const on = t.on.some(s => s.pid === id), wasOff = t.off.includes(id);
      if (!on && !wasOff) continue;
      const from = t.minOn[id] ?? 0, to = on ? endMin : (t.minOff[id] ?? endMin);
      players[id] = {
        side: t.side, start: t.started.has(id) ? 1 : 0, min: Math.max(1, to - from), r: Math.round(t.rating[id] * 10) / 10,
        g: t.goals[id] || 0, a: t.assists[id] || 0, xg: Math.round((t.xg[id] || 0) * 100) / 100, xa: Math.round((t.xa[id] || 0) * 100) / 100,
        y: t.yellow.has(id) ? 1 : 0, red: t.sentOff.has(id) ? 1 : 0, ban: t.banLen[id] || 0, e: Math.round(t.energy[id]),
      };
      if (t.inj[id]) players[id].inj = t.inj[id];
    }
  }
  const scorers = side => m.events.filter(e => e.k === 'goal' && e.side === side).map(e => e.c);
  const stats = m.teams.map(t => ({ ...t.st, xg: Math.round(t.st.xg * 100) / 100, poss: t.st.possPct }));
  return {
    score: m.score.slice(), pens: m.pens ? m.pens.score.slice() : null, winner: m.pens ? m.pens.winner : m.score[0] > m.score[1] ? 0 : m.score[1] > m.score[0] ? 1 : null,
    et, plen, events: m.events.sort((a, b) => a.p - b.p || a.s - b.s), stats, players, motm: m.motm || null,
    htScore: m.htScore, lineups: m.teams.map(t => ({ f: t.formation, fired: t.fired.map((x, i) => (x ? i : -1)).filter(i => i >= 0) })),
    goalTimes: [scorers(0), scorers(1)],
  };
}

// Seconds from kickoff (period 1 start) to a line, using the match's actual period lengths.
export function realOffset(plen, p, s) {
  if (p === 0) return s;
  let t = 0;
  for (let k = 1; k < p; k++) t += plen[k] || 0;
  return t + s;
}
