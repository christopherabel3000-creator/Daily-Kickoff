// Your club: training, the youth academy, staff, money (ticket price and accounts), stadium and facilities.
import { esc, money, plural, arr, vals, tabs, select, field, section, fmtDuration, table, fmtShortDate } from '../ui.js';
import * as D from '../data.js';
import { GROUPS, FOCUS, fullName } from '../../engine/players.js';
import { STAFF, FACILITIES, staffWage, hireFee, facCost, facDays, stadiumCost, STADIUM_STEPS, ECON, dailyCosts, attendance, trainingQuality, prizeFor, scoutReportsPerDay } from '../../engine/club.js';
import { withSeed } from '../../engine/rng.js';

export default {
  async render(app, arg) {
    if (arg && !app.tab.club) app.tab.club = arg;
    const tab = app.tab.club || 'training';
    const pv = await D.privateData(app);
    const head = `<h2>Club</h2>${tabs([['training', 'Training'], ['youth', 'Youth academy'], ['staff', 'Staff'], ['money', 'Money'], ['stadium', 'Stadium and facilities']], tab)}`;
    if (tab === 'training') return head + training(app, pv);
    if (tab === 'youth') return head + await youth(app, pv);
    if (tab === 'staff') return head + staff(app, pv);
    if (tab === 'money') return head + await moneyTab(app, pv);
    return head + stadium(app, pv);
  },
  forms: {
    train: async (app, f, d) => {
      const g = {};
      for (const k of Object.keys(GROUPS)) g[k] = d[`tr-${k}`] || 'balanced';
      await app.write({ [`private/${app.cid}/train`]: { g, tac: +d['tr-tac'] || 0 } }, 'Training plan saved. It applies from today.');
    },
    ticket: async (app, f, d) => {
      const v = Math.round(+d['tk-price']);
      if (!(v >= 1 && v <= 200)) return app.announce('Choose a price from $1 to $200.');
      if (await app.write({ [`private/${app.cid}/ticket`]: v }, `Tickets now cost $${v}.`)) app.rerender();
    },
  },
  acts: {
    hire: async (app, el) => {
      const role = el.dataset.id, lvl = +document.getElementById(`sf-${role}`).value;
      await app.queue('staff', { role, lvl });
    },
    build: async (app, el) => { await app.queue('build', { what: el.dataset.id, seats: +(el.dataset.seats || 0) }); },
    ypromote: async (app, el) => { await app.queue('promote', { pid: el.dataset.id }); },
  },
};

function training(app, pv) {
  const t = pv.train || { g: {}, tac: 20 };
  const st = pv.staff || {};
  const fac = app.myClub().fac || {};
  const opts = gk => Object.entries(FOCUS).filter(([k]) => gk || k !== 'goalkeeping').map(([k, v]) => [k, v.name]);
  return `<p>Players train every day. Each position group can work on something different, and some time can go on team tactics, which helps your players learn your formation and style but slows their own development a little.</p>
    <p>Training quality: head coach level ${st.coach}, goalkeeping coach level ${st.gk}, training ground level ${fac.tr} of 20 (outfield quality ${trainingQuality({ private: { [app.cid]: pv }, clubs: { [app.cid]: app.myClub() } }, app.cid, 'CB').toFixed(2)}, where 1.00 is average).</p>
    <form data-form="train" class="stack-form">
      ${Object.entries(GROUPS).map(([k, g]) => select(`tr-${k}`, g.name, opts(k === 'GK'), (t.g || {})[k] || (k === 'GK' ? 'goalkeeping' : 'balanced'))).join('')}
      ${select('tr-tac', 'Time on team tactics', [0, 10, 20, 30, 40, 50].map(n => [n, `${n}% of each session`]), t.tac ?? 20)}
      <details><summary>What each focus does</summary><ul>${Object.values(FOCUS).map(f => `<li><strong>${esc(f.name)}</strong>: ${esc(f.desc)}</li>`).join('')}</ul></details>
      <button type="submit" class="primary">Save training plan</button>
    </form>`;
}

async function youth(app, pv) {
  const ys = vals((await app.load(`youth/${app.cid}`, 30000)) || {}).sort((a, b) => b.age - a.age || b.ovr - a.ovr);
  const est = pv.est || {};
  const fac = app.myClub().fac || {};
  const rows = ys.map(p => [`<button type="button" class="link" data-act="player" data-id="${esc(p.id)}">${esc(fullName(p))}</button>`, esc(p.pos), p.age, p.ovr, est[p.id] ? `${est[p.id][0]} to ${est[p.id][1]}` : 'unknown', p.age >= 16 ? `<button type="button" data-act="ypromote" data-id="${esc(p.id)}">Sign ${esc(p.l)}</button>` : 'from 16']);
  return `<p>Your academy (level ${fac.yo} of 20, youth coach level ${(pv.staff || {}).youth}) brings in new prospects at the start of every season. Sign the best to professional contracts from age 16; anyone still unsigned at 19 moves on.</p>
    ${ys.length ? table('Academy prospects', ['Prospect', 'Position', 'Age', 'Rating', 'Potential (estimate)', 'Contract'], rows) : '<p>The academy is empty until the next intake.</p>'}`;
}

function staff(app, pv) {
  const st = pv.staff || {};
  const total = Object.values(st).reduce((s, l) => s + staffWage(l), 0);
  return `<p>Staff wages: ${money(total)} a week. Hiring someone better costs a signing fee of two weeks of the new wage; moving to a cheaper level is free.</p>
    <ul class="cards">${Object.entries(STAFF).map(([k, s]) => `<li><h3>${esc(s.name)}: level ${st[k]} of 20</h3><p>${esc(s.desc)} Wage ${money(staffWage(st[k]))} a week.${k === 'scout' ? ` Writes ${scoutReportsPerDay(st[k])} reports a day.` : ''}</p>
      ${select(`sf-${k}`, `New ${s.name.toLowerCase()} level`, Array.from({ length: 20 }, (_, i) => [i + 1, `Level ${i + 1}: ${money(staffWage(i + 1))} a week${i + 1 > st[k] ? `, fee ${money(hireFee(i + 1))}` : ''}`]), st[k])}
      <button type="button" data-act="hire" data-id="${k}">Hire a new ${esc(s.name.toLowerCase())}</button></li>`).join('')}</ul>`;
}

async function moneyTab(app, pv) {
  const c = app.myClub();
  const sq = (await app.load(`squads/${app.cid}`, 30000)) || {};
  const mini = { clubs: { [app.cid]: c }, squads: { [app.cid]: sq }, private: { [app.cid]: pv }, tables: app.tables };
  const d = dailyCosts(mini, app.cid);
  const tier = Math.min(Math.max(1, c.tier), 7);
  const est = withSeed(7, () => attendance(mini, app.cid));
  const led = Object.values(pv.ledger || {}).sort((a, b) => b.at - a.at).slice(0, 40);
  return `<p class="big">Balance ${money(pv.bal || 0)}.</p>
    ${pv.ban ? `<p class="warn">Transfer ban: the club is more than ${money(-ECON.debtBan)} in debt. You can't buy players or start building until the balance is above zero.</p>` : (pv.bal < 0 ? `<p class="warn">The club is in debt. Below ${money(ECON.debtBan)} the league will impose a transfer ban.</p>` : '')}
    ${section('Every day', `<ul><li>Sponsors and TV: ${money(d.sponsor)}</li><li>Wages (players and staff): ${money(-d.wages)}</li><li>Stadium and facilities upkeep: ${money(-d.upkeep)}</li><li>Overall: ${money(d.sponsor - d.wages - d.upkeep)} a day, before ticket sales, prize money and transfers.</li></ul>`)}
    ${section('Tickets', `<form data-form="ticket" class="stack-form">${field('tk-price', 'Ticket price (dollars)', 'number', pv.ticket || ECON.refPrice[tier], { attrs: ' min="1" max="200" step="1" required', hint: `A typical price in your division is $${ECON.refPrice[tier]}. Higher prices bring in more per fan but fewer fans.` })}<button type="submit">Set price</button></form>
      <p>At $${pv.ticket || ECON.refPrice[tier]}, expect around ${est.toLocaleString('en-US')} fans (capacity ${c.cap.toLocaleString('en-US')}), about ${money(est * (pv.ticket || ECON.refPrice[tier]))} a home match. Crowds also follow your form and reputation.</p>`)}
    ${section('Prize money', `<p>At the end of the season: ${money(prizeFor(tier, 1))} for the champions down to ${money(prizeFor(tier, 16))} for last place. Each cup round won also pays.</p>`)}
    ${section('Recent transactions', led.length ? table('Transactions', ['When', 'What', 'Amount'], led.map(x => [fmtShortDate(x.at), esc(x.d), money(x.a)])) : '<p>None yet.</p>')}`;
}

function stadium(app, pv) {
  const c = app.myClub(), now = app.now();
  const proj = pv.proj || {};
  const projList = Object.entries(proj).map(([k, p]) => `<li>${k === 'stadium' ? `${p.seats.toLocaleString('en-US')} new seats` : `${FACILITIES[k].name} to level ${p.to}`}: finishes in ${fmtDuration(p.done - now)}.</li>`);
  const seatOpts = Object.entries(STADIUM_STEPS).map(([seats, days]) => {
    const cost = stadiumCost(c.cap, +seats);
    return `<li>${(+seats).toLocaleString('en-US')} seats: ${money(cost)}, ${plural(days, 'day')} to build. <button type="button" data-act="build" data-id="stadium" data-seats="${seats}"${proj.stadium || c.cap + +seats > ECON.maxCapacity ? ' disabled' : ''}>Build ${(+seats).toLocaleString('en-US')} seats</button></li>`;
  }).join('');
  return `<p class="big">${esc(c.ground)}: ${c.cap.toLocaleString('en-US')} seats.</p>
    ${section('Under construction', projList.length ? `<ul>${projList.join('')}</ul>` : '<p>Nothing right now.</p>')}
    ${section('Expand the stadium', `<p>More seats mean more ticket money when demand is there, and more upkeep. One expansion at a time; it takes real days to build.</p><ul class="plain">${seatOpts}</ul>`)}
    ${section('Facilities (each out of 20)', `<ul class="cards">${Object.entries(FACILITIES).map(([k, f]) => `<li><h4>${esc(f.name)}: level ${c.fac[k]}</h4><p>${esc(f.desc)}</p>${c.fac[k] >= 20 ? '<p>Top level.</p>' : `<p>Next level: ${money(facCost(c.fac[k]))}, ${plural(facDays(c.fac[k]), 'day')} to build.</p><button type="button" data-act="build" data-id="${k}"${proj[k] ? ' disabled' : ''}>Upgrade the ${esc(f.name.toLowerCase())}</button>`}</li>`).join('')}</ul>`)}`;
}
