// The Match page: the live broadcast (commentary log, read out as it arrives, sounds, scores elsewhere,
// the table as it stands), match reports with full replays, and the day's results around the league.
import { esc, when, dayAndTime, fmtDuration, plural, arr, vals, table, select, section, clubName, ordinal } from '../ui.js';
import * as D from '../data.js';
import { addResult, sortTable } from '../../engine/world.js';
import { formationLabel } from '../../engine/tactics.js';

let stop = null, liveTree = null, follow = null, shown = new Set(), firstFill = true, crowdOn = false, clockNow = '';
let rp = null; // replay state

const PHASE = { pre: 'Before kickoff', '1H': 'First half', HT: 'Half-time', '2H': 'Second half', ET: 'Extra time', P: 'Penalty shootout', FT: 'Full time' };
const lines = (tree, fid) => Object.entries(((tree && tree.ln) || {})[fid] || {}).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [k, arr(v)]);
function lineItem(l, isNew) {
  const [, c, t, , , key] = l;
  return `<li class="${key ? 'key' : ''}${isNew ? ' new' : ''}"><span class="clk">${esc(c)}</span> ${esc(t)}</li>`;
}

export default {
  async render(app, arg) {
    await app.loadCore();
    app.liveH = await app.load('live/h', 5000);
    const lh = app.liveH;
    if (!arg && lh && (lh.status === 'pre' || lh.status === 'live')) return liveView(app, lh);
    if (arg) return report(app, arg);
    return overview(app);
  },
  after(app, arg) {
    const lh = app.liveH;
    if (!arg && lh && (lh.status === 'pre' || lh.status === 'live')) startLive(app);
  },
  leave(app) {
    if (stop) { stop(); stop = null; }
    stopReplay();
    if (crowdOn) { app.sound.stopCrowd(); crowdOn = false; }
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch { /* none */ }
  },
  changes: {
    follow: (app, el) => { follow = el.value; firstFill = true; shown = new Set(); fillLive(app, true); app.announce(`Following ${el.options[el.selectedIndex].text}.`); },
    read: (app, el) => { app.settings.read = el.value; app.saveSettings(); },
    sound: (app, el) => { app.settings.sound = el.checked; app.saveSettings(); if (!el.checked && crowdOn) { app.sound.stopCrowd(); crowdOn = false; } },
    rpspeed: (app, el) => { if (rp) { rp.speed = +el.value; if (rp.playing) { stopTimer(); schedule(app); } } },
  },
  acts: {
    score: app => {
      const fx = liveTree && liveTree.h && liveTree.h.fx && liveTree.h.fx[follow];
      if (!fx) return app.announce('No score yet.');
      const s = (liveTree.sc || {})[follow] || { h: 0, a: 0, c: '', ph: 'pre' };
      app.announce(s.ph === 'pre' ? `${fx.hn} against ${fx.an} hasn't kicked off yet.` : `${fx.hn} ${s.h}, ${fx.an} ${s.a}${s.pen ? `, penalties ${s.pen[0]} to ${s.pen[1]}` : ''}. ${s.ph === 'FT' ? 'Full time' : s.ph === 'HT' ? 'Half-time' : `${clockNow || s.c} ${PHASE[s.ph] ? `(${PHASE[s.ph].toLowerCase()})` : ''}`}.`);
    },
    elsewhere: app => {
      const t = liveTree;
      if (!t || !t.h) return;
      const fx = t.h.fx[follow];
      const others = Object.entries(t.h.fx).filter(([f, x]) => f !== follow && x.comp === fx.comp && (fx.comp !== 'L' || x.lid === fx.lid));
      app.announce(others.length ? others.map(([f, x]) => { const s = (t.sc || {})[f] || { h: 0, a: 0 }; return `${x.hn} ${s.h}, ${x.an} ${s.a}`; }).join('. ') : 'No other matches in this competition.');
    },
    play: app => { if (!rp) return; if (rp.playing) { rp.playing = false; stopTimer(); app.announce('Paused.'); } else { rp.playing = true; app.announce('Playing.'); schedule(app); } updatePlayBtn(); },
    restart: app => { if (!rp) return; stopTimer(); rp.i = 0; document.getElementById('rp-log').innerHTML = ''; rp.playing = true; updatePlayBtn(); app.announce('Replaying from the start.'); schedule(app); },
    full: () => { const s = document.getElementById('rp-full'); s.hidden = !s.hidden; const b = document.querySelector('[data-act="full"]'); if (b) b.setAttribute('aria-expanded', String(!s.hidden)); if (!s.hidden) s.querySelector('h3').focus(); },
    day: (app, el) => app.go('match', el.dataset.id),
  },
};

// ---------- Live ----------

async function liveView(app, lh) {
  const today = await D.matchOn(app, app.sched.idx);
  follow = today && lh.fx && lh.fx[today.fid] ? today.fid : Object.keys(lh.fx || {})[0] || null;
  const opts = Object.entries(lh.fx || {}).sort((a, b) => (a[0] === follow ? -1 : b[0] === follow ? 1 : 0)).map(([f, x]) => [f, `${x.hn} v ${x.an}${f === (today && today.fid) ? ' (your match)' : ''}`]);
  const s = app.settings;
  const intro = lh.status === 'pre' ? `<p id="lv-pre">Lineups are locked. Kickoff is at ${when(lh.kickoffAt)}${app.now() < lh.kickoffAt ? `, in ${fmtDuration(lh.kickoffAt - app.now())}` : ''}. Pre-match commentary starts a few minutes before.</p>` : '';
  return `<h2 id="lv-title">${esc(lh.label || 'Match day')}</h2>
    <p id="lv-score" class="big"></p>
    ${intro}
    <div class="actions"><button type="button" data-act="score">Hear the score</button><button type="button" data-act="elsewhere">Scores elsewhere</button></div>
    <div class="grid">
      ${opts.length > 1 ? select('lv-follow', 'Match to follow', opts, follow, { attrs: ' data-change="follow"' }) : ''}
      ${select('lv-read', 'Read out', [['all', 'Full commentary'], ['key', 'Key moments only'], ['off', 'Nothing']], s.read, { attrs: ' data-change="read"' })}
      <div class="check"><input type="checkbox" id="lv-sound" data-change="sound"${s.sound ? ' checked' : ''}><label for="lv-sound">Sound effects</label></div>
    </div>
    <section aria-labelledby="h-comm"><h3 id="h-comm">Commentary, newest first</h3><ol id="lv-log" class="log" reversed></ol></section>
    <section aria-labelledby="h-els"><h3 id="h-els">Scores around the grounds</h3><ul id="lv-scores" class="plain"></ul></section>
    <section aria-labelledby="h-tab" id="lv-tab-sec" hidden><h3 id="h-tab">The table as it stands</h3><div id="lv-table"></div></section>`;
}

function startLive(app) {
  firstFill = true; shown = new Set(); liveTree = null;
  stop = app.store.listen('live', tree => {
    const before = liveTree;
    liveTree = tree;
    if (!tree || !tree.h) return;
    if (before && before.h && before.h.status !== 'done' && tree.h.status === 'done') {
      app.announce('Full time everywhere.');
      const p = document.getElementById('lv-score');
      if (p) p.insertAdjacentHTML('afterend', `<p><button type="button" data-act="day" data-id="${esc(follow)}">Match report and replay</button></p>`);
    }
    fillLive(app, false, before);
  });
}

function fillLive(app, reset, before) {
  const t = liveTree;
  if (!t || !t.h || !follow) return;
  const fx = t.h.fx[follow];
  const sc = (t.sc || {})[follow] || { h: 0, a: 0, c: '', ph: 'pre' };
  const all0 = lines(t, follow);
  const lastClock = (all0.map(x => x[1][1]).filter(c => /'$/.test(c || '')).pop()) || sc.c;
  clockNow = lastClock;
  const $s = document.getElementById('lv-score');
  if ($s) $s.textContent = `${fx.hn} ${sc.h}, ${fx.an} ${sc.a}${sc.pen ? ` (penalties ${sc.pen[0]}–${sc.pen[1]})` : ''}. ${sc.ph === 'pre' ? 'Not started' : sc.ph === 'FT' ? 'Full time' : sc.ph === 'HT' ? 'Half-time' : `${lastClock} ${(PHASE[sc.ph] || '').toLowerCase()}`}.`;
  if (sc.ph !== 'pre') { const pre = document.getElementById('lv-pre'); if (pre) pre.remove(); }
  const $log = document.getElementById('lv-log');
  if (!$log) return;
  if (reset) $log.innerHTML = '';
  const all = all0;
  const fresh = all.filter(([k]) => !shown.has(k));
  const quiet = firstFill;
  firstFill = false;
  for (const [k, l] of fresh) {
    shown.add(k);
    $log.insertAdjacentHTML('afterbegin', lineItem(l, !quiet));
    if (quiet) continue;
    const key = !!l[5];
    if (app.settings.read === 'all' || (app.settings.read === 'key' && key)) app.speak(`${l[1] && l[1] !== 'Pre-match' ? `${l[1]} ` : ''}${l[2]}`);
    if (app.settings.sound && l[6]) app.sound.play(l[6], l[4] === -1 ? undefined : (fx.h === app.cid ? l[4] === 0 : fx.a === app.cid ? l[4] === 1 : true));
  }
  if (quiet && all.length && sc.ph !== 'pre') app.announce(`${fx.hn} ${sc.h}, ${fx.an} ${sc.a}, ${sc.ph === 'HT' ? 'half-time' : sc.c}.`);
  while ($log.children.length > 400) $log.removeChild($log.lastChild);
  // Crowd noise while the ball is in play.
  if (app.settings.sound && (sc.ph === '1H' || sc.ph === '2H' || sc.ph === 'ET') && !crowdOn) { app.sound.startCrowd(); crowdOn = true; }
  if (crowdOn && (sc.ph === 'HT' || sc.ph === 'FT')) { app.sound.stopCrowd(); crowdOn = false; }
  // Goals elsewhere in the same competition.
  if (before && before.sc && !quiet) {
    for (const [f, x] of Object.entries(t.h.fx)) {
      if (f === follow || x.comp !== fx.comp || (fx.comp === 'L' && x.lid !== fx.lid)) continue;
      const a = before.sc[f] || { h: 0, a: 0 }, b = (t.sc || {})[f] || { h: 0, a: 0 };
      if (b.h + b.a > a.h + a.a && app.settings.read !== 'off') app.speak(`Goal elsewhere: ${x.hn} ${b.h}, ${x.an} ${b.a}.`);
    }
  }
  const $sc = document.getElementById('lv-scores');
  if ($sc) {
    $sc.innerHTML = Object.entries(t.h.fx).filter(([f]) => f !== follow).sort((a, b) => (a[1].comp === fx.comp && a[1].lid === fx.lid ? -1 : 1) - (b[1].comp === fx.comp && b[1].lid === fx.lid ? -1 : 1)).map(([f, x]) => {
      const s = (t.sc || {})[f] || { h: 0, a: 0, c: '', ph: 'pre' };
      return `<li>${esc(x.hn)} ${s.h}, ${esc(x.an)} ${s.a} <span class="muted">(${s.ph === 'pre' ? 'not started' : s.ph === 'FT' ? 'full time' : s.ph === 'HT' ? 'half-time' : esc(s.c)})</span></li>`;
    }).join('');
  }
  if (fx.comp === 'L' && fx.lid && app.tables[fx.lid]) {
    const tab = JSON.parse(JSON.stringify(app.tables[fx.lid]));
    for (const [f, x] of Object.entries(t.h.fx)) { if (x.comp !== 'L' || x.lid !== fx.lid) continue; const s = (t.sc || {})[f]; if (s && s.ph !== 'pre') addResult(tab, x.h, x.a, s.h, s.a); }
    const rows = sortTable(tab, app.clubs);
    const sec = document.getElementById('lv-tab-sec');
    sec.hidden = false;
    document.getElementById('lv-table').innerHTML = table(`${esc((app.leagues[fx.lid] || {}).name)}, if the scores stay as they are`, ['Club', 'Position', 'Played', 'Goal difference', 'Points'], rows.map((r, i) => [`${esc(clubName(app, r.cid))}${r.cid === app.cid ? ' (you)' : ''}`, ordinal(i + 1), r.p, r.gf - r.ga > 0 ? `+${r.gf - r.ga}` : r.gf - r.ga, r.pts]), { rowCls: i => (rows[i].cid === app.cid ? 'mine' : '') });
  }
}

// ---------- Overview: next match, last match, today's results ----------

async function overview(app) {
  const s = app.sched;
  const today = await D.matchOn(app, s.idx);
  const info = D.dayInfo(app, s.idx);
  const res = await D.results(app);
  const mine = await D.myResults(app);
  let next;
  if (today) {
    const opp = today.h === app.cid ? today.a : today.h;
    const op = D.position(app, opp);
    const oppRes = await D.myResults(app, opp);
    const form = oppRes.slice(0, 5).map(r => { const us = r.h === opp ? r.hs : r.as, them = r.h === opp ? r.as : r.hs; return `${us > them ? 'won' : us < them ? 'lost' : 'drew'} ${us}–${them} ${r.h === opp ? 'at home to' : 'away at'} ${esc(clubName(app, r.h === opp ? r.a : r.h))}`; });
    next = `<p class="big">${D.dayName(app, info)}: ${esc(D.codeLabel(app, s.code))}. ${esc(clubName(app, today.h))} against ${esc(clubName(app, today.a))}.</p>
      <p>Lineups lock ${when(s.lockAt)}${app.now() < s.lockAt ? ` (in ${fmtDuration(s.lockAt - app.now())})` : ''}; kickoff ${when(s.kickoffAt)}.</p>
      <p>${esc(clubName(app, opp))}: ${op ? `${ordinal(op.pos)} in the ${esc((app.leagues[app.clubs[opp].lid] || {}).name)}, ${plural(op.row.pts, 'point')}, scored ${op.row.gf}, conceded ${op.row.ga}.` : ''} ${form.length ? `Recent results: ${form.join('; ')}.` : ''}</p>
      <p><button type="button" data-go="tactics">${app.now() < s.lockAt ? 'Set your lineup' : 'See your lineup'}</button></p>`;
  } else next = `<p>${D.dayName(app, info)}: ${esc(D.codeLabel(app, s.code) || 'no match')}. No match for you today.</p>`;
  const lastDay = Math.max(-1, ...Object.values(res).map(r => r.day ?? -1));
  const dayRes = Object.entries(res).filter(([, r]) => r.day === lastDay);
  const byComp = {};
  for (const [fid, r] of dayRes) { const k = r.comp === 'L' ? (app.leagues[r.lid] || {}).name || 'League' : r.comp === 'C' ? 'Cup' : 'Friendlies'; (byComp[k] = byComp[k] || []).push([fid, r]); }
  const around = dayRes.length ? Object.entries(byComp).map(([k, list]) => `<h4>${esc(k)}</h4><ul class="plain">${list.map(([fid, r]) => `<li>${resultLine(app, r)} <button type="button" class="link" data-act="day" data-id="${esc(fid)}">Report</button></li>`).join('')}</ul>`).join('') : '<p>No results yet this season.</p>';
  const last = mine[0];
  return `<h2>Match</h2>
    ${section('Next match', next)}
    ${section('Your last match', last ? `<p>${resultLine(app, last)}</p><p><button type="button" data-act="day" data-id="${esc(last.fid)}">Match report and full replay</button></p>` : '<p>None yet.</p>')}
    ${section(lastDay >= 0 ? `Results: ${esc(D.codeLabel(app, arr(app.calendar.days)[lastDay]) || 'last match day')}` : 'Results', around)}
    ${mine.length > 1 ? section('Your season so far', `<ul class="plain">${mine.map(r => `<li>${resultLine(app, r)} <button type="button" class="link" data-act="day" data-id="${esc(r.fid)}">Report</button></li>`).join('')}</ul>`) : ''}`;
}
function resultLine(app, r) {
  return `${esc(clubName(app, r.h))} ${r.hs}, ${esc(clubName(app, r.a))} ${r.as}${r.pens ? ` (${r.pens[0]}–${r.pens[1]} on penalties)` : r.et ? ' after extra time' : ''}`;
}

// ---------- Match report and replay ----------

async function report(app, fid) {
  const isF = fid.startsWith('F_');
  let rep = await app.load(`replays/s${D.season(app)}/${fid}`, 600000);
  if (!rep && isF) rep = await app.load(`replays/f/${fid}`, 600000);
  const res = (await D.results(app))[fid];
  if (!rep) return `<h2>Match report</h2><p>This match's report isn't available.</p><p><button type="button" data-act="back">Back</button></p>`;
  const st = arr(rep.st);
  const [h, a] = st;
  const goals = arr(rep.ev).filter(e => arr(e)[3] === 'goal').map(e => arr(e));
  const finalLine = arr(rep.ev).map(arr).filter(e => e[3] === 'ft').pop();
  const scoreTxt = finalLine ? finalLine[2] : res ? resultLine(app, res) : '';
  const statRows = [['Possession', `${h.poss}%`, `${a.poss}%`], ['Shots', h.shots, a.shots], ['On target', h.on, a.on], ['Expected goals', h.xg, a.xg], ['Corners', h.corners, a.corners], ['Fouls', h.fouls, a.fouls], ['Yellow cards', h.yel, a.yel], ['Red cards', h.red, a.red], ['Saves', h.saves, a.saves]];
  const rt = Object.values(rep.rt || {}).map(arr);
  const ratings = side => rt.filter(r => r[1] === side).sort((x, y) => (y[6] - x[6]) || (y[2] - x[2])).map(r => [esc(r[0]), r[6] ? 'Started' : 'Substitute', r[3], r[2].toFixed(1), r[4] || '', r[5] || '']);
  const ln = arr(rep.ln);
  rp = { lines: arr(rep.ev).map(arr), i: 0, speed: 4, playing: false, timer: null, rep };
  return `<h2>${esc(rep.hn)} v ${esc(rep.an)}</h2>
    <p class="big">${esc(scoreTxt)}</p>
    <p>${esc(rep.ground || '')}${rep.att ? `, attendance ${rep.att.toLocaleString('en-US')}` : ''}.${goals.length ? ` Goals: ${(res && arr(res.sc).length ? arr(res.sc).map(g => `${esc(g[1] || (g[2] === 0 ? rep.hn : rep.an))} ${esc(g[0])}${g[3] ? ` (assist ${esc(g[3])})` : ''}`) : goals.map(g => `${esc(g[4] === 0 ? rep.hn : rep.an)} ${esc(g[1])}`)).join(', ')}.` : ' No goals.'}</p>
    ${section('Replay', `<p>Play the whole match again with its commentary.</p>
      <div class="grid">${select('rp-speed', 'Speed', [[1, 'Real time'], [4, '4 times faster'], [16, '16 times faster'], [60, '60 times faster']], 4, { attrs: ' data-change="rpspeed"' })}</div>
      <div class="actions"><button type="button" data-act="play" id="rp-play">Play</button><button type="button" data-act="restart">Start again</button><button type="button" data-act="full" aria-expanded="false">Read the full commentary</button></div>
      <ol id="rp-log" class="log" reversed></ol>
      <section id="rp-full" hidden><h3 tabindex="-1">Full commentary</h3><ol class="log">${rp.lines.map(l => lineItem(l, false)).join('')}</ol></section>`)}
    ${section('Statistics', table('Match statistics', ['', esc(rep.hn), esc(rep.an)], statRows))}
    ${section('Player ratings', table(`${esc(rep.hn)} player ratings`, ['Player', 'Role', 'Minutes', 'Rating', 'Goals', 'Assists'], ratings(0)) + table(`${esc(rep.an)} player ratings`, ['Player', 'Role', 'Minutes', 'Rating', 'Goals', 'Assists'], ratings(1)))}
    ${ln.length ? section('Lineups', ln.map((l, i) => `<p><strong>${esc(i === 0 ? rep.hn : rep.an)}</strong> (${esc(formationLabel(l.f))}): ${arr(l.xi).map(esc).join(', ')}. Substitutes: ${arr(l.bench).map(esc).join(', ') || 'none'}.</p>`).join('')) : ''}
    <p><button type="button" data-act="back">Back</button></p>`;
}
function updatePlayBtn() { const b = document.getElementById('rp-play'); if (b && rp) b.textContent = rp.playing ? 'Pause' : 'Play'; }
function stopTimer() { if (rp && rp.timer) { clearTimeout(rp.timer); rp.timer = null; } }
function stopReplay() { stopTimer(); rp = null; }
function schedule(app) {
  if (!rp || !rp.playing) return;
  if (rp.i >= rp.lines.length) { rp.playing = false; updatePlayBtn(); app.announce('End of the replay.'); return; }
  const l = rp.lines[rp.i];
  const prev = rp.i > 0 ? rp.lines[rp.i - 1][0] : l[0];
  // Long pauses (before kickoff, half-time) are shortened in replays.
  const wait = rp.i === 0 ? 300 : Math.max(250, Math.min(25, l[0] - prev) * 1000 / rp.speed);
  rp.timer = setTimeout(() => {
    if (!rp) return;
    const $l = document.getElementById('rp-log');
    if (!$l) return;
    $l.insertAdjacentHTML('afterbegin', lineItem(l, true));
    if (app.settings.read === 'all' || (app.settings.read === 'key' && l[5])) app.speak(`${l[1] && l[1] !== 'Pre-match' ? `${l[1]} ` : ''}${l[2]}`);
    if (app.settings.sound && l[6]) app.sound.play(l[6]);
    rp.i++;
    schedule(app);
  }, wait);
}
