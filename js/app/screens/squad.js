// Squad list, player pages (yours and other clubs'), and other clubs' pages.
import { esc, money, plural, arr, vals, table, select, field, section, fitnessWord, moraleWord, formAvg, status, clubBtn, clubName, ordinal, swatch } from '../ui.js';
import * as D from '../data.js';
import { ATTRS, POSITIONS, POS_ORDER, ratingAt, posName, fullName, wageDemand, roundNice, GK_ATTRS } from '../../engine/players.js';
import { minStart, endsAt, nextBid } from '../../engine/market.js';
import { ECON } from '../../engine/club.js';

const SV = { '.sv': 'timestamp' };
const SORTS = { pos: 'Position', ovr: 'Rating', cond: 'Fitness', age: 'Age', val: 'Value' };
function sortPlayers(list, by) {
  const po = p => POS_ORDER.indexOf(p.pos);
  const f = { pos: (a, b) => po(a) - po(b) || b.ovr - a.ovr, ovr: (a, b) => b.ovr - a.ovr, cond: (a, b) => (a.cond ?? 100) - (b.cond ?? 100), age: (a, b) => a.age - b.age, val: (a, b) => b.val - a.val }[by] || ((a, b) => po(a) - po(b));
  return list.slice().sort(f);
}
function squadTable(app, list, caption, cid) {
  return table(caption, ['Player', 'Position', 'Age', 'Rating', 'Fitness', 'Status', 'Value'], list.map(p => [
    `<button type="button" class="link" data-act="player" data-id="${esc(p.id)}" data-club="${esc(cid)}">${esc(fullName(p))}</button>`,
    `${esc(p.pos)}${p.pos2 ? `, ${esc(p.pos2)}` : ''}`, p.age, p.ovr, `${Math.round(p.cond ?? 100)}%`, esc(status(p) || (p.listed ? 'listed' : '')) || 'available', money(p.val),
  ]));
}

export const squad = {
  async render(app) {
    const list = await D.squad(app);
    const pv = await D.privateData(app);
    const by = app.tab.squadSort || 'pos';
    const wages = list.reduce((s, p) => s + ((p.con && p.con.w) || 0), 0);
    const listed = (await app.load('market/byp', 30000)) || {};
    for (const p of list) p.listed = !!listed[p.id];
    return `<h2>Squad</h2>
      <p>${plural(list.length, 'player')} (between ${ECON.squadMin} and ${ECON.squadMax} allowed). Player wages ${money(wages)} a week.</p>
      <div class="grid">${select('sq-sort', 'Sort by', Object.entries(SORTS), by, { attrs: ' data-change="sort"' })}</div>
      ${squadTable(app, sortPlayers(list, by), `${esc(app.myClub().name)} squad`, app.cid)}
      <p><button type="button" data-go="club" data-id="youth">Youth academy (${Object.keys((await app.load(`youth/${app.cid}`, 60000)) || {}).length} prospects)</button></p>`;
  },
  changes: { sort: (app, el) => { app.tab.squadSort = el.value; app.rerender(); } },
};

// Find a player wherever he is: your squad, another club's, your academy, or free agents.
async function findPlayer(app, arg) {
  const [cidArg, pid] = String(arg).includes('|') ? String(arg).split('|') : [null, String(arg)];
  const tries = [];
  if (cidArg) tries.push([`squads/${cidArg}`, cidArg]);
  tries.push([`squads/${app.cid}`, app.cid], [`youth/${app.cid}`, app.cid], ['market/free', null]);
  for (const [path, cid] of tries) {
    const sq = await app.load(path, 30000);
    if (sq && sq[pid]) return { p: sq[pid], cid, where: path.split('/')[0] };
  }
  return null;
}

export const player = {
  async render(app, arg) {
    const found = await findPlayer(app, arg);
    if (!found) return `<h2>Player</h2><p>That player couldn't be found. He may have moved on.</p><p><button type="button" data-act="back">Back</button></p>`;
    const { p, cid, where } = found;
    const mine = cid === app.cid && where === 'squads';
    const youth = where === 'youth';
    const free = where === 'market';
    const pv = await D.privateData(app);
    const est = (pv.est || {})[p.id] || ((pv.scout || {})[p.id] && pv.scout[p.id].r);
    const listedId = ((await app.load('market/byp', 20000)) || {})[p.id];
    const listing = listedId ? ((await app.load('market/list', 20000)) || {})[listedId] : null;
    const best = POS_ORDER.map(r => [r, ratingAt(p, r)]).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const g = (title, keys) => `<h4>${title}</h4><ul class="attrs">${keys.map(k => `<li>${ATTRS[k]}: <strong>${p.a[k]}</strong></li>`).join('')}</ul>`;
    const isGK = p.pos === 'GK';
    const attrs = `${g('Physical', ['pac', 'sta', 'str'])}${g('Attacking', ['fin', 'dri', 'cro', 'hea'])}${g('Passing and mind', ['pas', 'vis', 'cmp', 'wor'])}${g('Defending', ['tac', 'mar', 'pos'])}${isGK ? g('Goalkeeping', GK_ATTRS) : ''}`;
    const st = p.st || {};
    const apps = (st.apps || 0) + (st.sub || 0);
    const stats = apps ? `<p>${plural(st.apps || 0, 'start')}${st.sub ? ` and ${plural(st.sub, 'substitute appearance')}` : ''}, ${plural(st.g || 0, 'goal')}, ${plural(st.a || 0, 'assist')}, expected goals ${(st.xg || 0).toFixed(1)}, expected assists ${(st.xa || 0).toFixed(1)}, average rating ${(st.rs / apps).toFixed(2)}${st.motm ? `, player of the match ${plural(st.motm, 'time')}` : ''}${st.y ? `, ${plural(st.y, 'yellow card')}` : ''}${st.r ? `, ${plural(st.r, 'red card')}` : ''}.</p>` : '<p>No appearances this season.</p>';
    const club = cid ? clubBtn(app, cid) : free ? 'Free agent' : '';
    let actions = '';
    if (mine) {
      const season = D.season(app);
      const canRenew = p.con && p.con.e <= season + 1;
      const dem = wageDemand(p);
      const settle = roundNice((p.con ? p.con.w : 0) * 5.7 * (Math.max(0, (p.con ? p.con.e : season) - season) + 0.5) * 0.5);
      actions = `${section('Contract', `<p>${money(p.con ? p.con.w : 0)} a week, until the end of season ${p.con ? p.con.e : '?'}.</p>
        ${canRenew ? `<form data-form="renew" class="stack-form"><p>He wants at least ${money(dem)} a week to sign a new contract.</p>${field('rn-w', 'Weekly wage offer (dollars)', 'number', dem, { attrs: ` min="${dem}" step="100" required` })}${select('rn-y', 'Length', [[1, '1 more season'], [2, '2 more seasons'], [3, '3 more seasons'], [4, '4 more seasons']], 2)}<button type="submit">Offer a new contract</button></form>` : '<p>Contract renewals open in its last two seasons.</p>'}
        <p><button type="button" data-act="release" data-sure="no">Release ${esc(fullName(p))}</button> <span class="muted">Costs a settlement of about ${money(settle)}.</span></p>`)}
        ${section('Transfer list', listing ? `<p>On the transfer list. ${listing.bid ? `Highest bid ${money(listing.bid)} from ${esc(listing.bn)}` : `No bids yet; starting price ${money(listing.start)}`}. Ends ${new Date(endsAt(listing)).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} Eastern.</p>${listing.bid ? '' : `<button type="button" data-act="unlist" data-id="${esc(listedId)}">Take him off the list</button>`}`
          : `<form data-form="list" class="stack-form"><p>A 48-hour auction; each bid adds 10 minutes. The starting price must be at least half his value (${money(minStart(p))}).</p>${field('ls-start', 'Starting price (dollars)', 'number', roundNice(p.val * 0.9), { attrs: ` min="${minStart(p)}" step="1000" required` })}<button type="submit">Put him up for auction</button></form>`)}`;
    } else if (youth) {
      actions = section('Academy', `<p>${p.age >= 16 ? `He can sign a professional contract (about ${money(roundNice(400 + 0.05 * p.val))} a week).` : 'He can sign a professional contract from age 16.'}</p><div class="actions">${p.age >= 16 ? `<button type="button" data-act="promote">Sign his first professional contract</button>` : ''}<button type="button" data-act="yrelease" data-sure="no">Release from the academy</button></div>`);
    } else if (free) {
      actions = section('Sign him', `<form data-form="sign" class="stack-form"><p>He asks for ${money(p.ask)} a week. If other clubs want him, the best offer wins. The signing bonus is two weeks' wages.</p>${field('fa-w', 'Weekly wage offer (dollars)', 'number', p.ask, { attrs: ` min="${p.ask}" step="100" required` })}${select('fa-y', 'Contract length', [[1, 'Until the end of this season'], [2, 'This season and next'], [3, 'Three seasons']], 2)}<button type="submit">Offer a contract</button></form>`) + scoutBlock(p, pv);
    } else if (cid) {
      const myPlayers = await D.squad(app);
      actions = (listing ? section('Transfer list', `<p>He's up for auction: ${listing.bid ? `highest bid ${money(listing.bid)}` : `starting price ${money(listing.start)}`}, next bid at least ${money(nextBid(listing))}.</p><button type="button" data-go="transfers" data-id="auctions">Go to the auctions</button>`) : '')
        + section('Make an offer', `<form data-form="offer" class="stack-form"><p>Offers must be worth at least half his value (${money(minStart(p))}), counting any players you include. ${app.clubs[cid] && app.clubs[cid].mgr && !app.clubs[cid].cpu ? 'His manager decides.' : 'The computer decides within about 15 minutes.'}</p>
          ${field('of-amt', 'Fee (dollars)', 'number', roundNice(p.val), { attrs: ' min="0" step="1000" required' })}
          <fieldset><legend>Include players of yours in the deal (optional)</legend>${myPlayers.sort((a, b) => b.ovr - a.ovr).map(x => `<div class="check"><input type="checkbox" name="give" value="${esc(x.id)}" id="gv-${esc(x.id)}"><label for="gv-${esc(x.id)}">${esc(fullName(x))}, ${esc(x.pos)}, rated ${x.ovr}, value ${money(x.val)}</label></div>`).join('')}</fieldset>
          <button type="submit">Send the offer</button></form>`) + scoutBlock(p, pv);
    }
    app.playerCtx = { p, cid, where };
    return `<h2>${esc(fullName(p))}</h2>
      <p class="big">${esc(posName(p.pos))}${p.pos2 ? ` (also ${esc(posName(p.pos2).toLowerCase())})` : ''}, ${p.age}, rated ${p.ovr}.</p>
      <p>${club ? `${club}. ` : ''}${p.foot === 'B' ? 'Two-footed' : p.foot === 'L' ? 'Left-footed' : 'Right-footed'}. Value ${money(p.val)}.${est ? ` Potential ${est[0]} to ${est[1]}${mine || youth ? '' : ' (scout report)'}.` : ''}</p>
      <p>Fitness ${Math.round(p.cond ?? 100)}% (${fitnessWord(p.cond ?? 100)}), morale ${moraleWord(p.mor ?? 65)}, recent form ${formAvg(p)}.${status(p) ? ` ${esc(status(p).charAt(0).toUpperCase() + status(p).slice(1))}.` : ''}${p.inj ? ` (${esc(p.inj.k)})` : ''}</p>
      ${section('Best positions', `<ul class="plain inline">${best.map(([r, v]) => `<li>${esc(posName(r))}: ${v}</li>`).join('')}</ul>`)}
      ${section('Attributes', attrs)}
      ${section('This season', stats + (p.car && p.car.apps ? `<p>Before this season: ${plural(p.car.apps, 'appearance')}, ${plural(p.car.g, 'goal')}.</p>` : ''))}
      ${actions}
      <p><button type="button" data-act="back">Back</button></p>`;
  },
  acts: {
    release: async (app, el) => {
      const { p } = app.playerCtx;
      if (el.dataset.sure !== 'yes') { el.dataset.sure = 'yes'; el.textContent = `Press again to release ${fullName(p)}`; return app.announce(`Press again to release ${fullName(p)}. This can't be undone.`); }
      await app.queue('release', { pid: p.id });
    },
    unlist: async (app, el) => {
      const { p } = app.playerCtx;
      if (await app.write({ [`market/list/${el.dataset.id}`]: null, [`market/byp/${p.id}`]: null }, `${fullName(p)} is off the transfer list.`)) app.rerender();
    },
    promote: async app => { await app.queue('promote', { pid: app.playerCtx.p.id }); },
    yrelease: async (app, el) => {
      const { p } = app.playerCtx;
      if (el.dataset.sure !== 'yes') { el.dataset.sure = 'yes'; el.textContent = `Press again to release ${fullName(p)}`; return app.announce('Press again to release him from the academy.'); }
      await app.queue('yrelease', { pid: p.id });
    },
    scout: async app => { await app.queue('scout', { pid: app.playerCtx.p.id }, app.store.mode === 'online' ? 'Your scout is on it. The report arrives in your inbox within about 15 minutes.' : 'Your scout is on it. The report arrives in your inbox.'); },
  },
  forms: {
    renew: async (app, f, d) => { await app.queue('renew', { pid: app.playerCtx.p.id, w: +d['rn-w'], yrs: +d['rn-y'] }); },
    list: async (app, f, d) => {
      const { p } = app.playerCtx;
      const start = Math.round(+d['ls-start']);
      if (!(start >= minStart(p))) return app.announce(`The starting price must be at least ${money(minStart(p))}.`);
      const n = Object.keys((await app.load(`squads/${app.cid}`, 0)) || {}).length;
      if (n <= ECON.squadMin) return app.announce(`You need to keep at least ${ECON.squadMin} players.`);
      if (p.jd && app.now() - p.jd < 7 * 86400000) return app.announce('Players who joined in the last 7 days can\'t be sold yet.');
      const lid = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const ok = await app.write({ [`market/list/${lid}`]: { pid: p.id, seller: app.cid, sn: app.myClub().name, name: fullName(p), pos: p.pos, age: p.age, ovr: p.ovr, val: p.val, start, bid: 0, n: 0, at: SV }, [`market/byp/${p.id}`]: lid }, `${fullName(p)} is up for auction for 48 hours.`);
      if (ok) app.rerender();
    },
    sign: async (app, f, d) => { const { p } = app.playerCtx; if (+d['fa-w'] < p.ask) return app.announce(`He wants at least ${money(p.ask)} a week.`); await app.queue('sign', { pid: p.id, w: +d['fa-w'], yrs: +d['fa-y'] }); },
    offer: async (app, f) => {
      const { p, cid } = app.playerCtx;
      const amt = Math.max(0, Math.round(+f.querySelector('#of-amt').value || 0));
      const give = [...f.querySelectorAll('input[name=give]:checked')].map(x => x.value);
      const oid = `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      await app.write({ [`offers/${oid}`]: { from: app.cid, to: cid, pid: p.id, amt, give, st: 'open', at: SV, name: fullName(p), fn: app.myClub().name } }, `Offer sent to ${clubName(app, cid)}.`);
    },
  },
};
function scoutBlock(p, pv) {
  const r = (pv.scout || {})[p.id];
  return section('Scouting', r ? `<p>Your scout puts his potential at ${r.r[0]} to ${r.r[1]}.</p>` : '<p>Ask your scout to watch him and estimate his potential.</p><button type="button" data-act="scout">Ask for a scout report</button>');
}

export const team = {
  async render(app, cid) {
    await app.loadCore();
    const c = app.clubs[cid];
    if (!c) return `<h2>Club</h2><p>That club couldn't be found.</p><p><button type="button" data-act="back">Back</button></p>`;
    const list = await D.squad(app, cid);
    const pos = D.position(app, cid);
    const res = (await D.myResults(app, cid)).slice(0, 6);
    const human = c.mgr && !c.cpu;
    return `<h2>${esc(c.name)}</h2>
      <p>${pos ? `${ordinal(pos.pos)} in the ${esc((app.leagues[c.lid] || {}).name)}, ${plural(pos.row.pts, 'point')}. ` : ''}${human ? `Manager: ${esc(c.mgrName || 'a human manager')}.` : c.mgr ? 'Run by the computer while its manager is away.' : 'Run by the computer.'}</p>
      <p>${swatch(arr(c.colors)[0])}${swatch(arr(c.colors)[1])} Plays in ${esc(arr(c.colors).join(' and '))} at ${esc(c.ground)} (${c.cap.toLocaleString('en-US')} seats). Training ground ${c.fac.tr}, youth academy ${c.fac.yo}, medical centre ${c.fac.me} (out of 20).</p>
      ${human && cid !== app.cid ? `<p><button type="button" data-go="news" data-id="friendlies">Challenge ${esc(c.short || c.name)} to a friendly</button></p>` : ''}
      ${section('Recent results', res.length ? `<ul class="plain">${res.map(r => `<li>${esc(clubName(app, r.h))} ${r.hs}, ${esc(clubName(app, r.a))} ${r.as}</li>`).join('')}</ul>` : '<p>None yet.</p>')}
      ${section('Squad', squadTable(app, sortPlayers(list, 'pos'), `${esc(c.name)} squad`, cid))}
      <p><button type="button" data-act="back">Back</button></p>`;
  },
};
