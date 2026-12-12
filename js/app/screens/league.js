// Leagues: tables, fixtures and results, the cup, player stats, awards and the Hall of Fame.
import { esc, money, plural, arr, vals, tabs, select, section, table, clubBtn, clubName, ordinal } from '../ui.js';
import * as D from '../data.js';
import { childrenOf, cupRoundName, PROMOTE_PER_CHILD } from '../../engine/world.js';
import { fullName } from '../../engine/players.js';

function leagueOptions(app) {
  return Object.entries(app.leagues).sort((a, b) => a[1].tier - b[1].tier || a[1].idx - b[1].idx).map(([lid, l]) => [lid, l.name]);
}

export default {
  async render(app) {
    await app.loadCore();
    const tab = app.tab.league || 'table';
    const lid = app.tab.leagueLid || app.myClub().lid;
    const head = `<h2>League</h2>${tabs([['table', 'Tables'], ['fixtures', 'Fixtures and results'], ['cup', 'Cup'], ['stats', 'Player stats'], ['awards', 'Awards and Hall of Fame']], tab)}`;
    const pickLeague = select('lg-lid', 'League', leagueOptions(app), lid, { attrs: ' data-change="lid"' });
    if (tab === 'table') return head + `<div class="grid">${pickLeague}</div>` + tableView(app, lid);
    if (tab === 'fixtures') return head + `<div class="grid">${pickLeague}${await dayPicker(app)}</div>` + await fixturesView(app, lid);
    if (tab === 'cup') return head + await cupView(app);
    if (tab === 'stats') return head + `<div class="grid">${pickLeague}</div>` + await statsView(app, lid);
    return head + await awardsView(app);
  },
  changes: {
    lid: (app, el) => { app.tab.leagueLid = el.value; app.rerender(); },
    md: (app, el) => { app.tab.leagueDay = +el.value; app.rerender(); },
  },
};

function tableView(app, lid) {
  const L = app.leagues[lid];
  if (!L) return '<p>No league selected.</p>';
  const rows = D.table(app, lid);
  const up = L.parent ? PROMOTE_PER_CHILD : 0;
  const down = childrenOf({ leagues: app.leagues }, lid).length * PROMOTE_PER_CHILD;
  const zone = i => (i === 0 ? ' (top)' : i < up ? ' (promotion place)' : i >= rows.length - down ? ' (relegation place)' : '');
  const note = [up ? `The top ${up} go up to the ${esc((app.leagues[L.parent] || {}).name)}.` : 'The top club are national champions.', down ? `The bottom ${down} go down.` : 'Nobody goes down from here yet.'].join(' ');
  return `<p>${note}</p>${table(`${esc(L.name)}, season ${D.season(app)}`, ['Club', 'Position', 'Played', 'Won', 'Drawn', 'Lost', 'For', 'Against', 'Goal difference', 'Points', 'Form'],
    rows.map((r, i) => [`${clubBtn(app, r.cid)}${zone(i)}`, ordinal(i + 1), r.p, r.w, r.d, r.l, r.gf, r.ga, r.gf - r.ga > 0 ? `+${r.gf - r.ga}` : r.gf - r.ga, r.pts, esc((r.form || '').split('').join(' ')) || '–']),
    { rowCls: i => (rows[i].cid === app.cid ? 'mine' : '') })}`;
}

function leagueDayIndex(app, n) { return arr(app.calendar.days).indexOf(`L${n}`); }
async function dayPicker(app) {
  const days = arr(app.calendar.days);
  let cur = app.tab.leagueDay;
  if (!cur) { const nextL = days.slice(app.sched.idx).find(c => c[0] === 'L'); cur = nextL ? +nextL.slice(1) : 30; app.tab.leagueDay = cur; }
  return select('lg-md', 'Match day', Array.from({ length: 30 }, (_, i) => { const idx = leagueDayIndex(app, i + 1); const info = D.dayInfo(app, idx); return [i + 1, `Match day ${i + 1}${info.kickoffAt ? ` (${new Date(info.kickoffAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })})` : ''}`]; }), cur, { attrs: ' data-change="md"' });
}
async function fixturesView(app, lid) {
  const n = app.tab.leagueDay || 1;
  const fx = (await D.fixtures(app))[`d${n}`] || {};
  const res = await D.results(app);
  const list = Object.entries(fx).filter(([, f]) => f.lid === lid);
  if (!list.length) return '<p>No fixtures.</p>';
  return `<ul class="plain">${list.map(([fid, f]) => { const r = res[fid]; return `<li>${clubBtn(app, f.h)} ${r ? `${r.hs}, ` : 'against '}${clubBtn(app, f.a)}${r ? ` ${r.as} <button type="button" class="link" data-go="match" data-id="${esc(fid)}">Report</button>` : ''}</li>`; }).join('')}</ul>`;
}

async function cupView(app) {
  const cup = app.cup || {};
  const R = cup.rounds || 1;
  const fx = await D.fixtures(app);
  const res = await D.results(app);
  const days = arr(app.calendar.days);
  const out = [];
  const alive = arr(cup.alive), byes = arr(cup.byes);
  const mine = cup.winner === app.cid ? 'You won the cup!' : alive.includes(app.cid) || byes.includes(app.cid) ? 'You are still in the cup.' : cup.round > 1 || Object.values(res).some(r => r.comp === 'C' && (r.h === app.cid || r.a === app.cid)) ? 'You are out of the cup.' : 'You are in the cup.';
  for (let r = 1; r <= R; r++) {
    const list = Object.entries(fx[`c${r}`] || {});
    const idx = days.indexOf(`C${r}`);
    const info = D.dayInfo(app, idx);
    const when = info.kickoffAt ? new Date(info.kickoffAt).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' }) : '';
    out.push(section(`${cupRoundName(r, R).charAt(0).toUpperCase()}${cupRoundName(r, R).slice(1)}${when ? `, ${when}` : ''}`, list.length ? `<ul class="plain">${list.map(([fid, f]) => { const x = res[fid]; return `<li>${clubBtn(app, f.h)} ${x ? `${x.hs}, ` : 'against '}${clubBtn(app, f.a)}${x ? ` ${x.as}${x.pens ? ` (${x.pens[0]}–${x.pens[1]} on penalties)` : x.et ? ' after extra time' : ''} <button type="button" class="link" data-go="match" data-id="${esc(fid)}">Report</button>` : ''}</li>`; }).join('')}</ul>${r === 1 && byes.length && cup.round === 1 ? `<p>Byes to round 2: ${byes.map(c => esc(clubName(app, c))).join(', ')}.</p>` : ''}` : '<p>The draw is made after the previous round.</p>'));
  }
  return `<p>${mine} Single matches; level games go to extra time and penalties. ${cup.winner ? `Winners this season: ${esc(clubName(app, cup.winner))}.` : ''}</p>${out.join('')}`;
}

async function statsView(app, lid) {
  const L = app.leagues[lid];
  const squads = await Promise.all(arr(L.clubs).map(cid => app.load(`squads/${cid}`, 60000).then(sq => vals(sq || {}).map(p => ({ p, cid })))));
  const all = squads.flat();
  const top = (f, n = 10) => all.filter(x => f(x.p) > 0).sort((a, b) => f(b.p) - f(a.p)).slice(0, n);
  const apps = p => ((p.st && p.st.apps) || 0) + ((p.st && p.st.sub) || 0);
  const goals = top(p => (p.st || {}).g || 0), assists = top(p => (p.st || {}).a || 0);
  const rated = all.filter(x => apps(x.p) >= 5).sort((a, b) => b.p.st.rs / apps(b.p) - a.p.st.rs / apps(a.p)).slice(0, 10);
  const name = x => `<button type="button" class="link" data-act="player" data-id="${esc(x.p.id)}" data-club="${esc(x.cid)}">${esc(fullName(x.p))}</button>`;
  return `${table(`Top scorers, ${esc(L.name)}`, ['Player', 'Club', 'Goals', 'Expected goals'], goals.map(x => [name(x), esc(clubName(app, x.cid)), x.p.st.g, (x.p.st.xg || 0).toFixed(1)]))}
    ${table(`Most assists, ${esc(L.name)}`, ['Player', 'Club', 'Assists', 'Expected assists'], assists.map(x => [name(x), esc(clubName(app, x.cid)), x.p.st.a, (x.p.st.xa || 0).toFixed(1)]))}
    ${table(`Best average ratings (5 or more appearances), ${esc(L.name)}`, ['Player', 'Club', 'Average rating', 'Appearances'], rated.map(x => [name(x), esc(clubName(app, x.cid)), (x.p.st.rs / apps(x.p)).toFixed(2), apps(x.p)]))}`;
}

async function awardsView(app) {
  const [awards, hall] = await Promise.all([app.load('awards', 300000), app.load('hall', 300000)]);
  const seasons = Object.keys(awards || {}).sort((a, b) => +b.slice(1) - +a.slice(1));
  const hallRows = Object.entries(hall || {}).sort((a, b) => +b[0].slice(1) - +a[0].slice(1)).map(([s, h]) => [`Season ${s.slice(1)}`, h.champ ? `${esc(h.champ.name)}${h.champ.mgr ? ` (${esc(h.champ.mgr)})` : ''}` : '–', h.cup ? esc(h.cup.name) : '–', h.top ? `${esc(h.top.name)}, ${h.top.g}` : '–']);
  return `${section('Hall of Fame', hallRows.length ? table('Champions and cup winners', ['Season', 'Premier Division champions', 'Cup winners', 'Top scorer'], hallRows) : '<p>The first champions are crowned at the end of season 1.</p>')}
    ${seasons.map(s => section(`Season ${s.slice(1)} awards`, `<ul>${Object.values((awards[s] || {}).leagues || {}).sort((a, b) => a.tier - b.tier).map(a => `<li><strong>${esc(a.name)}</strong>: champions ${esc(a.champion.name)} (${a.champion.pts} points)${a.topScorer ? `; top scorer ${esc(a.topScorer.name)} (${esc(a.topScorer.club)}, ${a.topScorer.g})` : ''}${a.player ? `; player of the season ${esc(a.player.name)} (${esc(a.player.club)})` : ''}${a.young ? `; young player ${esc(a.young.name)} (${esc(a.young.club)})` : ''}.</li>`).join('')}</ul>`)).join('')}`;
}
