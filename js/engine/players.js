// Players: attributes (1-100), positions and how well each player fits them, generation, value, wages,
// development, ageing and injuries. Adapted from Ninety Minutes.
import { rand, randInt, pick, chance, normal, weighted, poisson } from './rng.js';
import { FIRST, LAST } from './data.js';

export const SEASON_DAYS = 40; // about one real season; players age once per season

export const ATTRS = {
  pac: 'Pace', sta: 'Stamina', str: 'Strength',
  pas: 'Passing', vis: 'Vision', cro: 'Crossing', dri: 'Dribbling', fin: 'Finishing', hea: 'Heading',
  tac: 'Tackling', mar: 'Marking', pos: 'Positioning', cmp: 'Composure', wor: 'Work rate',
  ref: 'Reflexes', han: 'Handling', aer: 'Command of area', kic: 'Kicking',
};
export const OUTFIELD = ['pac', 'sta', 'str', 'pas', 'vis', 'cro', 'dri', 'fin', 'hea', 'tac', 'mar', 'pos', 'cmp', 'wor'];
export const GK_ATTRS = ['ref', 'han', 'aer', 'kic'];
export const ATTR_ORDER = [...OUTFIELD, ...GK_ATTRS];

export const POSITIONS = {
  GK: { name: 'Goalkeeper', fam: 'GK', w: { ref: 35, han: 25, aer: 15, pos: 15, cmp: 5, kic: 5 } },
  CB: { name: 'Centre-back', fam: 'CB', w: { tac: 20, mar: 20, hea: 17, pos: 15, str: 12, pac: 8, cmp: 5, pas: 3 } },
  RB: { name: 'Right-back', fam: 'FB', side: 'R', w: { tac: 16, mar: 12, pac: 17, pos: 12, cro: 12, sta: 12, wor: 9, pas: 10 } },
  LB: { name: 'Left-back', fam: 'FB', side: 'L', w: { tac: 16, mar: 12, pac: 17, pos: 12, cro: 12, sta: 12, wor: 9, pas: 10 } },
  RWB: { name: 'Right wing-back', fam: 'WB', side: 'R', w: { pac: 17, cro: 17, sta: 15, wor: 10, tac: 12, dri: 10, mar: 7, pas: 12 } },
  LWB: { name: 'Left wing-back', fam: 'WB', side: 'L', w: { pac: 17, cro: 17, sta: 15, wor: 10, tac: 12, dri: 10, mar: 7, pas: 12 } },
  DM: { name: 'Defensive midfielder', fam: 'DM', w: { tac: 20, pos: 17, mar: 12, pas: 15, wor: 12, sta: 9, str: 8, vis: 7 } },
  CM: { name: 'Central midfielder', fam: 'CM', w: { pas: 22, vis: 15, wor: 13, sta: 12, tac: 10, dri: 8, cmp: 10, pos: 5, fin: 5 } },
  RM: { name: 'Right midfielder', fam: 'WM', side: 'R', w: { cro: 18, pac: 16, sta: 14, dri: 14, pas: 14, wor: 12, tac: 6, vis: 6 } },
  LM: { name: 'Left midfielder', fam: 'WM', side: 'L', w: { cro: 18, pac: 16, sta: 14, dri: 14, pas: 14, wor: 12, tac: 6, vis: 6 } },
  AM: { name: 'Attacking midfielder', fam: 'AM', w: { vis: 20, pas: 20, dri: 17, fin: 14, cmp: 14, pac: 7, pos: 8 } },
  RW: { name: 'Right winger', fam: 'W', side: 'R', w: { pac: 20, dri: 22, cro: 16, fin: 14, cmp: 10, vis: 8, pas: 10 } },
  LW: { name: 'Left winger', fam: 'W', side: 'L', w: { pac: 20, dri: 22, cro: 16, fin: 14, cmp: 10, vis: 8, pas: 10 } },
  ST: { name: 'Striker', fam: 'ST', w: { fin: 28, cmp: 15, pos: 15, hea: 12, pac: 12, str: 10, dri: 8 } },
};
export const POS_ORDER = ['GK', 'CB', 'RB', 'LB', 'RWB', 'LWB', 'DM', 'CM', 'RM', 'LM', 'AM', 'RW', 'LW', 'ST'];
export const posName = r => (POSITIONS[r] || {}).name || r;

const RELATED = {
  CB: ['DM', 'FB'], FB: ['WB', 'CB'], WB: ['FB', 'WM'], DM: ['CM', 'CB'], CM: ['DM', 'AM'],
  WM: ['W', 'WB', 'CM'], AM: ['CM', 'ST', 'W'], W: ['WM', 'AM', 'ST'], ST: ['AM', 'W'], GK: [],
};

export function familiarity(p, role) {
  if (role === p.pos || role === p.pos2) return 1;
  const R = POSITIONS[role], N = POSITIONS[p.pos];
  if (!R || !N) return 0.75;
  if (R.fam === 'GK' || N.fam === 'GK') return 0.35;
  if (R.fam === N.fam) return p.foot === 'B' ? 0.97 : 0.92;
  const second = p.pos2 ? POSITIONS[p.pos2] : null;
  if (second && second.fam === R.fam) return 0.93;
  if (RELATED[N.fam].includes(R.fam)) {
    if (R.side && N.side && R.side !== N.side && p.foot !== 'B') return 0.85;
    return 0.9;
  }
  return 0.75;
}
export function roleScore(p, role) {
  const w = POSITIONS[role].w;
  let s = 0, t = 0;
  for (const k in w) { s += (p.a[k] || 1) * w[k]; t += w[k]; }
  return s / t;
}
export const ratingAt = (p, role) => Math.round(roleScore(p, role) * familiarity(p, role));
export function recomputeOvr(p, h) {
  p.ovr = Math.round(roleScore(p, p.pos));
  if (h && p.ovr > h.pot) h.pot = p.ovr;
  p.val = value(p);
}

// ---------- Training groups and focuses ----------

export const GROUPS = {
  GK: { name: 'Goalkeepers', pos: ['GK'] },
  CB: { name: 'Centre-backs', pos: ['CB'] },
  FB: { name: 'Full-backs and wing-backs', pos: ['RB', 'LB', 'RWB', 'LWB'] },
  CM: { name: 'Central midfielders', pos: ['DM', 'CM', 'AM'] },
  WG: { name: 'Wingers', pos: ['RM', 'LM', 'RW', 'LW'] },
  ST: { name: 'Strikers', pos: ['ST'] },
};
export const groupOf = pos => Object.keys(GROUPS).find(g => GROUPS[g].pos.includes(pos)) || 'CM';

export const FOCUS = {
  balanced: { name: 'Balanced', desc: 'Works on what the position needs most.', m: {} },
  attacking: { name: 'Attacking', desc: 'Finishing, dribbling, crossing and vision.', m: { fin: 3, dri: 2.5, cro: 2, vis: 2, pas: 1.5 } },
  defending: { name: 'Defending', desc: 'Tackling, marking, positioning and heading.', m: { tac: 3, mar: 3, pos: 2.5, hea: 2 } },
  physical: { name: 'Physical', desc: 'Pace, stamina and strength.', m: { pac: 3, sta: 3, str: 3 } },
  technical: { name: 'Technical', desc: 'Passing, dribbling, crossing and composure.', m: { pas: 3, dri: 2.5, cro: 2, cmp: 2, fin: 1.5 } },
  mental: { name: 'Mental', desc: 'Vision, positioning, composure and work rate.', m: { vis: 3, pos: 3, cmp: 3, wor: 3 } },
  goalkeeping: { name: 'Goalkeeping', desc: 'Reflexes, handling, command of area and kicking. Goalkeepers only.', m: { ref: 3, han: 3, aer: 3, kic: 2 } },
  recovery: { name: 'Light recovery', desc: 'Short, gentle sessions: players recover more fitness each day but develop more slowly.', m: {}, growth: 0.35, rec: 9 },
};

// ---------- Generation ----------

const TEMPLATE_22 = ['GK', 'GK', 'CB', 'CB', 'CB', 'CB', 'RB', 'LB', 'FB', 'DM', 'DM', 'CM', 'CM', 'CM', 'AM', 'RW', 'LW', 'WIDE', 'WIDE', 'ST', 'ST', 'ST'];
export const squadTemplate = () => TEMPLATE_22.slice();
const SECOND = {
  CB: ['DM', 'RB', 'LB'], RB: ['RWB', 'RM', 'CB'], LB: ['LWB', 'LM', 'CB'], RWB: ['RB', 'RM'], LWB: ['LB', 'LM'],
  DM: ['CM', 'CB'], CM: ['DM', 'AM', 'RM', 'LM'], RM: ['RW', 'RWB', 'CM'], LM: ['LW', 'LWB', 'CM'],
  AM: ['CM', 'ST', 'RW', 'LW'], RW: ['LW', 'RM', 'ST', 'AM'], LW: ['RW', 'LM', 'ST', 'AM'], ST: ['AM', 'RW', 'LW'],
};
function resolvePos(code) {
  if (code === 'FB') return pick(['RB', 'LB', 'RWB', 'LWB', 'RB', 'LB']);
  if (code === 'WIDE') return pick(['RW', 'LW', 'RM', 'LM']);
  if (code === 'RW') return chance(0.25) ? 'RM' : 'RW';
  if (code === 'LW') return chance(0.25) ? 'LM' : 'LW';
  return code;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function randomAge() {
  const r = rand();
  if (r < 0.14) return randInt(17, 19);
  if (r < 0.88) return randInt(20, 30);
  return randInt(31, 34);
}
function makeAttributes(pos, target, age) {
  const a = {};
  const w = POSITIONS[pos].w;
  const isGK = pos === 'GK';
  for (const k of ATTR_ORDER) {
    let base;
    if (isGK) base = GK_ATTRS.includes(k) || k === 'pos' || k === 'cmp' ? target : target - 22;
    else if (GK_ATTRS.includes(k)) base = randInt(5, 18);
    else base = w[k] ? target + 2 : target - 10;
    a[k] = base + normal() * (w[k] ? 7 : 9);
  }
  if (age <= 22) { a.pac += 3; a.sta += 2; a.pos -= 3; a.cmp -= 3; }
  if (age >= 30) { a.pac -= (age - 29) * 1.5; a.sta -= (age - 29); a.pos += 3; a.cmp += 3; a.vis += 2; }
  const p = { a, pos };
  const diff = target - roleScore(p, pos);
  for (const k of ATTR_ORDER) {
    if (isGK || !GK_ATTRS.includes(k)) a[k] += diff;
    a[k] = clamp(Math.round(a[k]), 1, 99);
  }
  return a;
}
export function newStats() { return { apps: 0, sub: 0, min: 0, g: 0, a: 0, xg: 0, xa: 0, rs: 0, y: 0, r: 0, motm: 0 }; }

// Returns { p: public record, h: hidden values (potential, injury proneness) }.
export function makePlayer(id, { quality, code, age, cid = null, now = 0, season = 1, potBoost = 0 }) {
  age = age ?? randomAge();
  const pos = resolvePos(code || pick(TEMPLATE_22));
  const ageAdj = age < 21 ? -(21 - age) * 1.5 : age > 31 ? -(age - 31) * 1.2 : 0;
  const ovr = clamp(Math.round(quality + ageAdj + normal() * 4), 5, 95);
  const growth = age <= 23 ? Math.max(0, Math.round((24 - age) * (1 + rand() * 2.2) + normal() * 3 + potBoost)) : Math.max(0, Math.round(potBoost / 3));
  const side = POSITIONS[pos].side;
  const foot = chance(0.1) ? 'B' : side ? (chance(0.85) ? side : (side === 'R' ? 'L' : 'R')) : (chance(0.75) ? 'R' : 'L');
  const pos2 = pos !== 'GK' && chance(0.45) ? pick(SECOND[pos]) : null;
  const p = {
    id, f: pick(FIRST), l: pick(LAST), pos, foot, age, a: makeAttributes(pos, ovr, age), ovr: 0,
    cond: 100, mor: 65, form: [], inj: null, sus: 0, yc: 0, con: null, val: 0, st: newStats(), car: { apps: 0, g: 0 }, club: cid, jd: now,
  };
  if (pos2) p.pos2 = pos2;
  p.ovr = Math.round(roleScore(p, pos));
  const h = { pot: clamp(p.ovr + growth, p.ovr, 95), prone: Math.round((0.7 + rand() * 0.6) * 100) / 100 };
  p.val = value(p);
  p.con = { w: wageFor(p), e: season + randInt(0, 2) };
  return { p, h };
}

// A young prospect for a youth academy. Better academies and youth coaches find better ones.
export function makeProspect(id, { academy = 3, coach = 5, cid, now, season }) {
  const age = randInt(15, 16);
  const { p, h } = makePlayer(id, { quality: 30 + academy * 0.6 + coach * 0.3, age, cid, now, season, code: pick(TEMPLATE_22) });
  const potMean = 46 + academy * 1.3 + coach * 0.6;
  h.pot = clamp(Math.round(potMean + normal() * 9), p.ovr + 5, 94);
  p.con = null;
  p.yth = true;
  return { p, h };
}

// ---------- Money ----------

export function roundNice(v) {
  v = Math.max(0, v);
  if (v < 10000) return Math.round(v / 100) * 100;
  if (v < 100000) return Math.round(v / 1000) * 1000;
  if (v < 1000000) return Math.round(v / 5000) * 5000;
  return Math.round(v / 50000) * 50000;
}
export function ageFactor(age) {
  return age <= 19 ? 1.5 : age <= 21 ? 1.4 : age <= 23 ? 1.25 : age <= 27 ? 1 : age <= 29 ? 0.85 : age <= 31 ? 0.65 : age <= 33 ? 0.45 : 0.3;
}
// Market value from what everyone can see: current ability and age.
export function value(p) { return roundNice(30000 * Math.pow(1.115, p.ovr - 40) * ageFactor(p.age)); }
export function wageFor(p) { return roundNice(400 + 0.05 * value(p)); }
// What a player asks for in a new contract (per week).
export function wageDemand(p) {
  let w = wageFor(p);
  if (p.mor < 40) w *= 1.25;
  if (p.age >= 32) w *= 0.85;
  return roundNice(w);
}
export const money = v => {
  const n = Math.round(v), a = Math.abs(n), sign = n < 0 ? '-' : '';
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')} million`;
  return `${sign}$${a.toLocaleString('en-US')}`;
};

// ---------- Development ----------

// Expected rise in overall rating from one increment, for a position's attribute mix.
function incShare(pos) {
  const w = POSITIONS[pos].w;
  const tot = Object.values(w).reduce((a, b) => a + b, 0);
  return { w, tot };
}

// One day of training and growth. q: training quality (about 0.6 to 1.6); focus: a FOCUS key;
// played: minutes played today; tactical: share of training spent on team tactics (0 to 0.5).
export function trainDay(p, h, { q = 1, focus = 'balanced', played = 0, tactical = 0.2 }) {
  const F = FOCUS[focus] || FOCUS.balanced;
  const gap = Math.max(0, h.pot - p.ovr);
  let g = 0;
  if (p.age <= 21) g = gap * 0.3;
  else if (p.age <= 24) g = gap * 0.22;
  else if (p.age <= 28) g = gap * 0.08;
  g = g / SEASON_DAYS * q * (F.growth ?? 1) * (1 - tactical * 0.5) * (played >= 45 ? 1.2 : played > 0 ? 1.1 : 1);
  if (p.inj) g *= 0.2;
  const decl = (p.age >= 34 ? 3.6 : p.age >= 32 ? 2.2 : p.age >= 30 ? 0.9 : 0) / SEASON_DAYS;
  const { w, tot } = incShare(p.pos);
  const keys = p.pos === 'GK' ? [...GK_ATTRS, 'pos', 'cmp'] : OUTFIELD;
  const avgShare = keys.reduce((s, k) => s + (w[k] || 0) / tot, 0) / keys.length || 0.1;
  let changed = false;
  const nUp = poisson(g / Math.max(0.05, avgShare * 1.6));
  for (let i = 0; i < nUp; i++) {
    const k = weighted(keys, k => ((w[k] || 0) / tot + 0.04) * (F.m[k] || 1));
    if (p.a[k] < 99) { p.a[k]++; changed = true; }
  }
  if (decl > 0) {
    const nDown = poisson(decl / Math.max(0.05, avgShare));
    for (let i = 0; i < nDown; i++) {
      const k = chance(0.6) ? pick(['pac', 'sta', 'str']) : pick(keys);
      if (p.a[k] > 1) { p.a[k]--; changed = true; }
    }
  }
  if (changed) recomputeOvr(p, h);
  return changed;
}

export function retires(p) {
  if (p.age >= 38) return true;
  if (p.age >= 33) return chance(0.1 + (p.age - 33) * 0.17);
  return false;
}

// ---------- Injuries ----------

const INJURIES = [
  ['a knock', 1, 2, 30], ['a bruised ankle', 2, 4, 20], ['a calf strain', 4, 9, 12], ['a hamstring strain', 5, 12, 12],
  ['a groin strain', 6, 14, 8], ['a twisted knee', 7, 18, 6], ['a concussion', 6, 10, 4], ['a broken toe', 12, 24, 3],
  ['damaged ankle ligaments', 14, 32, 3], ['damaged knee ligaments', 28, 70, 1.4], ['a broken leg', 55, 110, 0.6],
];
export function rollInjury(medical = 3, physio = 5) {
  const k = weighted(INJURIES, x => x[3]);
  const cut = Math.min(0.5, medical * 0.015 + physio * 0.01);
  const d = Math.max(1, Math.round(randInt(k[1], k[2]) * (1 - cut)));
  return { k: k[0], d };
}

// Scout's view of a player's potential: a range that narrows with a better scout.
export function potentialRange(pot, ovr, scout, age, key) {
  let x = 0;
  for (let i = 0; i < key.length; i++) x = (x * 31 + key.charCodeAt(i)) % 9973;
  const noise = ((x % 100) / 100 - 0.5) * Math.max(2, 14 - scout * 0.6);
  const half = Math.max(2, Math.round((22 - scout) / 2.2 + (age <= 19 ? 3 : age <= 22 ? 1 : 0)));
  const mid = Math.round(pot + noise);
  return [Math.max(ovr, mid - half), Math.min(99, Math.max(ovr, mid + half))];
}
export const fullName = p => `${p.f} ${p.l}`;
