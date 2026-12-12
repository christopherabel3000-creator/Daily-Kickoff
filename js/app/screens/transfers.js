// Transfers: live auctions (48 hours, each bid adds 10 minutes), your listings and bids, offers and trades,
// free agents, and recent deals.
import { esc, money, plural, arr, vals, tabs, select, field, section, fmtDuration, clubName, table } from '../ui.js';
import { endsAt, nextBid } from '../../engine/market.js';
import { groupOf } from '../../engine/players.js';
import { fullName } from '../../engine/players.js';

const GROUPS = [['all', 'All positions'], ['GK', 'Goalkeepers'], ['DF', 'Defenders'], ['MF', 'Midfielders'], ['FW', 'Forwards']];
const GROUP_OF = pos => (pos === 'GK' ? 'GK' : ['CB', 'RB', 'LB', 'RWB', 'LWB'].includes(pos) ? 'DF' : ['DM', 'CM', 'AM', 'RM', 'LM'].includes(pos) ? 'MF' : 'FW');

function endsText(app, l) {
  const ms = endsAt(l) - app.now();
  return ms <= 0 ? 'ended, being settled' : `ends in ${fmtDuration(ms)}`;
}

export default {
  async render(app, arg) {
    if (arg && !app.tab.transfers) app.tab.transfers = arg;
    const tab = app.tab.transfers || 'auctions';
    const [list, pv] = await Promise.all([app.load('market/list', 15000), app.load(`private/${app.cid}`, 20000)]);
    const L = Object.entries(list || {});
    const head = `<h2>Transfers</h2><p>Balance ${money((pv || {}).bal || 0)}.${pv && pv.ban ? ' Your club has a transfer ban because of debt: you can sell but not buy.' : ''}</p>
      ${tabs([['auctions', 'Auctions'], ['mine', 'Your listings and bids'], ['offers', 'Offers'], ['free', 'Free agents'], ['history', 'Recent deals']], tab)}`;
    if (tab === 'auctions') return head + await auctions(app, L);
    if (tab === 'mine') return head + mine(app, L);
    if (tab === 'offers') return head + await offers(app);
    if (tab === 'free') return head + await free(app);
    return head + await history(app);
  },
  acts: {
    bidopen: (app, el) => { app.tab.transfersLid = el.dataset.id; app.rerender().then(() => { const f = document.getElementById('bd-amt'); if (f) f.focus(); }); },
    bidclose: app => { app.tab.transfersLid = null; app.rerender(); },
    unlist: async (app, el) => { const l = ((await app.load('market/list', 0)) || {})[el.dataset.id]; if (!l) return; if (await app.write({ [`market/list/${el.dataset.id}`]: null, [`market/byp/${l.pid}`]: null }, `${l.name} is off the transfer list.`)) app.rerender(); },
    accept: async (app, el) => { if (await app.write({ [`offers/${el.dataset.id}/st`]: 'accepted' }, app.store.mode === 'online' ? 'Offer accepted. The deal goes through within about 15 minutes.' : 'Offer accepted.')) app.rerender(); },
    reject: async (app, el) => { if (await app.write({ [`offers/${el.dataset.id}/st`]: 'rejected' }, 'Offer rejected.')) app.rerender(); },
    withdraw: async (app, el) => { if (await app.write({ [`offers/${el.dataset.id}/st`]: 'withdrawn' }, 'Offer withdrawn.')) app.rerender(); },
  },
  changes: { filter: (app, el) => { app.tab.transfersFilter = { ...(app.tab.transfersFilter || {}), [el.name]: el.value }; app.rerender(); } },
  forms: {
    bid: async (app, f, d) => {
      const lid = app.tab.transfersLid;
      app.invalidate('market/list');
      const l = ((await app.load('market/list', 0)) || {})[lid];
      if (!l || endsAt(l) <= app.now()) { app.tab.transfersLid = null; app.announce('That auction has ended.'); return app.rerender(); }
      const amt = Math.round(+d['bd-amt']);
      if (!(amt >= nextBid(l))) return app.announce(`The next bid must be at least ${money(nextBid(l))}.`);
      if (l.bidder === app.cid) return app.announce('You already have the highest bid.');
      const p = `market/list/${lid}`;
      const ok = await app.write({ [`${p}/bid`]: amt, [`${p}/bidder`]: app.cid, [`${p}/bn`]: app.myClub().name, [`${p}/n`]: (l.n || 0) + 1, [`${p}/prev`]: l.bidder ? { c: l.bidder, b: l.bid } : null }, `You lead the auction for ${l.name} with ${money(amt)}. The auction now ${endsText(app, { ...l, n: (l.n || 0) + 1 })}.`);
      if (!ok) app.announce('That bid didn\'t go through. Someone may have bid at the same moment, or you may not have enough money. The auction has been refreshed.');
      app.tab.transfersLid = null;
      app.rerender();
    },
  },
};

async function auctions(app, L) {
  const flt = app.tab.transfersFilter || {};
  const g = flt.group || 'all', max = +flt.max || 0, min = +flt.min || 0;
  const now = app.now();
  const rows = L.filter(([, l]) => endsAt(l) > now && l.seller !== app.cid)
    .filter(([, l]) => (g === 'all' || GROUP_OF(l.pos) === g) && (!max || (l.bid || l.start) <= max) && (!min || l.ovr >= min))
    .sort((a, b) => endsAt(a[1]) - endsAt(b[1]));
  const lid = app.tab.transfersLid;
  const cur = lid && (L.find(x => x[0] === lid) || [])[1];
  const detail = cur ? section(`Bid for ${esc(cur.name)}`, `<p>${esc(cur.pos)}, ${cur.age}, rated ${cur.ovr}, value ${money(cur.val)}. Selling club: ${esc(cur.sn)}. ${cur.bid ? `Highest bid ${money(cur.bid)} from ${esc(cur.bn)}${cur.bidder === app.cid ? ' (you)' : ''}` : `Starting price ${money(cur.start)}, no bids yet`}. ${plural(cur.n || 0, 'bid')} so far; it ${endsText(app, cur)}.</p>
      <p><button type="button" class="link" data-act="player" data-id="${esc(cur.pid)}" data-club="${esc(cur.seller)}">See his player page</button></p>
      ${cur.bidder === app.cid ? '<p>You have the highest bid.</p>' : `<form data-form="bid" class="stack-form">${field('bd-amt', 'Your bid (dollars)', 'number', nextBid(cur), { attrs: ` min="${nextBid(cur)}" step="1000" required`, hint: `At least ${money(nextBid(cur))}. A winning bid is paid when the auction ends.` })}<div class="actions"><button type="submit" class="primary">Place bid</button><button type="button" data-act="bidclose">Cancel</button></div></form>`}`, 3) : '';
  return `${detail}
    <form class="grid" onsubmit="return false">
      ${select('group', 'Position', GROUPS, g, { attrs: ' data-change="filter"' })}
      ${select('max', 'Price up to', [[0, 'Any price'], ...[50000, 100000, 250000, 500000, 1000000, 2500000, 5000000].map(v => [v, money(v)])], max, { attrs: ' data-change="filter"' })}
      ${select('min', 'Rated at least', [[0, 'Any rating'], ...[40, 45, 50, 55, 60, 65, 70, 75, 80].map(v => [v, String(v)])], min, { attrs: ' data-change="filter"' })}
    </form>
    ${rows.length ? `<ul class="cards">${rows.map(([id, l]) => `<li><h3>${esc(l.name)}</h3><p>${esc(l.pos)}, ${l.age}, rated ${l.ovr}, value ${money(l.val)}. From ${esc(l.sn)}. ${l.bid ? `Highest bid ${money(l.bid)}${l.bidder === app.cid ? ' (yours)' : ''}` : `Starting price ${money(l.start)}`}; ${endsText(app, l)}.</p><button type="button" data-act="bidopen" data-id="${esc(id)}">Bid for ${esc(l.name)}</button></li>`).join('')}</ul>` : '<p>No auctions match. Players come up for auction all the time, so check back.</p>'}`;
}

function mine(app, L) {
  const now = app.now();
  const selling = L.filter(([, l]) => l.seller === app.cid);
  const leading = L.filter(([, l]) => l.bidder === app.cid);
  const outbid = L.filter(([, l]) => l.prev && l.prev.c === app.cid && l.bidder !== app.cid && endsAt(l) > now);
  return `${section('Your players for sale', selling.length ? `<ul class="plain">${selling.map(([id, l]) => `<li>${esc(l.name)}: ${l.bid ? `highest bid ${money(l.bid)} from ${esc(l.bn)}` : `no bids yet (starting price ${money(l.start)})`}; ${endsText(app, l)}. ${l.bid ? '' : `<button type="button" data-act="unlist" data-id="${esc(id)}">Take ${esc(l.name)} off the list</button>`}</li>`).join('')}</ul>` : '<p>None. To sell a player, open his page from the Squad page.</p>')}
    ${section('Auctions you are winning', leading.length ? `<ul class="plain">${leading.map(([, l]) => `<li>${esc(l.name)} from ${esc(l.sn)}: your bid ${money(l.bid)}; ${endsText(app, l)}.</li>`).join('')}</ul>` : '<p>None.</p>')}
    ${section('Outbid', outbid.length ? `<ul class="plain">${outbid.map(([id, l]) => `<li>${esc(l.name)}: ${esc(l.bn)} bid ${money(l.bid)}; ${endsText(app, l)}. <button type="button" data-act="bidopen" data-id="${esc(id)}">Bid again</button></li>`).join('')}</ul>` : '<p>None.</p>')}`;
}

async function offers(app) {
  const all = Object.entries((await app.load('offers', 15000)) || {});
  const name = o => esc(o.name || 'a player');
  const giveText = o => (arr(o.give).length ? ` plus ${plural(arr(o.give).length, 'player')} in exchange` : '');
  const inOpen = all.filter(([, o]) => o.to === app.cid && o.st === 'open');
  const outOpen = all.filter(([, o]) => o.from === app.cid && o.st === 'open');
  const closed = all.filter(([, o]) => (o.to === app.cid || o.from === app.cid) && o.st !== 'open').sort((a, b) => (b[1].closed || b[1].at) - (a[1].closed || a[1].at)).slice(0, 15);
  const sq = (await app.load(`squads/${app.cid}`, 30000)) || {};
  const give = async o => {
    if (!arr(o.give).length) return '';
    const theirs = (await app.load(`squads/${o.from}`, 30000)) || {};
    return ` Players offered: ${arr(o.give).map(id => (theirs[id] ? `${esc(fullName(theirs[id]))} (${theirs[id].pos}, rated ${theirs[id].ovr}, value ${money(theirs[id].val)})` : 'a player who has left')).join(', ')}.`;
  };
  const inHtml = [];
  for (const [id, o] of inOpen) inHtml.push(`<li><p>${esc(clubName(app, o.from))} offer ${money(o.amt || 0)}${giveText(o)} for ${sq[o.pid] ? `${esc(fullName(sq[o.pid]))} (value ${money(sq[o.pid].val)})` : name(o)}.${await give(o)}</p><div class="actions"><button type="button" data-act="accept" data-id="${esc(id)}">Accept</button><button type="button" data-act="reject" data-id="${esc(id)}">Reject</button></div></li>`);
  return `${section('Offers for your players', inHtml.length ? `<ul class="cards">${inHtml.join('')}</ul>` : '<p>None right now.</p>')}
    ${section('Your offers', outOpen.length ? `<ul class="plain">${outOpen.map(([id, o]) => `<li>${money(o.amt || 0)}${giveText(o)} to ${esc(clubName(app, o.to))} for ${name(o)}, waiting for an answer. <button type="button" data-act="withdraw" data-id="${esc(id)}">Withdraw</button></li>`).join('')}</ul>` : '<p>None. To make an offer, open a player\'s page from another club\'s squad.</p>')}
    ${section('Recently', closed.length ? `<ul class="plain">${closed.map(([, o]) => `<li>${o.from === app.cid ? `Your offer for ${name(o)} (${esc(clubName(app, o.to))})` : `${esc(clubName(app, o.from))}'s offer for ${name(o)}`}: ${{ done: 'completed', failed: 'fell through', rejected: 'rejected', expired: 'expired', withdrawn: 'withdrawn', accepted: 'accepted, going through soon' }[o.st] || esc(o.st)}${o.note ? `. ${esc(o.note)}` : ''}.</li>`).join('')}</ul>` : '<p>Nothing yet.</p>')}`;
}

async function free(app) {
  const list = vals((await app.load('market/free', 30000)) || {}).sort((a, b) => b.ovr - a.ovr);
  if (!list.length) return '<p>No free agents right now.</p>';
  return `<p>Players without a club sign for the wage they ask (or the best offer, if several clubs want them). Open a player to offer him a contract.</p>
    ${table('Free agents', ['Player', 'Position', 'Age', 'Rating', 'Asks a week'], list.map(p => [`<button type="button" class="link" data-act="player" data-id="${esc(p.id)}">${esc(fullName(p))}</button>`, esc(p.pos), p.age, p.ovr, money(p.ask)]))}`;
}

async function history(app) {
  const h = vals((await app.load('market/hist', 30000)) || {}).sort((a, b) => b.at - a.at).slice(0, 40);
  return h.length ? `<ul class="plain">${h.map(x => `<li>${esc(x.name)}: ${esc(x.fn)} to ${esc(x.tn)}, ${x.fee ? money(x.fee) : 'part of a swap'}${x.how ? ` (${esc(x.how)})` : ''}.</li>`).join('')}</ul>` : '<p>No deals yet.</p>';
}
