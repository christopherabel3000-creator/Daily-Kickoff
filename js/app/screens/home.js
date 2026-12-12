// Home: your club at a glance, the next match, the lineup lock, alerts, and the last result.
import { esc, when, dayAndTime, fmtDuration, ordinal, plural, money, vals, arr, section, clubName } from '../ui.js';
import * as D from '../data.js';
import { fullName } from '../../engine/players.js';
import { endsAt } from '../../engine/market.js';

export default {
  async render(app) {
    await app.loadCore();
    const c = app.myClub(), s = app.sched;
    const pos = D.position(app);
    const league = (app.leagues[c.lid] || {}).name || '';
    const now = app.now();
    const today = await D.matchOn(app, s.idx);
    const info = D.dayInfo(app, s.idx);
    const live = app.liveH && (app.liveH.status === 'pre' || app.liveH.status === 'live') ? app.liveH : null;
    const myLive = live && today && live.fx && live.fx[today.fid];
    const [saved, pv, players, myRes, offers, fr, list] = await Promise.all([
      app.load(`plans/${app.cid}`, 20000), D.privateData(app), D.squad(app), D.myResults(app), app.load('offers', 30000), app.load('friendlies', 30000), app.load('market/list', 30000),
    ]);
    // The next match.
    let next = '';
    const opp = today ? (today.h === app.cid ? today.a : today.h) : null;
    const where = today ? (today.h === app.cid ? 'at home' : 'away') : '';
    const what = D.codeLabel(app, s.code);
    if (myLive) {
      const sc = (await app.load('live/sc', 0)) || {};
      const x = sc[today.fid] || { h: 0, a: 0, c: '' };
      next = `<p class="big">${live.status === 'pre' ? 'Kickoff is coming up' : 'Your match is live'}: ${esc(clubName(app, today.h))} ${live.status === 'pre' ? 'against' : `${x.h}, ${esc(clubName(app, today.a))} ${x.a}`}${live.status === 'pre' ? ` ${esc(clubName(app, today.a))}` : ''}${x.c && live.status === 'live' ? ` (${esc(x.c)})` : ''}.</p><p><button type="button" data-go="match">Listen live</button></p>`;
    } else if (today) {
      const lockText = now < s.lockAt ? `Lineups lock at ${when(s.lockAt)}, in ${fmtDuration(s.lockAt - now)}.` : 'Lineups are locked.';
      next = `<p class="big">${D.dayName(app, info)}: ${esc(what)}. ${esc(clubName(app, opp))}, ${where}.</p><p>${lockText} Kickoff ${when(s.kickoffAt)}.</p>
        <p>${saved && saved.at ? `You last saved your lineup ${new Date(saved.at).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} Eastern.` : 'You haven\'t saved a lineup yet, so your assistant will pick the strongest eleven.'}${pv.set && pv.set.autoXI ? ' Your assistant picks a rested eleven each day.' : ''}</p>
        <p><button type="button" data-go="tactics">${now < s.lockAt ? 'Set lineup, tactics and orders' : 'See your lineup'}</button></p>`;
    } else {
      next = `<p class="big">${D.dayName(app, info)}: ${esc(what || 'no match')}.</p><p>${s.code && s.code[0] === 'C' ? (arr(app.cup && app.cup.alive).includes(app.cid) || arr(app.cup && app.cup.byes).includes(app.cid) ? 'You have a bye in this round.' : 'You are out of the cup, so there\'s no match for you today.') : 'No match for you today.'} Training goes on as normal.</p>`;
      const up = await D.upcoming(app, 4);
      const n = up.find(u => u.m);
      if (n) next += `<p>Your next match: ${D.dayName(app, n.info)}, ${esc(D.codeLabel(app, n.info.code))}, ${esc(clubName(app, n.m.h === app.cid ? n.m.a : n.m.h))} ${n.m.h === app.cid ? 'at home' : 'away'}.</p>`;
    }
    // Things that need attention.
    const alerts = [];
    const inj = players.filter(p => p.inj), sus = players.filter(p => p.sus > 0);
    if (inj.length) alerts.push(`Injured: ${inj.map(p => `${esc(fullName(p))} (about ${plural(p.inj.d, 'day')})`).join(', ')}.`);
    if (sus.length) alerts.push(`Suspended: ${sus.map(p => `${esc(fullName(p))} (${plural(p.sus, 'match', 'matches')})`).join(', ')}.`);
    const tired = players.filter(p => !p.inj && (p.cond ?? 100) < 70);
    if (tired.length >= 3) alerts.push(`${plural(tired.length, 'player is', 'players are')} tired (under 70% fitness). Think about rotating.`);
    const expiring = players.filter(p => p.con && p.con.e <= D.season(app));
    if (expiring.length) alerts.push(`${plural(expiring.length, 'contract ends', 'contracts end')} this season. Renew on each player's page or they leave in the summer.`);
    const inOffers = Object.values(offers || {}).filter(o => o.to === app.cid && o.st === 'open');
    if (inOffers.length) alerts.push(`<button type="button" class="link" data-go="transfers" data-id="offers">${plural(inOffers.length, 'offer', 'offers')} for your players</button> waiting for an answer.`);
    const invites = Object.values(fr || {}).filter(f => f.to === app.cid && f.st === 'pending');
    if (invites.length) alerts.push(`<button type="button" class="link" data-go="news">${plural(invites.length, 'friendly invitation', 'friendly invitations')}</button> waiting.`);
    const outbid = Object.values(list || {}).filter(l => l.prev && l.prev.c === app.cid && l.bidder !== app.cid && endsAt(l) > now);
    if (outbid.length) alerts.push(`You've been outbid on ${outbid.map(l => esc(l.name)).join(', ')}.`);
    const mine = Object.values(list || {}).filter(l => l.seller === app.cid);
    if (mine.length) alerts.push(`On the transfer list: ${mine.map(l => `${esc(l.name)} (${l.bid ? `highest bid ${money(l.bid)}` : 'no bids yet'})`).join(', ')}.`);
    for (const [k, pj] of Object.entries(pv.proj || {})) alerts.push(`${k === 'stadium' ? `${pj.seats.toLocaleString('en-US')} new seats` : { tr: 'Training ground upgrade', yo: 'Youth academy upgrade', me: 'Medical centre upgrade' }[k]} finishes ${pj.done <= now ? 'tonight' : `in ${fmtDuration(pj.done - now)}`}.`);
    if (pv.ban) alerts.push('The club has a transfer ban because of debt.');
    const inbox = Object.entries(pv.inbox || {}).sort((a, b) => b[1].at - a[1].at);
    let seen = 0; try { seen = +(localStorage.getItem(`dk.inboxSeen.${app.cid}`) || 0); } catch { seen = 0; }
    const unread = inbox.filter(([, m]) => m.at > seen).length;
    if (unread) alerts.push(`<button type="button" class="link" data-go="news" data-id="inbox">${plural(unread, 'new message', 'new messages')} in your inbox</button>.`);
    const last = myRes[0];
    const lastHtml = last ? `<p>${esc(D.codeLabel(app, arr(app.calendar.days)[last.day]) || '')}: ${esc(clubName(app, last.h))} ${last.hs}, ${esc(clubName(app, last.a))} ${last.as}${last.pens ? ` (${last.pens[0]}–${last.pens[1]} on penalties)` : last.et ? ' after extra time' : ''}.${last.sc && arr(last.sc).length ? ` Goals: ${arr(last.sc).map(g => `${esc(g[1])} ${esc(g[0])}`).join(', ')}.` : ''}</p><p><button type="button" data-go="match" data-id="${esc(last.fid)}">Match report and replay</button></p>` : '<p>No matches played yet this season.</p>';
    const practice = app.store.mode === 'practice' ? section('Practice clock', `<p>Practice time: ${dayAndTime(now)}.</p><div class="actions">${app.store.bc ? '<button type="button" data-go="match">Listen to the matches</button>' : `<button type="button" data-act="pkick">Lock lineups and kick off now</button><button type="button" data-act="pjump">Move to 20 minutes before the next lock</button>`}<button type="button" data-go="more">Clock and speed settings</button></div>`) : '';
    return `<h2>${esc(c.name)}</h2>
      <p>${pos ? `${ordinal(pos.pos)} of ${pos.of} in the ${esc(league)}, ${plural(pos.row.pts, 'point')} from ${plural(pos.row.p, 'match', 'matches')}.` : esc(league)} Season ${D.season(app)}. Balance ${money(pv.bal || 0)}.</p>
      ${section('Next match', next)}
      ${practice}
      ${section('Needs your attention', alerts.length ? `<ul>${alerts.map(a => `<li>${a}</li>`).join('')}</ul>` : '<p>Nothing urgent.</p>')}
      ${section('Last result', lastHtml)}`;
  },
  acts: {
    pkick: async app => { if (app.store.bc) return; app.store.kickoffNow(); app.announce('Lineups are locked. Kickoff in a few seconds.'); app.go('match'); },
    pjump: async app => { app.store.jumpToLock(); await app.loadCore(true); app.announce(`The practice clock now reads ${dayAndTime(app.store.now())}.`); app.rerender(); },
  },
};
