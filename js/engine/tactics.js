// Formations, team styles, lineups and pre-match orders.
import { ratingAt, POSITIONS, posName } from './players.js';
import { hash } from './rng.js';

// Positions from the goalkeeper forward, right side before left.
export const FORMATIONS = {
  '4-4-2': ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST'],
  '4-3-3': ['GK', 'RB', 'CB', 'CB', 'LB', 'CM', 'DM', 'CM', 'RW', 'ST', 'LW'],
  '4-2-3-1': ['GK', 'RB', 'CB', 'CB', 'LB', 'DM', 'DM', 'RW', 'AM', 'LW', 'ST'],
  '4-1-4-1': ['GK', 'RB', 'CB', 'CB', 'LB', 'DM', 'RM', 'CM', 'CM', 'LM', 'ST'],
  '4-4-1-1': ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'AM', 'ST'],
  '4-3-1-2': ['GK', 'RB', 'CB', 'CB', 'LB', 'CM', 'DM', 'CM', 'AM', 'ST', 'ST'],
  '4-5-1': ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'CM', 'LM', 'ST'],
  '4-2-2-2': ['GK', 'RB', 'CB', 'CB', 'LB', 'DM', 'DM', 'AM', 'AM', 'ST', 'ST'],
  '4-3-2-1': ['GK', 'RB', 'CB', 'CB', 'LB', 'CM', 'DM', 'CM', 'AM', 'AM', 'ST'],
  '3-5-2': ['GK', 'CB', 'CB', 'CB', 'RWB', 'CM', 'DM', 'CM', 'LWB', 'ST', 'ST'],
  '3-4-3': ['GK', 'CB', 'CB', 'CB', 'RWB', 'CM', 'CM', 'LWB', 'RW', 'ST', 'LW'],
  '3-4-2-1': ['GK', 'CB', 'CB', 'CB', 'RWB', 'CM', 'CM', 'LWB', 'AM', 'AM', 'ST'],
  '3-4-1-2': ['GK', 'CB', 'CB', 'CB', 'RWB', 'CM', 'CM', 'LWB', 'AM', 'ST', 'ST'],
  '5-3-2': ['GK', 'RWB', 'CB', 'CB', 'CB', 'LWB', 'CM', 'DM', 'CM', 'ST', 'ST'],
  '5-4-1': ['GK', 'RWB', 'CB', 'CB', 'CB', 'LWB', 'RM', 'CM', 'CM', 'LM', 'ST'],
};
export const FORMATION_NAMES = Object.keys(FORMATIONS);
const LABEL = { '4-3-1-2': '4-3-1-2 (diamond)', '4-3-2-1': '4-3-2-1 (Christmas tree)', '4-2-2-2': '4-2-2-2 (box midfield)' };
export const formationLabel = f => LABEL[f] || f;

export const STYLES = {
  balanced: { name: 'Balanced', desc: 'A bit of everything.' },
  possession: { name: 'Possession', desc: 'Short passing and patience: fewer but better chances. Needs passing, vision and composure.' },
  counter: { name: 'Counter-attack', desc: 'Sits a little deeper and breaks fast: strong against sides who push up. Needs pace up front.' },
  direct: { name: 'Direct', desc: 'Long balls to the forwards: skips a press and suits a big striker, but gives up midfield control.' },
  press: { name: 'High press', desc: 'Wins the ball back near their goal: punishes poor passers, but tiring and leaves gaps behind.' },
  park: { name: 'Park the bus', desc: 'Everyone behind the ball: hard to break down, little threat up front.' },
};
export const MENTALITY = ['Very defensive', 'Defensive', 'Balanced', 'Attacking', 'Very attacking'];
export const PRESSING = ['Stand off', 'Normal', 'Press high'];
export const TEMPO = ['Patient', 'Normal', 'Fast'];

// ---------- Pre-match orders ----------

export const MAX_ORDERS = 5;
export const SCORE_WHEN = {
  any: 'Whatever the score', trail: 'If we are losing', level: 'If the score is level', lead: 'If we are winning',
  notwin: 'If we are not winning', notlose: 'If we are not losing',
};
export const STYLE_SHIFT = {
  attack: 'Push forward', hold: 'Hold the lead', slow: 'Slow the game down', normal: 'Back to our original approach',
};

export function blankOrder() { return { w: { sc: 'any', by: 1, min: 60 }, d: {} }; }

export function orderHasAction(o) { return !!(o && o.d && (o.d.off || o.d.f || o.d.st)); }

// A plain-words summary of an order, for the order list and the commentary preview.
export function describeOrder(o, nameOf = id => id) {
  if (!o) return '';
  const w = o.w || {}, d = o.d || {};
  const when = [];
  if (w.sc && w.sc !== 'any') {
    const by = w.by > 1 ? ` by ${w.by} or more` : '';
    when.push({ trail: `losing${by}`, lead: `winning${by}`, level: 'level', notwin: 'not winning', notlose: 'not losing' }[w.sc]);
  }
  if (w.red === 'us') when.push('we have had a player sent off');
  if (w.red === 'them') when.push('they have had a player sent off');
  if (w.tired) when.push(`${w.tired === 'any' ? 'any player' : nameOf(w.tired)} drops below ${w.tiredAt || 60}% fitness`);
  if (w.inj) when.push(`${w.inj === 'any' ? 'a player' : nameOf(w.inj)} is injured`);
  let s = when.length ? `If ${when.join(' and ')}` : 'Whatever happens';
  if (w.min) s += `, from the ${ordinal(w.min)} minute`;
  const acts = [];
  if (d.off) {
    const off = d.off === 'tired' ? 'the most tired player' : d.off === 'inj' ? 'the injured player' : nameOf(d.off);
    const on = !d.on || d.on === 'best' ? 'the best substitute' : nameOf(d.on);
    acts.push(`bring on ${on} for ${off}`);
  }
  if (d.f) acts.push(`switch to ${formationLabel(d.f)}`);
  if (d.st) acts.push(STYLE_SHIFT[d.st].toLowerCase());
  return `${s}: ${acts.length ? acts.join(', then ') : 'no action set'}.`;
}
export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// The standard orders a new club starts with (the manager can change or delete them).
export function defaultOrders() {
  return [
    { w: { sc: 'any', min: 60, tired: 'any', tiredAt: 62 }, d: { off: 'tired', on: 'best' } },
    { w: { sc: 'any', min: 70, tired: 'any', tiredAt: 66 }, d: { off: 'tired', on: 'best' } },
    { w: { sc: 'trail', by: 1, min: 75 }, d: { st: 'attack' } },
    { w: { sc: 'lead', by: 1, min: 80 }, d: { st: 'hold' } },
    { w: { sc: 'any', min: 80, tired: 'any', tiredAt: 70 }, d: { off: 'tired', on: 'best' } },
  ];
}

// ---------- Picking a team ----------

function score(p, role, rotate) {
  const r = ratingAt(p, role);
  const c = p.cond ?? 100;
  return rotate ? r * (0.72 + 0.28 * c / 100) : r * (c < 45 ? 0.92 : 1);
}
export function unavailable(p) { return !!(p.inj || p.sus > 0 || p.yth); }

// Best eleven for a formation and a bench of up to seven. players: array of public records.
export function autoPick(players, formation, { rotate = true, benchSize = 7, exclude = new Set() } = {}) {
  const slots = FORMATIONS[formation] || FORMATIONS['4-4-2'];
  const pool = players.filter(p => !unavailable(p) && !exclude.has(p.id));
  const xi = new Array(slots.length).fill(null);
  const used = new Set();
  const open = slots.map((r, i) => i);
  while (open.length) {
    let best = null, bs = -1;
    for (const i of open) for (const p of pool) {
      if (used.has(p.id)) continue;
      if (slots[i] !== 'GK' && p.pos === 'GK') continue;
      const s = score(p, slots[i], rotate) + (slots[i] === 'GK' ? 100 : 0);
      if (s > bs) { bs = s; best = [i, p]; }
    }
    if (!best) break;
    xi[best[0]] = best[1].id; used.add(best[1].id);
    open.splice(open.indexOf(best[0]), 1);
  }
  const rest = pool.filter(p => !used.has(p.id)).sort((a, b) => benchValue(b, rotate) - benchValue(a, rotate));
  const bench = [];
  const gk = rest.find(p => p.pos === 'GK');
  if (gk && benchSize > 0) bench.push(gk.id);
  for (const p of rest) { if (bench.length >= benchSize) break; if (!bench.includes(p.id) && p.pos !== 'GK') bench.push(p.id); }
  return { xi: xi.filter(Boolean).length === slots.length ? xi : xi.map(x => x || null), bench };
}
function benchValue(p, rotate) { return p.ovr * (rotate ? 0.8 + 0.2 * (p.cond ?? 100) / 100 : 1); }

// Re-seat the players on the pitch into a new formation. ids: player ids (null for a player sent off).
export function reshape(byId, ids, formation) {
  const slots = FORMATIONS[formation];
  const players = ids.filter(Boolean).map(id => byId[id]).filter(Boolean);
  const out = new Array(slots.length).fill(null);
  const used = new Set(), open = slots.map((r, i) => i);
  // With men sent off, the most attacking places stay empty.
  const missing = slots.length - players.length;
  for (let k = 0; k < missing; k++) open.pop();
  while (open.length) {
    let best = null, bs = -1;
    for (const i of open) for (const p of players) {
      if (used.has(p.id)) continue;
      const s = ratingAt(p, slots[i]) + (slots[i] === 'GK' && p.pos === 'GK' ? 200 : 0) - (slots[i] !== 'GK' && p.pos === 'GK' ? 200 : 0);
      if (s > bs) { bs = s; best = [i, p]; }
    }
    if (!best) break;
    out[best[0]] = best[1].id; used.add(best[1].id); open.splice(open.indexOf(best[0]), 1);
  }
  return out;
}

export function lineupStrength(byId, xi, formation) {
  const slots = FORMATIONS[formation];
  let s = 0, n = 0;
  xi.forEach((id, i) => { const p = byId[id]; if (p) { s += ratingAt(p, slots[i]); n++; } });
  return n ? s / 11 : 0;
}

// Make a manager's saved plan playable: swap out injured, suspended or departed players for the
// best fit, fill gaps, and drop bench players who cannot play.
export function effectivePlan(plan, players, { rotate = false } = {}) {
  const byId = Object.fromEntries(players.map(p => [p.id, p]));
  const f = FORMATIONS[plan && plan.f] ? plan.f : '4-4-2';
  const slots = FORMATIONS[f];
  const ok = id => id && byId[id] && !unavailable(byId[id]);
  const rawXi = plan && plan.xi ? (Array.isArray(plan.xi) ? plan.xi : Array.from({ length: 11 }, (_, i) => plan.xi[i] ?? null)) : [];
  let xi = rawXi.slice(0, 11).map(id => (ok(id) ? id : null));
  while (xi.length < 11) xi.push(null);
  const seen = new Set();
  xi = xi.map(id => (id && !seen.has(id) ? (seen.add(id), id) : null));
  let bench = (plan && plan.bench ? Object.values(plan.bench) : []).filter(id => ok(id) && !seen.has(id)).slice(0, 7);
  const swapped = [];
  for (let i = 0; i < 11; i++) {
    if (xi[i]) continue;
    // Prefer a bench player for the gap, then anyone else.
    const cands = [...bench.map(id => byId[id]), ...players.filter(p => ok(p.id) && !seen.has(p.id) && !bench.includes(p.id))];
    let best = null, bs = -Infinity;
    for (const p of cands) {
      if (seen.has(p.id)) continue;
      let s = score(p, slots[i], rotate) + (bench.includes(p.id) ? 2 : 0);
      if (slots[i] === 'GK') s += p.pos === 'GK' ? 100 : 0; else if (p.pos === 'GK') s -= 100;
      if (s > bs) { bs = s; best = p; }
    }
    if (best) { xi[i] = best.id; seen.add(best.id); bench = bench.filter(x => x !== best.id); swapped.push(best.id); }
  }
  // Top the bench back up.
  if (bench.length < 7) {
    const extra = players.filter(p => ok(p.id) && !seen.has(p.id) && !bench.includes(p.id)).sort((a, b) => b.ovr - a.ovr);
    if (!bench.some(id => byId[id].pos === 'GK')) { const g = extra.find(p => p.pos === 'GK'); if (g) bench.push(g.id); }
    for (const p of extra) { if (bench.length >= 7) break; if (!bench.includes(p.id)) bench.push(p.id); }
  }
  const cap = ok(plan && plan.cap) && xi.includes(plan.cap) ? plan.cap : null;
  const pk = ok(plan && plan.pk) && (xi.includes(plan.pk) || bench.includes(plan.pk)) ? plan.pk : null;
  return {
    f, style: STYLES[plan && plan.style] ? plan.style : 'balanced', ment: clampInt(plan && plan.ment, 0, 4, 2),
    press: clampInt(plan && plan.press, 0, 2, 1), tempo: clampInt(plan && plan.tempo, 0, 2, 1),
    xi, bench, cap, pk, orders: cleanOrders(plan && plan.orders, byId), auto: { inj: !(plan && plan.auto && plan.auto.inj === false) }, swapped,
  };
}
const clampInt = (v, a, b, d) => (Number.isInteger(v) && v >= a && v <= b ? v : d);

export function cleanOrders(list, byId = null) {
  if (list && !Array.isArray(list) && typeof list === 'object') list = Object.values(list);
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_ORDERS).filter(o => o && typeof o === 'object').map(o => {
    const w = o.w || {}, d = o.d || {};
    const pid = v => (typeof v === 'string' && (!byId || byId[v]) ? v : null);
    const ww = { sc: SCORE_WHEN[w.sc] ? w.sc : 'any', by: clampInt(w.by, 1, 5, 1), min: clampInt(w.min, 0, 120, 0) };
    if (w.red === 'us' || w.red === 'them') ww.red = w.red;
    if (w.tired === 'any' || pid(w.tired)) { ww.tired = w.tired; ww.tiredAt = clampInt(w.tiredAt, 20, 95, 60); }
    if (w.inj === 'any' || pid(w.inj)) ww.inj = w.inj;
    const dd = {};
    if (d.off === 'tired' || d.off === 'inj' || pid(d.off)) { dd.off = d.off; dd.on = d.on === 'best' || pid(d.on) ? d.on : 'best'; }
    if (FORMATIONS[d.f]) dd.f = d.f;
    if (STYLE_SHIFT[d.st]) dd.st = d.st;
    return { w: ww, d: dd };
  });
}

// ---------- Computer managers ----------

const AI_FORMATIONS = ['4-4-2', '4-3-3', '4-2-3-1', '4-1-4-1', '3-5-2', '5-3-2', '4-5-1', '4-4-1-1'];
export function aiPlan(club, players, prev) {
  const byId = Object.fromEntries(players.map(p => [p.id, p]));
  const pref = AI_FORMATIONS[hash(club.id) % AI_FORMATIONS.length];
  let best = null, bs = -1;
  for (const f of AI_FORMATIONS) {
    const { xi } = autoPick(players, f, { rotate: true });
    let s = lineupStrength(byId, xi, f) + (f === pref ? 0.8 : 0) + (prev && prev.f === f ? 0.6 : 0);
    if (s > bs) { bs = s; best = f; }
  }
  const { xi, bench } = autoPick(players, best, { rotate: true });
  const ids = xi.filter(Boolean);
  const pk = ids.map(id => byId[id]).filter(p => p.pos !== 'GK').sort((a, b) => (b.a.fin + b.a.cmp) - (a.a.fin + a.a.cmp))[0];
  const cap = ids.map(id => byId[id]).sort((a, b) => (b.age + b.a.cmp / 10) - (a.age + a.a.cmp / 10))[0];
  return {
    f: best, style: aiStyle(club, players), ment: 2, press: 1, tempo: 1, xi, bench,
    cap: cap ? cap.id : null, pk: pk ? pk.id : null, orders: defaultOrders(), auto: { inj: true },
  };
}
export function aiStyle(club, players) {
  const ps = players.filter(p => p.pos !== 'GK' && !p.yth).sort((a, b) => b.ovr - a.ovr).slice(0, 13);
  if (ps.length < 8) return 'balanced';
  const avg = (list, f) => list.reduce((x, p) => x + f(p.a), 0) / Math.max(1, list.length);
  const ovr = ps.reduce((x, p) => x + p.ovr, 0) / ps.length;
  const fw = ps.filter(p => ['ST', 'RW', 'LW', 'AM'].includes(p.pos)), st = ps.filter(p => p.pos === 'ST');
  const n = (hash(club.id) % 1000) / 1000;
  const sc = {
    possession: (avg(ps, a => (a.pas + a.vis + a.cmp) / 3) - ovr + 4.4) / 1.9,
    counter: ((fw.length ? avg(fw, a => a.pac) : ovr) - ovr - 0.2) / 5.1,
    direct: ((st.length ? avg(st, a => (a.hea + a.str) / 2) : ovr) - ovr + 0.3) / 5.2,
    press: (avg(ps, a => (a.wor + a.sta) / 2) - ovr + 7.5) / 3.2,
  };
  let style = 'balanced', b = 0.7 + n * 0.5;
  for (const k in sc) if (sc[k] > b) { b = sc[k]; style = k; }
  return style;
}

export function slotName(formation, i) { return posName(FORMATIONS[formation][i]); }
export { POSITIONS };
