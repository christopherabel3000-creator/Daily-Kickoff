// Eastern time. Kickoff is 6:00 PM Eastern all year and lineups lock at 5:30 PM, through daylight saving changes.
export const TZ = 'America/New_York';
export const LOCK_H = 17, LOCK_M = 30, KO_H = 18, KO_M = 0;
export const DAY = 86400000, HOUR = 3600000, MIN = 60000;

let fmt = null;
function parts(ts) {
  fmt = fmt || new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const o = {};
  for (const p of fmt.formatToParts(new Date(ts))) if (p.type !== 'literal') o[p.type] = +p.value;
  return { y: o.year, m: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}
export const etParts = parts;
export function etDateKey(ts) { const p = parts(ts); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; }

// The moment that is h:mi on the given Eastern calendar date.
export function etToTs(y, m, d, h, mi) {
  for (const off of [5, 4, 6, 3]) {
    const t = Date.UTC(y, m - 1, d, h + off, mi);
    const p = parts(t);
    if (p.y === y && p.m === m && p.d === d && p.h === h && p.mi === mi) return t;
  }
  return Date.UTC(y, m - 1, d, h + 5, mi);
}
export function addDays(date, n) {
  const t = new Date(Date.UTC(date.y, date.m - 1, date.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
export function slotFor(date) {
  return { date: `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`, lockAt: etToTs(date.y, date.m, date.d, LOCK_H, LOCK_M), kickoffAt: etToTs(date.y, date.m, date.d, KO_H, KO_M) };
}
// The next match slot whose lineup lock is still ahead of `now`.
export function nextSlot(now) {
  const p = parts(now);
  let date = { y: p.y, m: p.m, d: p.d };
  let s = slotFor(date);
  if (now >= s.lockAt) { date = addDays(date, 1); s = slotFor(date); }
  return s;
}
// The slot on the calendar day after the one given ("YYYY-MM-DD").
export function slotAfter(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return slotFor(addDays({ y, m, d }, 1));
}

const pad = n => String(n).padStart(2, '0');
export function fmtClock(ts, timeZone = TZ) {
  return new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone });
}
export function fmtDay(ts, timeZone = TZ) {
  return new Date(ts).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone });
}
export function fmtShortDate(ts, timeZone = TZ) {
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone });
}
export function fmtDuration(ms) {
  if (ms <= 0) return 'now';
  const m = Math.round(ms / MIN);
  if (m < 1) return 'less than a minute';
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'}${r ? ` ${r} minute${r === 1 ? '' : 's'}` : ''}`;
  const d = Math.floor(h / 24), rh = h % 24;
  return `${d} day${d === 1 ? '' : 's'}${rh ? ` ${rh} hour${rh === 1 ? '' : 's'}` : ''}`;
}
export function fmtAgo(ms) {
  const m = Math.round(ms / MIN);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}
export { pad };
