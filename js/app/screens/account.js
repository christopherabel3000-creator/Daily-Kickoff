// Welcome, accounts, choosing a club, making it yours, settings and the how-to-play guide.
import { esc, select, field, when, dayAndTime, swatch, empty, section, fmtDuration } from '../ui.js';
import { COLORS, cleanName, DISCORD_URL, shortName } from '../../engine/data.js';
import { arr } from '../ui.js';
import { BUILD } from '../version.js';

const SV = { '.sv': 'timestamp' };

export const welcome = {
  async render(app) {
    let hasPractice = false;
    try { hasPractice = localStorage.getItem('dk.mode') === 'practice' || !!localStorage.getItem('dk.hasPractice'); } catch { hasPractice = false; }
    const online = app.online ? `
      <section aria-labelledby="h-new"><h3 id="h-new">Create an account</h3>
        <form data-form="signup" class="stack-form">
          ${field('su-name', 'Manager name', 'text', '', { attrs: ' required minlength="2" maxlength="24" autocomplete="nickname"', hint: 'Shown to other managers next to your club.' })}
          ${field('su-email', 'Email', 'email', '', { attrs: ' required autocomplete="email"' })}
          ${field('su-pass', 'Password', 'password', '', { attrs: ' required minlength="6" autocomplete="new-password"', hint: 'At least 6 characters.' })}
          <button type="submit">Create account</button>
        </form>
      </section>
      <section aria-labelledby="h-in"><h3 id="h-in">Sign in</h3>
        <form data-form="signin" class="stack-form">
          ${field('si-email', 'Email', 'email', '', { attrs: ' required autocomplete="email"' })}
          ${field('si-pass', 'Password', 'password', '', { attrs: ' required autocomplete="current-password"' })}
          <div class="actions"><button type="submit">Sign in</button><button type="button" data-act="reset">Forgot your password?</button></div>
        </form>
      </section>` : `<p>The shared online world isn't open yet. Everything else is ready: try the whole game in a practice world on this device.</p>`;
    return `<h2>Welcome to Daily Kickoff</h2>
      <p class="lede">Manage a club in one shared world that moves on a real clock. Pick your lineup, tactics and pre-match orders by 5:30 PM Eastern; at 6:00 PM every match kicks off at once and plays out live, minute by minute, with commentary. Between matches, train your players, bring through youngsters, buy and sell in live auctions against other managers, and grow your stadium. Every club starts weak and equal.</p>
      ${online}
      <section aria-labelledby="h-practice"><h3 id="h-practice">Practice world</h3>
        <p>A full world of your own, offline on this device. It follows the same schedule, and you can move its clock forward to play match days whenever you like.</p>
        <button type="button" data-act="practice">${hasPractice ? 'Open the practice world' : 'Start a practice world'}</button>
      </section>
      <p><button type="button" data-go="help">How to play</button></p>`;
  },
  acts: {
    practice: async app => { try { localStorage.setItem('dk.hasPractice', '1'); } catch { /* fine */ } app.announce('Opening the practice world.'); await app.enterPractice(true); },
    reset: async app => {
      const email = document.getElementById('si-email').value.trim();
      if (!email) { app.announce('Enter your email in the sign-in form first.'); document.getElementById('si-email').focus(); return; }
      const { FirebaseStore } = await import('../store.js');
      try { await (app.store || new FirebaseStore(await cfgFor(app))).resetPassword(email); app.announce(`If there's an account for ${email}, a reset link is on its way.`); } catch (e) { app.announce(e.message); }
    },
  },
  forms: {
    signup: async (app, f, d) => {
      const name = cleanName(d['su-name'], 2, 24);
      if (!name) return app.announce('Please choose a manager name of 2 to 24 letters, without rude words.');
      const { FirebaseStore } = await import('../store.js');
      const st = new FirebaseStore(await cfgFor(app));
      try { await st.signUp(d['su-email'].trim(), d['su-pass']); } catch (e) { return app.announce(e.message); }
      app.store = st;
      try { await st.update({ [`managers/${st.uid}/name`]: name, [`managers/${st.uid}/joined`]: SV, [`managers/${st.uid}/seen`]: SV }); } catch (e) { return app.announce(e.message); }
      try { localStorage.setItem('dk.mode', 'online'); } catch { /* fine */ }
      app.announce(`Welcome, ${name}. Now choose your club.`);
      await app.enterOnline();
    },
    signin: async (app, f, d) => {
      const { FirebaseStore } = await import('../store.js');
      const st = new FirebaseStore(await cfgFor(app));
      try { await st.signIn(d['si-email'].trim(), d['si-pass']); } catch (e) { return app.announce(e.message); }
      try { localStorage.setItem('dk.mode', 'online'); } catch { /* fine */ }
      app.announce('Signed in.');
      await app.enterOnline();
    },
  },
};
async function cfgFor() {
  const { FIREBASE } = await import('../../config.js');
  const qs = new URLSearchParams(location.search);
  if (qs.get('db') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return { apiKey: 'test', databaseURL: qs.get('db'), authBase: qs.get('auth'), tokenBase: qs.get('auth') };
  return FIREBASE;
}

export const join = {
  async render(app) {
    await app.loadCore(true);
    const open = Object.entries(app.clubs).filter(([, c]) => c.open && !c.mgr).sort((a, b) => a[1].lid.localeCompare(b[1].lid) || a[1].name.localeCompare(b[1].name));
    const name = app.mgr && app.mgr.name;
    if (app.mgr && app.mgr.left) {
      app.notice(`<p>You are no longer the manager of ${esc(app.mgr.left.name)}${app.mgr.left.why === 'inactive' ? ' because you were away for a long time' : ''}. Choose a new club below.</p>`);
    }
    if (!open.length) {
      return `<h2>Choose your club</h2><p>Every club in the lowest division has a manager right now. A new league opens at the start of next season when there are managers waiting.</p>
        <p>${app.mgr && app.mgr.wait ? 'You are on the waiting list.' : '<button type="button" data-act="wait">Join the waiting list</button>'}</p>`;
    }
    const byLeague = {};
    for (const [cid, c] of open) (byLeague[c.lid] = byLeague[c.lid] || []).push([cid, c]);
    return `<h2>Choose your club</h2>
      <p>${name ? `${esc(name)}, every` : 'Every'} club starts weak and equal, so pick one you like the sound of. These clubs in the lowest division are run by the computer and need a manager. You can rename your club and choose its colours straight after.</p>
      ${Object.entries(byLeague).map(([lid, list]) => `<section><h3>${esc((app.leagues[lid] || {}).name || 'League')}</h3><ul class="cards">${list.map(([cid, c]) => `<li><h4>${esc(c.name)}</h4><p>${swatch(c.colors && c.colors[0])}${swatch(c.colors && c.colors[1])} ${esc(arr(c.colors).join(' and '))}. Home ground: ${esc(c.ground)}, ${c.cap.toLocaleString('en-US')} seats.</p><button type="button" data-act="take" data-id="${esc(cid)}">Take charge of ${esc(c.name)}</button></li>`).join('')}</ul></section>`).join('')}`;
  },
  acts: {
    take: async (app, el) => {
      const cid = el.dataset.id;
      const c = app.clubs[cid];
      let name = app.mgr && app.mgr.name;
      const up = { [`clubs/${cid}/mgr`]: app.uid, [`clubs/${cid}/takenAt`]: SV, [`managers/${app.uid}/cid`]: cid, [`managers/${app.uid}/seen`]: SV };
      if (app.store.mode === 'practice') { name = name || 'You'; up[`managers/${app.uid}/name`] = name; up[`managers/${app.uid}/joined`] = SV; up[`managers/${app.uid}/devs/practice-device`] = true; }
      up[`clubs/${cid}/mgrName`] = name || 'Manager';
      if (app.mgr && app.mgr.left) up[`managers/${app.uid}/left`] = null;
      if (app.mgr && app.mgr.wait) up[`managers/${app.uid}/wait`] = null;
      const ok = await app.write(up);
      if (!ok) { app.announce(`Someone may have just taken ${c.name}. Please choose another club.`); return app.rerender(); }
      app.cid = cid;
      app.mgr = { ...(app.mgr || {}), cid, name };
      app.notice('');
      await app.loadCore(true);
      app.announce(`You are the manager of ${c.name}.`);
      app.go('setup');
    },
    wait: async app => { if (await app.write({ [`managers/${app.uid}/wait`]: true }, 'You are on the waiting list.')) { app.mgr.wait = true; app.rerender(); } },
  },
};

const colorOpts = COLORS.map(([n]) => [n, n.charAt(0).toUpperCase() + n.slice(1)]);
export const setup = {
  async render(app) {
    const c = app.myClub();
    const left = c.takenAt ? 7 * 86400000 - (app.now() - c.takenAt) : 7 * 86400000;
    if (left <= 0) return `<h2>${esc(c.name)}</h2><p>Club names and colours can only be changed in a manager's first week.</p><button type="button" data-go="home">Go to your club</button>`;
    return `<h2>Make ${esc(c.name)} yours</h2>
      <p>You can change the name and colours now or at any time in your first week in charge (${fmtDuration(left)} left).</p>
      <form data-form="setup" class="stack-form">
        ${field('cs-name', 'Club name', 'text', c.name, { attrs: ' required minlength="3" maxlength="28"' })}
        ${field('cs-short', 'Short name', 'text', c.short || shortName(c.name), { attrs: ' required minlength="2" maxlength="12"', hint: 'Used where space is tight.' })}
        ${select('cs-c1', 'Main colour', colorOpts, arr(c.colors)[0])}
        ${select('cs-c2', 'Second colour', colorOpts, arr(c.colors)[1])}
        <div class="actions"><button type="submit">Save</button><button type="button" data-go="home">Keep it as it is</button></div>
      </form>`;
  },
  forms: {
    setup: async (app, f, d) => {
      const name = cleanName(d['cs-name'], 3, 28), short = cleanName(d['cs-short'], 2, 12);
      if (!name || !short) return app.announce('Names may use letters, numbers, spaces, full stops, apostrophes, ampersands and hyphens, and no rude words. The club name needs 3 to 28 characters, the short name 2 to 12.');
      if (Object.entries(app.clubs).some(([cid, c]) => cid !== app.cid && c.name.toLowerCase() === name.toLowerCase())) return app.announce('Another club already has that name.');
      const ok = await app.write({ [`clubs/${app.cid}/name`]: name, [`clubs/${app.cid}/short`]: short, [`clubs/${app.cid}/colors`]: [d['cs-c1'], d['cs-c2']] }, `Saved. You are now ${name}.`);
      if (ok) { await app.loadCore(true); app.go('home'); }
    },
  },
};

export const more = {
  async render(app) {
    const s = app.settings;
    const practice = app.store && app.store.mode === 'practice';
    const st = app.store;
    const clock = practice ? section('Practice clock', `
      <p>Practice time: ${dayAndTime(st.now())}. ${app.sched ? `Next lineup lock: ${dayAndTime(app.sched.lockAt)}.` : ''}</p>
      <p>Match days follow the real schedule unless you move the clock on. Moving it is how you play several match days in one sitting.</p>
      <div class="actions">
        <button type="button" data-act="pjump">Move to 20 minutes before the next lineup lock</button>
        <button type="button" data-act="pkick">Lock lineups and kick off now</button>
        <button type="button" data-act="pfinish">Skip to the end of today's matches</button>
      </div>
      ${select('p-speed', 'Live match speed', [[1, 'Real time (about 2 hours)'], [4, '4 times faster (about 30 minutes)'], [15, '15 times faster (about 8 minutes)'], [60, '60 times faster (about 2 minutes)']], st.speed, { attrs: ' data-change="speed"', hint: 'Takes effect from the next kickoff.' })}
      <p class="muted">${st.persist === 'idb' || st.persist === 'ls' ? 'Your practice world is saved on this device.' : 'This browser cannot save the practice world, so it lasts until you close the page.'}</p>`) : '';
    return `<h2>More</h2>
      ${clock}
      ${section('Live commentary', `<form data-form="settings" class="stack-form">
        ${select('st-read', 'Read out during live matches', [['all', 'Full commentary'], ['key', 'Key moments only'], ['off', 'Nothing (just the written log)']], s.read, { hint: 'Your screen reader reads new lines as they arrive.' })}
        <div class="check"><input type="checkbox" id="st-sound" name="st-sound"${s.sound ? ' checked' : ''}><label for="st-sound">Sound effects (crowd, whistles, goals)</label></div>
        <div class="check"><input type="checkbox" id="st-voice" name="st-voice"${s.voice ? ' checked' : ''}><label for="st-voice">Also speak commentary with the device's own voice (for listening without a screen reader)</label></div>
        <div class="check"><input type="checkbox" id="st-rem" name="st-rem"${s.reminders ? ' checked' : ''}><label for="st-rem">Remind me 30 minutes before lineups lock, and at kickoff, while the game is open</label></div>
        <button type="submit">Save settings</button></form>`)}
      ${section('Help and community', `<ul class="plain"><li><button type="button" data-go="help">How to play</button></li><li><a href="${DISCORD_URL}" target="_blank" rel="noopener">Join the Daily Kickoff Discord</a> to talk with other managers.</li></ul>`)}
      ${practice ? section('Practice world', `<div class="actions"><button type="button" data-act="leave">Leave the practice world</button><button type="button" data-act="pdelete" data-sure="no">Delete the practice world</button></div>`)
        : section('Your account', `<p>Signed in as ${esc(st && st.email)}.</p>
          <form data-form="mgrname" class="stack-form">${field('mg-name', 'Manager name', 'text', (app.mgr && app.mgr.name) || '', { attrs: ' required minlength="2" maxlength="24"' })}<button type="submit">Change name</button></form>
          <div class="actions"><button type="button" data-act="signout">Sign out</button><button type="button" data-act="delete" data-sure="no">Delete my account</button></div>
          <p class="muted">Deleting your account hands your club back to the computer and removes your sign-in. It cannot be undone.</p>`)}
      <p class="muted">Daily Kickoff build ${BUILD}. A playbyear game.</p>`;
  },
  changes: { speed: (app, el) => { app.store.setSpeed(+el.value); app.announce(`Live matches will run ${el.value === '1' ? 'in real time' : `${el.value} times faster`}.`); } },
  forms: {
    settings: async (app, f, d) => {
      Object.assign(app.settings, { read: d['st-read'], sound: !!d['st-sound'], voice: !!d['st-voice'], reminders: !!d['st-rem'] });
      if (app.settings.reminders && 'Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* ignore */ } }
      app.saveSettings();
      app.announce('Settings saved.');
    },
    mgrname: async (app, f, d) => {
      const n = cleanName(d['mg-name'], 2, 24);
      if (!n) return app.announce('Please use 2 to 24 letters, without rude words.');
      if (await app.write({ [`managers/${app.uid}/name`]: n, [`clubs/${app.cid}/mgrName`]: n }, 'Name changed.')) app.mgr.name = n;
    },
  },
  acts: {
    pjump: async app => { app.store.jumpToLock(); await app.loadCore(true); app.announce(`The practice clock now reads ${dayAndTime(app.store.now())}.`); app.rerender(); },
    pkick: async app => { if (app.store.bc) return app.announce('Matches are already being played.'); app.store.kickoffNow(); app.announce('Lineups are locked. Kickoff in a few seconds.'); app.go('match'); },
    pfinish: async app => { if (!app.store.bc) return app.announce('No matches are being played right now.'); app.store.finishNow(); app.announce('Skipped to full time. Results are in.'); await app.loadCore(true); app.go('match'); },
    leave: app => app.leave(),
    pdelete: async (app, el) => {
      if (el.dataset.sure !== 'yes') { el.dataset.sure = 'yes'; el.textContent = 'Press again to delete the practice world for good'; return app.announce('Press the button again to delete your practice world. This cannot be undone.'); }
      await app.store.reset();
      try { localStorage.removeItem('dk.hasPractice'); } catch { /* fine */ }
      app.announce('Practice world deleted.');
      app.leave();
    },
    signout: app => { app.store.signOut(); app.announce('Signed out.'); app.leave(); },
    delete: async (app, el) => {
      if (el.dataset.sure !== 'yes') { el.dataset.sure = 'yes'; el.textContent = 'Press again to delete your account for good'; return app.announce('Press the button again to delete your account. Your club goes back to the computer. This cannot be undone.'); }
      const aid = `r${Date.now().toString(36)}`;
      const ok = await app.write({ [`actions/${app.cid}/${aid}`]: { t: 'resign', at: SV }, [`managers/${app.uid}`]: null });
      if (!ok) return;
      try { await app.store.deleteAccount(); } catch (e) { app.announce(e.message); }
      app.announce('Your account has been deleted.');
      app.leave();
    },
  },
};

export const help = {
  async render() {
    const h = (t, b) => `<section><h3>${t}</h3>${b}</section>`;
    return `<h2>How to play</h2>
      ${h('The idea', `<p>Everyone manages one club in a single shared world. The world moves on a real clock: one match day every day. Every club started weak and equal; the managers who build smartly over weeks and months climb the divisions.</p>`)}
      ${h('A match day', `<ul><li>Set your lineup, tactics and pre-match orders any time before <strong>5:30 PM Eastern</strong>. After that, lineups are locked.</li><li>At <strong>6:00 PM Eastern</strong> every match kicks off at once and plays out in real time: 90 minutes plus a 15-minute half-time, with stoppage time. The day's matches finish around 7:50 PM.</li><li>Nobody can change anything during a match, so nobody is at a disadvantage for not listening live. Your pre-match orders are how you react.</li><li>If you don't change your lineup, your last one is used again, with injured or suspended players swapped out automatically. You can also let your assistant pick a rested eleven each day (Tactics page).</li><li>Results, tables and news stay as they were until the final whistle, so nothing is spoiled. Afterwards, every match can be replayed from the start.</li></ul>`)}
      ${h('Listening live', `<p>The Match page shows the commentary, newest first, and your screen reader reads new lines as they arrive: all of them, or key moments only (More, then Live commentary). "Hear the score" reads the score and the time. Half-time brings statistics, a pundit's view, the scores elsewhere and the table as it stands. You can switch to any other match.</p>`)}
      ${h('Pre-match orders', `<p>Up to five orders, checked from top to bottom every minute; each one happens at most once. An order has conditions (the score, from which minute, a red card for either side, a player getting tired or injured) and actions (a substitution, a new formation, a change of approach, or several at once). For example: if we are losing from the 60th minute, bring on Martinez for Robinson and switch to 4-3-3. If a player gets injured and no order covers it, your assistant brings on the best substitute. Five substitutions are allowed, in up to three stoppages plus half-time.</p>`)}
      ${h('Fitness and rotation', `<p>With a match every day, fitness matters. Players lose about a third of their fitness in a full match and get some back each night (more with a good fitness coach and medical centre). Tired players play worse and get injured more often, so rotate your squad.</p>`)}
      ${h('Training and youth', `<p>Choose a training focus for each position group, and how much time goes on team tactics (which helps your players learn your formation and style). Young players with high potential grow fastest, older players slowly decline. Each season your academy brings in new prospects; sign the best ones to professional contracts from age 16. Better academies and youth coaches find better prospects.</p>`)}
      ${h('Transfers', `<ul><li>Auctions last 48 hours, and every new bid adds 10 minutes. Each bid must beat the last by 5 percent and at least $1,000.</li><li>You can make direct offers for any player, including swaps, and accept or reject offers for yours.</li><li>Free agents sign at the wage they ask for (or more if several clubs want them).</li><li>To keep things fair: nothing may change hands for less than half a player's value, players who have just moved can't be sold again for 7 days, and deals between accounts used on the same device are blocked.</li><li>Requests like signings, contracts and building are carried out within about 15 minutes; the result arrives in your inbox.</li></ul>`)}
      ${h('Money, stadium and facilities', `<p>Money comes from ticket sales, sponsors, prize money and transfers; it goes on wages, staff, upkeep and building. Expand the stadium (it takes real days to build) and upgrade the training ground, youth academy and medical centre, each rated out of 20. Falling more than $250,000 into debt brings a transfer ban until you are back above zero.</p>`)}
      ${h('Seasons, promotion and the cup', `<p>Leagues have 16 clubs and play 30 league match days, home and away. A season also has cup days (a whole day for the cup, never a league match the same day) and a short preseason. The cup is single matches with extra time and penalties; the top-ranked clubs get first-round byes. Two clubs from each league below go up; the bottom clubs go down. New leagues open at the bottom as more managers join.</p>`)}
      ${h('Computer managers', `<p>Clubs without a manager are run fairly by the computer. If you don't visit for 7 days, the computer runs your club until you're back; after 28 days the club is opened up for a new manager.</p>`)}
      ${h('Friendlies', `<p>Challenge a friend's club to an instant friendly (played within about 15 minutes, with full commentary to replay) or a live one, played at 6:00 PM on the next day both clubs are free. Friendlies never cause injuries, suspensions or tiredness.</p>`)}
      ${h('Fair play', `<p>Daily Kickoff is free. Nothing you can buy affects results.</p>`)}
      <p><button type="button" data-act="back">Back</button></p>`;
  },
  acts: { back: app => (app.cid ? app.go('more') : app.go('welcome')) },
};
