// The transfer market: 48-hour auctions (each new bid adds 10 minutes), direct offers and trades between
// managers, free agents, and the rules against collusion. Computer clubs bid and sell fairly.
import { chance, pick, randInt, rand } from './rng.js';
import { roundNice, value, wageFor, wageDemand, fullName, money, makePlayer, groupOf, GROUPS } from './players.js';
import { ledger, inbox, news, isHuman, aiRuns, ECON, wageBill, toFreeAgent } from './club.js';
import { HOUR, MIN, DAY } from './time.js';

export const AUCTION_MS = 48 * HOUR;
export const EXT_MS = 10 * MIN;
export const COOLDOWN_MS = 7 * DAY;
export const OFFER_MS = 48 * HOUR;
export const MIN_FRACTION = 0.5; // nothing may change hands for less than half a player's value
export const SETTLE_GRACE = 60 * 1000;

export const minStart = p => roundNice(Math.max(1000, p.val * MIN_FRACTION));
export const nextBid = l => (l.bid ? Math.max(l.bid + 1000, Math.ceil(l.bid * 1.05 / 1000) * 1000) : l.start);
export const endsAt = l => (l.at || 0) + AUCTION_MS + (l.n || 0) * EXT_MS;

function key(state, now, p) { state.meta.seq = (state.meta.seq || 0) + 1; return `${p}${Math.floor(now).toString(36)}${String(state.meta.seq % 100000).padStart(5, '0')}`; }

// Two clubs whose managers have used the same device can't trade with each other.
export function connected(state, a, b) {
  const ma = state.clubs[a] && state.clubs[a].mgr, mb = state.clubs[b] && state.clubs[b].mgr;
  if (!ma || !mb) return false;
  if (ma === mb) return true;
  const da = Object.keys((state.managers[ma] || {}).devs || {}), db = new Set(Object.keys((state.managers[mb] || {}).devs || {}));
  return da.some(d => db.has(d));
}

// ---------- Listing and bidding (the database rules check the same things for managers) ----------

export function canList(state, cid, pid, start, now) {
  const p = state.squads[cid] && state.squads[cid][pid];
  if (!p) return 'That player is not at your club.';
  if (state.market.byp[pid]) return `${fullName(p)} is already on the transfer list.`;
  if (p.jd && now - p.jd < COOLDOWN_MS) return `${fullName(p)} joined less than 7 days ago and can't be sold yet.`;
  if (Object.keys(state.squads[cid]).length <= ECON.squadMin) return `You need to keep at least ${ECON.squadMin} players.`;
  if (!(start >= minStart(p))) return `The starting price must be at least ${money(minStart(p))}, half his value.`;
  return null;
}
export function makeListing(state, cid, pid, start, now) {
  const p = state.squads[cid][pid];
  const lid = key(state, now, 't');
  const l = { pid, seller: cid, sn: state.clubs[cid].name, name: fullName(p), pos: p.pos, age: p.age, ovr: p.ovr, val: p.val, start: Math.round(start), bid: 0, n: 0, at: now };
  state.market.list[lid] = l;
  state.market.byp[pid] = lid;
  return lid;
}
export function canBid(state, cid, lid, amount, now) {
  const l = state.market.list[lid];
  if (!l) return 'That auction has ended.';
  if (l.seller === cid) return 'You can\'t bid on your own player.';
  if (now >= endsAt(l)) return 'That auction has ended.';
  if (l.bidder === cid) return 'You already have the highest bid.';
  if (!(amount >= nextBid(l))) return `The next bid must be at least ${money(nextBid(l))}.`;
  const pv = state.private[cid];
  if (pv.ban) return 'Your club has a transfer ban because of debt.';
  if (amount > pv.bal) return 'You don\'t have enough money for that bid.';
  if (Object.keys(state.squads[cid]).length >= ECON.squadMax) return `Your squad is full (${ECON.squadMax} players).`;
  return null;
}
export function applyBid(state, cid, lid, amount) {
  const l = state.market.list[lid];
  l.prev = l.bidder ? { c: l.bidder, b: l.bid } : null;
  l.bid = Math.round(amount); l.bidder = cid; l.bn = state.clubs[cid].name; l.n = (l.n || 0) + 1;
}

// ---------- Moving a player ----------

export function transfer(state, from, to, pid, fee, now, how) {
  const p = state.squads[from][pid];
  delete state.squads[from][pid];
  p.club = to; p.jd = now; p.mor = Math.min(100, (p.mor ?? 65) + 5); p.idle = 0;
  delete p.listed;
  state.squads[to][pid] = p;
  const lid = state.market.byp[pid];
  if (lid) { delete state.market.list[lid]; delete state.market.byp[pid]; }
  for (const oid in state.offers) { const o = state.offers[oid]; if (o.pid === pid && o.st === 'open') { o.st = 'failed'; o.note = `${fullName(p)} has moved to another club.`; } }
  const fn = state.clubs[from].name, tn = state.clubs[to].name;
  if (fee > 0) {
    ledger(state, to, `Bought ${fullName(p)} from ${fn}`, -fee, now);
    ledger(state, from, `Sold ${fullName(p)} to ${tn}`, fee, now);
  }
  const feeText = fee > 0 ? `for ${money(fee)}` : 'in a swap';
  inbox(state, to, `${fullName(p)} has joined`, `${fullName(p)} (${p.pos}, ${p.age}, rated ${p.ovr}) has joined from ${fn} ${feeText}${how ? ` (${how})` : ''}.`, now);
  inbox(state, from, `${fullName(p)} has left`, `${fullName(p)} has joined ${tn} ${feeText}${how ? ` (${how})` : ''}.`, now);
  news(state, `${fullName(p)} moves from ${fn} to ${tn} ${feeText}.`, [from, to], now);
  state.market.hist = state.market.hist || {};
  state.market.hist[key(state, now, 'h')] = { at: now, pid, name: fullName(p), from, to, fn, tn, fee, how: how || '' };
  const hk = Object.keys(state.market.hist).sort();
  for (let i = 0; i < hk.length - 80; i++) delete state.market.hist[hk[i]];
}

function canPay(state, cid, amt) {
  const pv = state.private[cid];
  return !pv.ban && pv.bal >= amt && Object.keys(state.squads[cid] || {}).length < ECON.squadMax;
}

// Close every auction that has run out (a minute's grace for clock differences).
export function settleListings(state, now) {
  const done = [];
  for (const lid of Object.keys(state.market.list)) {
    const l = state.market.list[lid];
    if (endsAt(l) + SETTLE_GRACE > now) continue;
    const p = state.squads[l.seller] && state.squads[l.seller][l.pid];
    const close = () => { delete state.market.list[lid]; if (state.market.byp[l.pid] === lid) delete state.market.byp[l.pid]; };
    if (!p) { close(); continue; }
    const tryBuyer = (c, b) => c && state.squads[c] && !connected(state, l.seller, c) && canPay(state, c, b) && Object.keys(state.squads[l.seller]).length > ECON.squadMin - 1;
    let buyer = null, fee = 0;
    if (tryBuyer(l.bidder, l.bid)) { buyer = l.bidder; fee = l.bid; }
    else if (l.prev && tryBuyer(l.prev.c, l.prev.b)) { buyer = l.prev.c; fee = l.prev.b; if (l.bidder) inbox(state, l.bidder, 'Auction lost', `Your winning bid for ${l.name} couldn't go through (not enough money, a full squad, a ban, or a connection with the seller), so he went to the next bidder.`, now); }
    close();
    if (buyer) { transfer(state, l.seller, buyer, l.pid, fee, now, 'auction'); done.push(lid); }
    else inbox(state, l.seller, 'Auction ended without a sale', `Nobody won the auction for ${l.name}${l.bidder ? ' (the bids could not go through)' : ''}. He stays at the club.`, now);
  }
  return done;
}

// ---------- Direct offers and trades ----------

export function offerValueOk(state, o, now = Date.now()) {
  const seller = state.squads[o.to] || {}, buyer = state.squads[o.from] || {};
  const p = seller[o.pid];
  if (!p) return 'The player is no longer at that club.';
  const give = (o.give || []).map(id => buyer[id]).filter(Boolean);
  if (give.length !== (o.give || []).length) return 'A player in the swap is no longer at the club.';
  const giveVal = give.reduce((s, x) => s + x.val, 0);
  if ((o.amt || 0) + giveVal < p.val * MIN_FRACTION) return `Offers must be worth at least half the player's value (${money(p.val * MIN_FRACTION)}).`;
  if (give.length && p.val < giveVal * MIN_FRACTION) return 'The players offered are worth far more than the player wanted, which looks like a giveaway.';
  if (p.jd && now - p.jd < COOLDOWN_MS) return `${fullName(p)} joined less than 7 days ago and can't be sold yet.`;
  return null;
}

export function processOffers(state, now) {
  for (const oid of Object.keys(state.offers || {})) {
    const o = state.offers[oid];
    if (!o || !o.from || !o.to) { delete state.offers[oid]; continue; }
    if (o.st === 'open' && now - o.at > OFFER_MS) { o.st = 'expired'; inbox(state, o.from, 'Offer expired', `${state.clubs[o.to].name} didn't answer your offer for ${o.name || 'a player'}.`, now); continue; }
    if (o.st === 'open' && aiRuns(state, o.to)) aiAnswer(state, o, now);
    if (o.st === 'accepted') executeOffer(state, o, now);
    if (['done', 'failed', 'rejected', 'expired', 'withdrawn'].includes(o.st) && now - (o.closed || o.at) > 3 * DAY) delete state.offers[oid];
  }
}
function aiAnswer(state, o, now) {
  const sq = state.squads[o.to] || {};
  const p = sq[o.pid];
  if (!p) { o.st = 'failed'; o.note = 'The player has left the club.'; o.closed = now; return; }
  const give = (o.give || []).map(id => (state.squads[o.from] || {})[id]).filter(Boolean);
  const worth = (o.amt || 0) + give.reduce((s, x) => s + x.val * 0.9, 0);
  const top = Object.values(sq).sort((a, b) => b.ovr - a.ovr).slice(0, 5).map(x => x.id);
  const need = top.includes(p.id) ? 1.4 : 1.1;
  if (worth >= p.val * need && Object.keys(sq).length > ECON.squadMin && (!give.length || Object.keys(sq).length + give.length - 1 <= 26)) { o.st = 'accepted'; o.closed = now; }
  else { o.st = 'rejected'; o.closed = now; o.note = `${state.clubs[o.to].name} want around ${money(p.val * need)} for ${fullName(p)}.`; inbox(state, o.from, 'Offer rejected', o.note, now); }
}
function executeOffer(state, o, now) {
  o.closed = now;
  const bad = offerValueOk(state, o, now);
  const fail = why => { o.st = 'failed'; o.note = why; inbox(state, o.from, 'Deal fell through', why, now); inbox(state, o.to, 'Deal fell through', why, now); };
  if (bad) return fail(bad);
  if (connected(state, o.from, o.to)) return fail('This deal was blocked because the two clubs appear to be run from the same device.');
  const give = o.give || [];
  const nTo = Object.keys(state.squads[o.to]).length - 1 + give.length, nFrom = Object.keys(state.squads[o.from]).length + 1 - give.length;
  if (nTo < ECON.squadMin || nFrom < ECON.squadMin || nTo > ECON.squadMax || nFrom > ECON.squadMax) return fail(`Both squads must stay between ${ECON.squadMin} and ${ECON.squadMax} players.`);
  if ((o.amt || 0) > 0 && !canPay(state, o.from, o.amt)) return fail(`${state.clubs[o.from].name} can't pay the fee (or have a transfer ban).`);
  if (state.private[o.from].ban) return fail(`${state.clubs[o.from].name} have a transfer ban.`);
  transfer(state, o.to, o.from, o.pid, o.amt || 0, now, give.length ? 'trade' : 'direct offer');
  for (const id of give) if (state.squads[o.from][id]) transfer(state, o.from, o.to, id, 0, now, 'trade');
  o.st = 'done';
}

// ---------- Free agents ----------

export function signFreeAgents(state, requests, now) {
  // requests: [{ cid, pid, w, yrs, at }]. The best wage offer for each player wins.
  const by = {};
  for (const r of requests) (by[r.pid] = by[r.pid] || []).push(r);
  const results = [];
  for (const pid in by) {
    const p = state.market.free[pid];
    const list = by[pid].sort((a, b) => b.w - a.w || a.at - b.at);
    if (!p) { list.forEach(r => results.push([r, 'That player has already signed for another club.'])); continue; }
    let signed = false;
    for (const r of list) {
      if (signed) { results.push([r, `${fullName(p)} chose another club's offer.`]); continue; }
      const pv = state.private[r.cid];
      const bonus = Math.round(r.w * 2);
      if (r.w < p.ask) { results.push([r, `${fullName(p)} wants at least ${money(p.ask)} a week.`]); continue; }
      if (pv.ban) { results.push([r, 'Your club has a transfer ban because of debt.']); continue; }
      if (Object.keys(state.squads[r.cid]).length >= ECON.squadMax) { results.push([r, `Your squad is full (${ECON.squadMax} players).`]); continue; }
      if (pv.bal < bonus) { results.push([r, `The signing bonus is ${money(bonus)}, more than the club has.`]); continue; }
      delete state.market.free[pid];
      delete p.ask; delete p.fa;
      p.club = r.cid; p.jd = now; p.con = { w: Math.round(r.w), e: state.meta.season + Math.max(1, Math.min(3, r.yrs || 1)) - 1 };
      state.squads[r.cid][pid] = p;
      ledger(state, r.cid, `Signing bonus: ${fullName(p)}`, -bonus, now);
      inbox(state, r.cid, `${fullName(p)} has signed`, `${fullName(p)} (${p.pos}, ${p.age}, rated ${p.ovr}) has joined on ${money(r.w)} a week.`, now);
      news(state, `Free agent ${fullName(p)} signs for ${state.clubs[r.cid].name}.`, [r.cid], now);
      results.push([r, null]);
      signed = true;
    }
  }
  return results;
}

// Keep a pool of unattached players so the market never dries up.
export function topUpFreeAgents(state, now, newId) {
  const free = state.market.free;
  for (const pid of Object.keys(free)) if (now - (free[pid].fa || now) > 12 * DAY) { delete free[pid]; delete state.hidden.p[pid]; }
  const ovrs = Object.values(state.squads).flatMap(sq => Object.values(sq).map(p => p.ovr)).sort((a, b) => a - b);
  const q = f => ovrs[Math.floor(ovrs.length * f)] || 45;
  const target = 24 + 4 * Object.keys(state.leagues).length;
  let n = Object.keys(free).length, made = 0;
  while (n < target && made < 12) {
    const id = newId(state, 'p');
    const quality = q(0.15 + rand() * 0.65) + (chance(0.08) ? 6 : 0);
    const { p, h } = makePlayer(id, { quality, now, season: state.meta.season, age: chance(0.3) ? randInt(29, 33) : undefined });
    p.club = null; p.ask = wageDemand(p); p.fa = now; p.con = null;
    free[id] = p; state.hidden.p[id] = h;
    n++; made++;
  }
}

// ---------- Computer clubs on the market (once a day) ----------

function needs(state, cid) {
  const sq = Object.values(state.squads[cid] || {});
  const by = {};
  for (const g of Object.keys(GROUPS)) by[g] = sq.filter(p => groupOf(p.pos) === g && !p.inj).sort((a, b) => b.ovr - a.ovr);
  const want = { GK: 2, CB: 4, FB: 3, CM: 5, WG: 3, ST: 3 };
  return { by, want, size: sq.length, eleventh: sq.map(p => p.ovr).sort((a, b) => b - a)[10] || 0 };
}
export function aiMarket(state, now) {
  const bids = [];
  const aiClubs = Object.keys(state.clubs).filter(c => !state.clubs[c].mgr);
  // Selling: trim big squads, now and then put a fringe player up.
  for (const cid of aiClubs) {
    const sq = Object.values(state.squads[cid] || {});
    const listed = sq.filter(p => state.market.byp[p.id]).length;
    if (listed >= 2) continue;
    const sorted = sq.slice().sort((a, b) => a.ovr - b.ovr);
    let pick1 = null;
    if (sq.length > 25) pick1 = sorted[0];
    else if (sq.length > 20 && chance(0.08)) pick1 = sorted[randInt(0, Math.min(6, sorted.length - 1))];
    if (pick1 && !canList(state, cid, pick1.id, roundNice(pick1.val * 0.85), now)) makeListing(state, cid, pick1.id, roundNice(Math.max(pick1.val * 0.85, pick1.val * MIN_FRACTION)), now);
  }
  // Buying: bid on auctions closing within about a day that fill a real need, never above 115% of value.
  const used = new Set();
  const list = Object.entries(state.market.list).filter(([, l]) => endsAt(l) - now < 30 * HOUR && endsAt(l) > now);
  for (const [lid, l] of list) {
    const p = state.squads[l.seller] && state.squads[l.seller][l.pid];
    if (!p) continue;
    const amount = nextBid(l);
    if (amount > p.val * 1.15) continue;
    let best = null, bs = 0;
    for (const cid of aiClubs) {
      if (used.has(cid) || cid === l.seller || l.bidder === cid) continue;
      const pv = state.private[cid];
      const w = wageBill(state, cid);
      if (pv.ban || pv.bal - amount < 4 * (w.players + w.staff) || amount > pv.bal * 0.35) continue;
      const nd = needs(state, cid);
      if (nd.size >= 26) continue;
      const g = groupOf(p.pos);
      const have = nd.by[g];
      const gain = (have.length < nd.want[g] ? 4 : 0) + (p.ovr - Math.max(nd.eleventh, have[Math.min(have.length - 1, 1)] ? have[Math.min(have.length - 1, 1)].ovr : 0));
      if (gain > bs && gain >= 2) { bs = gain; best = cid; }
    }
    if (best && chance(0.7)) { used.add(best); bids.push({ lid, cid: best, amount }); }
  }
  // Short-handed computer clubs sign a free agent.
  for (const cid of aiClubs) {
    const size = Object.keys(state.squads[cid] || {}).length;
    if (size >= 19) continue;
    const pv = state.private[cid];
    const fa = Object.values(state.market.free).filter(p => p.ask * 3 < pv.bal).sort((a, b) => b.ovr - a.ovr)[0];
    if (fa) signFreeAgents(state, [{ cid, pid: fa.id, w: fa.ask, yrs: 1, at: now }], now);
  }
  return bids;
}
export { HOUR, DAY };
