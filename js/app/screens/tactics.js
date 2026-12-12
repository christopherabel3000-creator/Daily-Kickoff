// Tactics: formation and approach, the starting eleven position by position, substitutes, captain and
// penalty taker, and up to five pre-match orders. Everything is saved together before the 5:30 PM lock.
import { esc, select, section, when, fmtDuration, arr, plural, money } from '../ui.js';
import * as D from '../data.js';
import { FORMATIONS, FORMATION_NAMES, formationLabel, STYLES, MENTALITY, PRESSING, TEMPO, SCORE_WHEN, STYLE_SHIFT, MAX_ORDERS, describeOrder, blankOrder, cleanOrders, autoPick, reshape, effectivePlan, defaultOrders, unavailable } from '../../engine/tactics.js';
import { ratingAt, posName, fullName } from '../../engine/players.js';

const SV = { '.sv': 'timestamp' };
let draft = null, dirty = false, players = [], editing = null; // editing: index of the order being edited, or 'new'

const nameOf = id => { const p = players.find(x => x.id === id); return p ? fullName(p) : 'a player who has left'; };
const byId = () => Object.fromEntries(players.map(p => [p.id, p]));

export default {
  async render(app) {
    const r = await D.plan(app);
    players = r.players;
    if (!draft || draft.cid !== app.cid) {
      const base = r.saved ? JSON.parse(JSON.stringify(r.saved)) : r.draft;
      draft = { cid: app.cid, f: FORMATIONS[base.f] ? base.f : '4-4-2', style: base.style || 'balanced', ment: base.ment ?? 2, press: base.press ?? 1, tempo: base.tempo ?? 1,
        xi: Array.from({ length: 11 }, (_, i) => (arr(base.xi)[i] && players.some(p => p.id === base.xi[i]) ? base.xi[i] : null)),
        bench: arr(base.bench).filter(id => players.some(p => p.id === id)).slice(0, 7), cap: base.cap || null, pk: base.pk || null,
        orders: cleanOrders(base.orders).length || r.saved ? cleanOrders(base.orders) : defaultOrders(), auto: { inj: !(base.auto && base.auto.inj === false) } };
      dirty = false; editing = null;
    }
    const pv = await D.privateData(app);
    const locked = app.locked();
    const s = app.sched;
    const lockLine = locked ? `<p class="warn">Lineups are locked until tonight's matches are over. This is the lineup your club will use.</p>` : `<p>Lineups lock at ${when(s.lockAt)}, in ${fmtDuration(s.lockAt - app.now())}.${dirty ? ' <strong>You have unsaved changes.</strong>' : r.saved && r.saved.at ? ' Your lineup is saved.' : ' You haven\'t saved a lineup yet.'}</p>`;
    if (editing !== null && !locked) return orderEditor(app);
    const fam = pv.fam || {};
    const ff = Math.round((fam.f || {})[draft.f] ?? 30), fs = Math.round((fam.s || {})[draft.style] ?? 30);
    const slots = FORMATIONS[draft.f];
    const avail = players.filter(p => !unavailable(p));
    const out = players.filter(p => unavailable(p) && !p.yth);
    const opt = (role, cur) => [['', 'Nobody'], ...avail.slice().sort((a, b) => ratingAt(b, role) - ratingAt(a, role)).map(p => [p.id, `${fullName(p)} (${p.pos}), ${ratingAt(p, role)} here, fitness ${Math.round(p.cond ?? 100)}%`])];
    const eff = effectivePlan(draft, players);
    const changes = draft.xi.map((id, i) => (id !== eff.xi[i] && eff.xi[i] ? `${posName(slots[i])}: ${eff.xi[i] ? nameOf(eff.xi[i]) : 'nobody'} will play${id ? ` instead of ${nameOf(id)}` : ''}` : null)).filter(Boolean);
    const dis = locked ? ' disabled' : '';
    return `<h2>Tactics</h2>
      ${lockLine}
      <form data-form="save" class="tactics">
      <fieldset${dis}><legend>Formation and approach</legend>
        <div class="grid">
          ${select('tc-f', 'Formation', FORMATION_NAMES.map(f => [f, formationLabel(f)]), draft.f, { attrs: ' data-change="formation"' })}
          ${select('tc-style', 'Team style', Object.entries(STYLES).map(([k, v]) => [k, v.name]), draft.style, { attrs: ' data-change="style"' })}
          ${select('tc-ment', 'Mentality', MENTALITY.map((t, i) => [i, t]), draft.ment, { attrs: ' data-change="ment"' })}
          ${select('tc-press', 'Pressing', PRESSING.map((t, i) => [i, t]), draft.press, { attrs: ' data-change="press"' })}
          ${select('tc-tempo', 'Tempo', TEMPO.map((t, i) => [i, t]), draft.tempo, { attrs: ' data-change="tempo"' })}
        </div>
        <p class="muted">${esc(STYLES[draft.style].desc)} Your players know the ${esc(formationLabel(draft.f))} ${famWord(ff)} (${ff} of 100) and the ${esc(STYLES[draft.style].name.toLowerCase())} style ${famWord(fs)} (${fs} of 100); familiarity grows with matches and tactics training.</p>
      </fieldset>
      <fieldset${dis}><legend>Starting eleven</legend>
        <div class="actions"><button type="button" data-act="best">Pick my strongest eleven</button><button type="button" data-act="rested">Pick a rested eleven</button></div>
        <ol class="slots">${slots.map((role, i) => `<li>${select(`xi-${i}`, `${posName(role)}`, opt(role), draft.xi[i] || '', { attrs: ` data-change="xi" data-i="${i}"` })}</li>`).join('')}</ol>
        ${out.length ? `<p>Unavailable: ${out.map(p => `${esc(fullName(p))} (${p.inj ? 'injured' : 'suspended'})`).join(', ')}.</p>` : ''}
        ${changes.length ? `<p class="warn">On match day: ${changes.map(esc).join('; ')}.</p>` : ''}
      </fieldset>
      <fieldset${dis}><legend>Substitutes (up to 7)</legend>
        <ol class="slots">${Array.from({ length: 7 }, (_, i) => `<li>${select(`bn-${i}`, `Substitute ${i + 1}`, [['', 'Nobody'], ...avail.filter(p => !draft.xi.includes(p.id) || p.id === draft.bench[i]).sort((a, b) => b.ovr - a.ovr).map(p => [p.id, `${fullName(p)} (${p.pos}), rated ${p.ovr}, fitness ${Math.round(p.cond ?? 100)}%`])], draft.bench[i] || '', { attrs: ` data-change="bench" data-i="${i}"` })}</li>`).join('')}</ol>
      </fieldset>
      <fieldset${dis}><legend>Captain and penalties</legend><div class="grid">
        ${select('tc-cap', 'Captain', [['', 'Let the assistant choose'], ...draft.xi.filter(Boolean).map(id => [id, nameOf(id)])], draft.cap || '', { attrs: ' data-change="cap"' })}
        ${select('tc-pk', 'Penalty taker', [['', 'Best finisher on the pitch'], ...[...draft.xi, ...draft.bench].filter(Boolean).map(id => [id, nameOf(id)])], draft.pk || '', { attrs: ' data-change="pk"' })}
      </div>
      <div class="check"><input type="checkbox" id="tc-auto" data-change="auto"${draft.auto.inj ? ' checked' : ''}><label for="tc-auto">If a player is injured and no order covers it, bring on the best substitute</label></div></fieldset>
      ${section('Pre-match orders', ordersList(app, locked))}
      ${locked ? '' : '<p><button type="submit" class="primary">Save lineup, tactics and orders</button></p>'}
      </form>
      ${section('Your assistant', `<div class="check"><input type="checkbox" id="tc-autoxi" data-change="autoxi"${pv.set && pv.set.autoXI ? ' checked' : ''}><label for="tc-autoxi">Each day, let my assistant pick a rested eleven in this formation (your orders and approach stay the same)</label></div><p class="muted">If this is off and you don't save a new lineup, your last one is used again, with injured or suspended players swapped out.</p>`)}`;
  },
  changes: {
    formation: (app, el) => { const ids = reshape(byId(), draft.xi, el.value); draft.f = el.value; draft.xi = ids.concat(Array(11).fill(null)).slice(0, 11); dirty = true; app.rerender(); app.announce(`Formation ${formationLabel(el.value)}. Players have been moved to the closest positions.`); },
    style: (app, el) => { draft.style = el.value; dirty = true; app.rerender(); },
    ment: (app, el) => { draft.ment = +el.value; dirty = true; },
    press: (app, el) => { draft.press = +el.value; dirty = true; },
    tempo: (app, el) => { draft.tempo = +el.value; dirty = true; },
    xi: (app, el) => {
      const i = +el.dataset.i, id = el.value || null;
      const was = draft.xi[i];
      if (id) {
        const j = draft.xi.indexOf(id);
        if (j >= 0 && j !== i) { draft.xi[j] = was; app.announce(`${nameOf(id)} moves here; ${was ? `${nameOf(was)} takes his old place` : 'his old place is empty'}.`); }
        draft.bench = draft.bench.filter(b => b !== id);
      }
      draft.xi[i] = id;
      dirty = true;
      app.rerender();
    },
    bench: (app, el) => {
      const i = +el.dataset.i, id = el.value || null;
      const b = draft.bench.slice();
      if (id) { const j = b.indexOf(id); if (j >= 0) b.splice(j, 1); }
      while (b.length < i) b.push(null);
      b[i] = id;
      draft.bench = b.filter(Boolean).slice(0, 7);
      dirty = true;
      app.rerender();
    },
    cap: (app, el) => { draft.cap = el.value || null; dirty = true; },
    pk: (app, el) => { draft.pk = el.value || null; dirty = true; },
    auto: (app, el) => { draft.auto.inj = el.checked; dirty = true; },
    autoxi: async (app, el) => { await app.write({ [`private/${app.cid}/set/autoXI`]: el.checked }, el.checked ? 'Your assistant will pick a rested eleven each day.' : 'Your saved lineup will be used.'); },
    // Order editor fields: redraw the preview.
    order: (app, el) => { const f = el.form; const o = readOrder(f); const p = document.getElementById('od-preview'); if (p) p.textContent = describeOrder(o, nameOf); toggleBy(f); },
  },
  acts: {
    best: app => { const r = autoPick(players, draft.f, { rotate: false }); draft.xi = r.xi; draft.bench = r.bench; dirty = true; app.rerender(); app.announce('Strongest eleven picked. Remember to save.'); },
    rested: app => { const r = autoPick(players, draft.f, { rotate: true }); draft.xi = r.xi; draft.bench = r.bench; dirty = true; app.rerender(); app.announce('A rested eleven is picked. Remember to save.'); },
    oadd: app => { if (draft.orders.length >= MAX_ORDERS) return app.announce(`You can have up to ${MAX_ORDERS} orders.`); editing = 'new'; app.go('tactics'); },
    oedit: (app, el) => { editing = +el.dataset.i; app.go('tactics'); },
    odel: async (app, el) => { const i = +el.dataset.i; draft.orders.splice(i, 1); dirty = true; await save(app, 'Order deleted and lineup saved.'); },
    oup: async (app, el) => { const i = +el.dataset.i; if (i > 0) { [draft.orders[i - 1], draft.orders[i]] = [draft.orders[i], draft.orders[i - 1]]; dirty = true; await save(app, 'Order moved up and saved.'); } },
    odown: async (app, el) => { const i = +el.dataset.i; if (i < draft.orders.length - 1) { [draft.orders[i + 1], draft.orders[i]] = [draft.orders[i], draft.orders[i + 1]]; dirty = true; await save(app, 'Order moved down and saved.'); } },
    ocancel: app => { editing = null; app.go('tactics'); },
    odefaults: async app => { draft.orders = defaultOrders(); dirty = true; await save(app, 'The standard orders are back, and saved.'); },
  },
  forms: {
    save: async app => { await save(app, 'Lineup, tactics and orders saved.'); },
    order: async (app, f) => {
      const o = readOrder(f);
      if (!o.d.off && !o.d.f && !o.d.st) return app.announce('Choose at least one thing to do: a substitution, a formation or a change of approach.');
      const clean = cleanOrders([o], byId())[0];
      if (editing === 'new') draft.orders.push(clean); else draft.orders[editing] = clean;
      editing = null; dirty = true;
      await save(app, `Order saved: ${describeOrder(clean, nameOf)}`);
    },
  },
  after() { const f = document.querySelector('form[data-form=order]'); if (f) toggleBy(f); },
  leave(app, same) { if (same) return; if (!dirty) draft = null; editing = null; },
};

function famWord(v) { return v >= 85 ? 'very well' : v >= 65 ? 'well' : v >= 45 ? 'reasonably' : 'only a little'; }

async function save(app, msg) {
  if (app.locked()) { app.announce('Lineups are locked until tonight\'s matches are over.'); return app.go('tactics'); }
  const plan = { f: draft.f, style: draft.style, ment: draft.ment, press: draft.press, tempo: draft.tempo, xi: draft.xi.map(x => x || ''), bench: draft.bench.filter(Boolean), cap: draft.cap || '', pk: draft.pk || '', orders: draft.orders, auto: draft.auto, at: SV };
  const ok = await app.write({ [`plans/${app.cid}`]: plan }, msg);
  if (ok) dirty = false;
  await app.go('tactics', null, { focus: false });
  const h = document.querySelector('#main h2'); if (h) h.focus();
}

function ordersList(app, locked) {
  const list = draft.orders;
  const items = list.map((o, i) => `<li><p>${esc(describeOrder(o, nameOf))}</p>${locked ? '' : `<div class="actions"><button type="button" data-act="oedit" data-i="${i}">Edit order ${i + 1}</button>${i > 0 ? `<button type="button" data-act="oup" data-i="${i}">Move up</button>` : ''}${i < list.length - 1 ? `<button type="button" data-act="odown" data-i="${i}">Move down</button>` : ''}<button type="button" data-act="odel" data-i="${i}">Delete</button></div>`}</li>`).join('');
  return `<p>Orders are checked from top to bottom every minute, and each one happens at most once. They are the only way your club reacts during a match.</p>
    ${list.length ? `<ol class="orders">${items}</ol>` : '<p>No orders. Your team will play the same way for the whole match, apart from injury substitutions.</p>'}
    ${locked ? '' : `<div class="actions">${list.length < MAX_ORDERS ? '<button type="button" data-act="oadd">Add an order</button>' : ''}<button type="button" data-act="odefaults">Use the standard orders</button></div>`}`;
}

const MINUTES = [0, 15, 30, 40, 45, 46, 50, 55, 60, 65, 70, 75, 80, 85, 88, 90, 91, 100, 105, 110];
function orderEditor(app) {
  const o = editing === 'new' ? blankOrder() : JSON.parse(JSON.stringify(draft.orders[editing]));
  const w = o.w || {}, d = o.d || {};
  const onPitch = draft.xi.filter(Boolean), bench = draft.bench.filter(Boolean);
  const minLabel = m => (m === 0 ? 'From kickoff' : m === 46 ? 'From half-time (46th minute)' : m === 91 ? 'From the start of extra time' : `From the ${m}th minute`);
  const all = [...onPitch, ...bench];
  return `<h2>${editing === 'new' ? 'New order' : `Edit order ${editing + 1}`}</h2>
    <form data-form="order" class="stack-form">
      <fieldset><legend>When</legend>
        ${select('ow-sc', 'Score', Object.entries(SCORE_WHEN), w.sc || 'any', { attrs: ' data-change="order"' })}
        <div id="ow-by-wrap">${select('ow-by', 'By how many', [[1, 'By 1 goal or more'], [2, 'By 2 goals or more'], [3, 'By 3 goals or more']], w.by || 1, { attrs: ' data-change="order"' })}</div>
        ${select('ow-min', 'Minute', MINUTES.map(m => [m, minLabel(m)]), w.min ?? 60, { attrs: ' data-change="order"' })}
        ${select('ow-red', 'Red cards', [['', 'Doesn\'t matter'], ['us', 'Only if we have had a player sent off'], ['them', 'Only if they have had a player sent off']], w.red || '', { attrs: ' data-change="order"' })}
        ${select('ow-tired', 'A tired player', [['', 'Doesn\'t matter'], ['any', 'Only if any player is tired'], ...all.map(id => [id, `Only if ${nameOf(id)} is tired`])], w.tired || '', { attrs: ' data-change="order"' })}
        ${select('ow-tiredAt', 'Tired means fitness below', [50, 55, 60, 62, 65, 68, 70, 75, 80].map(n => [n, `${n}%`]), w.tiredAt || 62, { attrs: ' data-change="order"' })}
        ${select('ow-inj', 'An injury', [['', 'Doesn\'t matter'], ['any', 'Only if one of our players is injured'], ...onPitch.map(id => [id, `Only if ${nameOf(id)} is injured`])], w.inj || '', { attrs: ' data-change="order"' })}
      </fieldset>
      <fieldset><legend>Then</legend>
        ${select('od-off', 'Take off', [['', 'No substitution'], ['tired', 'The most tired player'], ['inj', 'The injured player'], ...onPitch.map(id => [id, nameOf(id)])], d.off || '', { attrs: ' data-change="order"' })}
        ${select('od-on', 'Bring on', [['best', 'The best substitute for that position'], ...bench.map(id => [id, nameOf(id)])], d.on || 'best', { attrs: ' data-change="order"' })}
        ${select('od-f', 'Formation', [['', 'No change'], ...FORMATION_NAMES.map(f => [f, `Switch to ${formationLabel(f)}`])], d.f || '', { attrs: ' data-change="order"' })}
        ${select('od-st', 'Approach', [['', 'No change'], ...Object.entries(STYLE_SHIFT)], d.st || '', { attrs: ' data-change="order"' })}
      </fieldset>
      <p><strong>This order:</strong> <span id="od-preview">${esc(describeOrder(o, nameOf))}</span></p>
      <div class="actions"><button type="submit" class="primary">Save order</button><button type="button" data-act="ocancel">Cancel</button></div>
    </form>`;
}
function readOrder(f) {
  const v = id => (f.querySelector(`#${id}`) || {}).value || '';
  const w = { sc: v('ow-sc') || 'any', by: +v('ow-by') || 1, min: +v('ow-min') || 0 };
  if (v('ow-red')) w.red = v('ow-red');
  if (v('ow-tired')) { w.tired = v('ow-tired'); w.tiredAt = +v('ow-tiredAt') || 62; }
  if (v('ow-inj')) w.inj = v('ow-inj');
  const d = {};
  if (v('od-off')) { d.off = v('od-off'); d.on = v('od-on') || 'best'; }
  if (v('od-f')) d.f = v('od-f');
  if (v('od-st')) d.st = v('od-st');
  return { w, d };
}
function toggleBy(f) { const sc = f.querySelector('#ow-sc').value; const wrap = f.querySelector('#ow-by-wrap'); if (wrap) wrap.hidden = !(sc === 'trail' || sc === 'lead'); }
export { toggleBy };
