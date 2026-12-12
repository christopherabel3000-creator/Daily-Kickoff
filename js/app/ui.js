// Small helpers for building accessible pages.
import { money, fullName, posName, POSITIONS } from '../engine/players.js';
import { fmtClock, fmtDay, fmtShortDate, fmtDuration, fmtAgo, TZ } from '../engine/time.js';
import { colorHex } from '../engine/data.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export { money, fullName, posName, fmtClock, fmtDay, fmtShortDate, fmtDuration, fmtAgo };
export const vals = o => (o ? Object.values(o) : []);
export const arr = a => (Array.isArray(a) ? a.filter(x => x != null) : a && typeof a === 'object' ? Object.values(a).filter(x => x != null) : []);
export const plural = (n, w, p = `${w}s`) => `${n} ${n === 1 ? w : p}`;
export const ordinal = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
export const pct = n => `${Math.round(n)}%`;

// Times are shown in Eastern time (the game's clock), with the viewer's own time when it differs.
let localTz = TZ;
try { localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || TZ; } catch { localTz = TZ; }
export function when(ts) {
  const et = `${fmtClock(ts)} Eastern`;
  if (localTz === TZ) return et;
  const loc = fmtClock(ts, localTz);
  return loc === fmtClock(ts) ? et : `${et} (${loc} your time)`;
}
export function dayAndTime(ts) { return `${fmtDay(ts)}, ${when(ts)}`; }

export function fitnessWord(c) { return c >= 95 ? 'fresh' : c >= 85 ? 'fit' : c >= 70 ? 'a little tired' : c >= 55 ? 'tired' : 'exhausted'; }
export function moraleWord(m) { return m >= 85 ? 'delighted' : m >= 70 ? 'happy' : m >= 50 ? 'content' : m >= 35 ? 'unhappy' : 'very unhappy'; }
export function formAvg(p) { const f = arr(p.form); return f.length ? (f.reduce((a, b) => a + b, 0) / f.length).toFixed(1) : '–'; }
export function status(p) {
  const s = [];
  if (p.inj) s.push(`injured, about ${plural(p.inj.d, 'day')}`);
  if (p.sus > 0) s.push(`suspended for ${plural(p.sus, 'match', 'matches')}`);
  return s.join('; ');
}
export const colorName = c => esc(c);
export const swatch = c => `<span class="sw" style="background:${colorHex(c)}" aria-hidden="true"></span>`;

export function playerBtn(p, extra = '') { return `<button type="button" class="link" data-act="player" data-id="${esc(p.id)}"${extra}>${esc(fullName(p))}</button>`; }
export function clubBtn(app, cid) {
  const c = app.clubs && app.clubs[cid];
  if (!c) return 'Unknown club';
  return `<button type="button" class="link" data-act="club" data-id="${esc(cid)}">${esc(c.name)}</button>${cid === app.cid ? ' <span class="you">(you)</span>' : ''}`;
}
export function clubName(app, cid) { return (app.clubs && app.clubs[cid] && app.clubs[cid].name) || 'Unknown club'; }

// A table with a caption, column headers and the first column as row headers.
export function table(caption, heads, rows, { cls = '', rowCls = null } = {}) {
  return `<div class="scroll"><table class="${cls}"><caption>${caption}</caption><thead><tr>${heads.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr${rowCls && rowCls(i) ? ` class="${rowCls(i)}"` : ''}>${r.map((c, j) => (j === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
}
export function tabs(items, current, act = 'tab') {
  return `<ul class="tabs">${items.map(([k, label]) => `<li><button type="button" data-act="${act}" data-id="${k}"${k === current ? ' aria-current="page"' : ''}>${label}</button></li>`).join('')}</ul>`;
}
export function select(id, label, options, value, { hint = '', attrs = '' } = {}) {
  return `<label for="${id}">${label}</label>${hint ? `<span class="hint" id="${id}-hint">${hint}</span>` : ''}<select id="${id}" name="${id}"${hint ? ` aria-describedby="${id}-hint"` : ''}${attrs}>${options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
}
export function field(id, label, type, value, { attrs = '', hint = '' } = {}) {
  return `<label for="${id}">${label}</label>${hint ? `<span class="hint" id="${id}-hint">${hint}</span>` : ''}<input id="${id}" name="${id}" type="${type}" value="${esc(value)}"${hint ? ` aria-describedby="${id}-hint"` : ''}${attrs}>`;
}
export const section = (title, body, level = 3) => `<section><h${level}>${title}</h${level}>${body}</section>`;
export const empty = text => `<p class="muted">${text}</p>`;
export function keyMatchLabel(code) { return code; }
export { POSITIONS };
