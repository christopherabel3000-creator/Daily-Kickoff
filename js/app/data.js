// Shared look-ups for the screens: today's match, fixtures, results, squads and plans.
import { arr, vals } from './ui.js';
import { dayLabel, cupRoundName, sortTable } from '../engine/world.js';
import { addDays, slotFor, etDateKey } from '../engine/time.js';
import { effectivePlan, autoPick, defaultOrders } from '../engine/tactics.js';

export function season(app) { return (app.meta && app.meta.season) || (app.sched && app.sched.season) || 1; }
export async function fixtures(app) { return (await app.load(`fixtures/s${season(app)}`, 120000)) || {}; }
export async function results(app) { return (await app.load(`results/s${season(app)}`, 60000)) || {}; }

// The day index and code of each upcoming day, with its date.
export function dayInfo(app, idx) {
  const s = app.sched || {};
  const code = arr(app.calendar && app.calendar.days)[idx];
  if (!code || !s.date) return { idx, code };
  const [y, m, d] = s.date.split('-').map(Number);
  const date = addDays({ y, m, d }, idx - s.idx);
  return { idx, code, ...slotFor(date) };
}
export function dayName(app, info) {
  if (!info.lockAt) return dayLabel(info.code || 'P1');
  const today = etDateKey(app.now());
  const tomorrow = etDateKey(app.now() + 86400000);
  const when = info.date === today ? 'Today' : info.date === tomorrow ? 'Tomorrow' : new Date(info.kickoffAt).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' });
  return when;
}
export function codeLabel(app, code) {
  if (!code) return '';
  if (code[0] === 'C') return `Cup ${cupRoundName(+code.slice(1), app.cup && app.cup.rounds)}`;
  return dayLabel(code);
}

// My match on a given day (league, cup or a live friendly), or null.
export async function matchOn(app, idx, cid = app.cid) {
  const fx = await fixtures(app);
  const code = arr(app.calendar && app.calendar.days)[idx];
  if (!code) return null;
  const list = code[0] === 'L' ? fx[`d${code.slice(1)}`] : code[0] === 'C' ? fx[`c${code.slice(1)}`] : null;
  for (const [fid, f] of Object.entries(list || {})) if (f.h === cid || f.a === cid) return { fid, ...f, comp: code[0], code, idx };
  const fr = (await app.load('friendlies', 30000)) || {};
  for (const [id, f] of Object.entries(fr)) if (f.mode === 'live' && f.st === 'scheduled' && f.day === idx && f.season === season(app) && (f.from === cid || f.to === cid)) return { fid: `F_${id}`, h: f.from, a: f.to, comp: 'F', code, idx };
  return null;
}
export async function upcoming(app, n = 5) {
  const out = [];
  const days = arr(app.calendar && app.calendar.days);
  for (let i = app.sched.idx; i < days.length && out.length < n; i++) {
    const m = await matchOn(app, i);
    out.push({ info: dayInfo(app, i), m });
  }
  return out;
}
export async function myResults(app, cid = app.cid) {
  const r = await results(app);
  return Object.entries(r).filter(([, x]) => x.h === cid || x.a === cid).map(([fid, x]) => ({ fid, ...x })).sort((a, b) => b.day - a.day);
}
export async function squad(app, cid = app.cid) { return vals(await app.load(`squads/${cid}`, 30000)); }
export async function privateData(app) { return (await app.load(`private/${app.cid}`, 20000)) || {}; }
export async function plan(app) {
  const saved = await app.load(`plans/${app.cid}`, 20000);
  const players = await squad(app);
  if (saved && saved.xi) return { saved, players };
  const f = (saved && saved.f) || '4-4-2';
  const pick = autoPick(players, f, { rotate: true });
  return { saved: null, players, draft: { f, style: 'balanced', ment: 2, press: 1, tempo: 1, xi: pick.xi, bench: pick.bench, orders: defaultOrders(), auto: { inj: true } } };
}
export function table(app, lid) { return sortTable((app.tables || {})[lid] || {}, app.clubs); }
export function position(app, cid = app.cid) {
  const c = app.clubs[cid];
  if (!c) return null;
  const rows = table(app, c.lid);
  const i = rows.findIndex(r => r.cid === cid);
  return i >= 0 ? { pos: i + 1, row: rows[i], of: rows.length } : null;
}
export { effectivePlan };
