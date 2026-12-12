// News from around the world, your club's inbox, and friendlies against other managers.
import { esc, plural, arr, vals, tabs, select, section, fmtAgo, clubName } from '../ui.js';
import * as D from '../data.js';

const SV = { '.sv': 'timestamp' };

export default {
  async render(app, arg) {
    if (arg && !app.tab.news) app.tab.news = arg;
    const tab = app.tab.news || 'news';
    const head = `<h2>News</h2>${tabs([['news', 'Around the world'], ['inbox', 'Your inbox'], ['friendlies', 'Friendlies']], tab)}`;
    if (tab === 'inbox') return head + await inbox(app);
    if (tab === 'friendlies') return head + await friendlies(app);
    const n = Object.entries((await app.load('news', 30000)) || {}).sort((a, b) => b[1].at - a[1].at).slice(0, 60);
    return head + (n.length ? `<ul class="feed">${n.map(([, x]) => `<li><span class="muted">${fmtAgo(app.now() - x.at)}:</span> ${esc(x.t)}</li>`).join('')}</ul>` : '<p>No news yet.</p>');
  },
  acts: {
    del: async (app, el) => { if (await app.write({ [`private/${app.cid}/inbox/${el.dataset.id}`]: null }, 'Message deleted.')) app.rerender(); },
    faccept: async (app, el) => { if (await app.write({ [`friendlies/${el.dataset.id}/st`]: 'accepted' }, app.store.mode === 'online' ? 'Friendly accepted. It is arranged within about 15 minutes.' : 'Friendly accepted.')) app.rerender(); },
    fdecline: async (app, el) => { if (await app.write({ [`friendlies/${el.dataset.id}/st`]: 'declined' }, 'Friendly declined.')) app.rerender(); },
    fcancel: async (app, el) => { if (await app.write({ [`friendlies/${el.dataset.id}/st`]: 'cancelled' }, 'Challenge withdrawn.')) app.rerender(); },
  },
  forms: {
    challenge: async (app, f, d) => {
      if (!d['fr-club']) return app.announce('Choose a club to challenge.');
      const fid = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      if (await app.write({ [`friendlies/${fid}`]: { from: app.cid, to: d['fr-club'], mode: d['fr-mode'], st: 'pending', at: SV } }, `Challenge sent to ${clubName(app, d['fr-club'])}.`)) app.rerender();
    },
  },
};

async function inbox(app) {
  const pv = await D.privateData(app);
  const msgs = Object.entries(pv.inbox || {}).sort((a, b) => b[1].at - a[1].at);
  let seen = 0; try { seen = +(localStorage.getItem(`dk.inboxSeen.${app.cid}`) || 0); } catch { seen = 0; }
  if (msgs.length) { try { localStorage.setItem(`dk.inboxSeen.${app.cid}`, String(msgs[0][1].at)); } catch { /* fine */ } }
  return msgs.length ? `<ul class="cards">${msgs.map(([k, m]) => `<li><h3>${m.at > seen ? '<span class="new-tag">New: </span>' : ''}${esc(m.t)}</h3><p class="muted">${fmtAgo(app.now() - m.at)}</p><p>${esc(m.b)}</p><button type="button" data-act="del" data-id="${esc(k)}">Delete this message</button></li>`).join('')}</ul>` : '<p>Your inbox is empty.</p>';
}

async function friendlies(app) {
  const all = Object.entries((await app.load('friendlies', 15000)) || {});
  const others = Object.entries(app.clubs).filter(([cid, c]) => cid !== app.cid && c.mgr && !c.cpu).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const invites = all.filter(([, f]) => f.to === app.cid && f.st === 'pending');
  const mine = all.filter(([, f]) => f.from === app.cid && f.st === 'pending');
  const sched = all.filter(([, f]) => (f.from === app.cid || f.to === app.cid) && (f.st === 'scheduled' || f.st === 'accepted'));
  const played = all.filter(([, f]) => (f.from === app.cid || f.to === app.cid) && ['played', 'declined', 'expired', 'cancelled'].includes(f.st)).sort((a, b) => (b[1].closed || b[1].at) - (a[1].closed || a[1].at));
  const mode = m => (m === 'live' ? 'live' : 'instant');
  const form = others.length ? `<form data-form="challenge" class="stack-form">
      ${select('fr-club', 'Club to challenge', [['', 'Choose a club'], ...others.map(([cid, c]) => [cid, `${c.name} (${c.mgrName || 'manager'})`])], '')}
      ${select('fr-mode', 'Type', [['instant', 'Instant: played within about 15 minutes, with full commentary to replay'], ['live', 'Live: played at 6:00 PM on the next day both clubs are free']], 'instant')}
      <button type="submit">Send challenge</button></form>` : '<p>No other clubs have managers yet. Invite a friend to join the game!</p>';
  return `<p>Friendlies are just for fun: no injuries, suspensions, tiredness or effect on the table.</p>
    ${section('Challenge a friend', form)}
    ${section('Invitations', invites.length ? `<ul class="plain">${invites.map(([id, f]) => `<li>${esc(clubName(app, f.from))} want a ${mode(f.mode)} friendly. <button type="button" data-act="faccept" data-id="${esc(id)}">Accept</button> <button type="button" data-act="fdecline" data-id="${esc(id)}">Decline</button></li>`).join('')}</ul>` : '<p>None.</p>')}
    ${section('Your challenges', mine.length ? `<ul class="plain">${mine.map(([id, f]) => `<li>${mode(f.mode)} friendly against ${esc(clubName(app, f.to))}, waiting for an answer. <button type="button" data-act="fcancel" data-id="${esc(id)}">Withdraw</button></li>`).join('')}</ul>` : '<p>None.</p>')}
    ${sched.length ? section('Arranged', `<ul class="plain">${sched.map(([, f]) => `<li>${esc(clubName(app, f.from))} v ${esc(clubName(app, f.to))}: ${f.st === 'scheduled' ? `live at 6:00 PM on ${esc(D.dayName(app, D.dayInfo(app, f.day)))}` : 'being arranged'}.</li>`).join('')}</ul>`) : ''}
    ${section('Recent', played.length ? `<ul class="plain">${played.slice(0, 12).map(([id, f]) => `<li>${esc(clubName(app, f.from))} v ${esc(clubName(app, f.to))}: ${f.st === 'played' && f.res ? `${arr(f.res)[0]}–${arr(f.res)[1]} <button type="button" class="link" data-go="match" data-id="${esc(f.fid || `F_${id}`)}">Replay</button>` : esc(f.st)}</li>`).join('')}</ul>` : '<p>None yet.</p>')}`;
}
