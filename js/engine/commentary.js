// Commentary. Lots of it: nearly every minute of a match gets a line, and big moments get several.
import { pick, chance } from './rng.js';
import { posName } from './players.js';
import { formationLabel, STYLE_SHIFT, ordinal } from './tactics.js';

// m: the match; t/A/D: teams; ids are player ids.
const N = (m, id) => (id && m.P[id] ? m.P[id].l : 'a team-mate');
const FN = (m, id) => (id && m.P[id] ? `${m.P[id].f} ${m.P[id].l}` : 'a team-mate');
const T = t => t.name;
const score = m => `${m.teams[0].name} ${m.score[0]}, ${m.teams[1].name} ${m.score[1]}`;
const lead = (m, t) => m.score[t.side] - m.score[1 - t.side];
const opp = (m, t) => m.teams[1 - t.side];

export const preMatch = (m) => {
  const [h, a] = m.teams;
  const lines = [];
  lines.push(m.friendly
    ? `Welcome to ${m.ground || `${h.name}'s ground`} for a friendly between ${h.name} and ${a.name}.`
    : m.comp === 'C'
      ? `Welcome to ${m.ground || `${h.name}'s ground`} for ${m.roundName || 'the cup'}: ${h.name} against ${a.name}. One match, and the winner goes through.`
      : `Good evening and welcome to ${m.ground || `${h.name}'s ground`}, where ${h.name} take on ${a.name}.`);
  if (m.attendance) lines.push(pick([
    `A crowd of ${m.attendance.toLocaleString('en-US')} is packed in tonight.`,
    `${m.attendance.toLocaleString('en-US')} here to watch, and the noise is building.`,
    `The attendance tonight is ${m.attendance.toLocaleString('en-US')}.`,
  ]));
  for (const t of m.teams) {
    const cap = t.cap && m.P[t.cap] ? `, with ${FN(m, t.cap)} wearing the armband` : '';
    lines.push(`${t.name} line up in a ${formationLabel(t.formation)}${cap}. ${upper(styleWord(t.style))}.`);
  }
  return lines;
};
function styleWord(s) {
  return { balanced: 'they like a balanced game', possession: 'they will want to keep the ball', counter: 'they look to break quickly on the counter', direct: 'they will go long and direct', press: 'expect them to press high', park: 'they will sit deep and defend in numbers' }[s] || 'a balanced approach';
}
const upper = s => s.charAt(0).toUpperCase() + s.slice(1);

export const kickoff = m => pick([
  `We're under way! ${m.teams[0].name} kick off.`,
  `And we're off. ${m.teams[0].name} get us started against ${m.teams[1].name}.`,
  `The referee blows, and ${m.teams[0].name} get the match going.`,
]);
export const added = n => pick([`The fourth official signals ${n} minute${n === 1 ? '' : 's'} of added time.`, `${n} minute${n === 1 ? '' : 's'} added on.`, `There will be ${n} more minute${n === 1 ? '' : 's'}.`]);
export const halftime = m => `Half-time. ${score(m)}.`;
export const restart = m => m.period === 2 ? pick([`The second half is under way.`, `We're back under way for the second half.`, `${m.teams[1].name} get the second half started.`]) : m.period === 3 ? `Extra time begins.` : `The second half of extra time is under way.`;
export const endNinety = m => `Ninety minutes are up and it's level. ${score(m)}. We're going to extra time.`;
export const etHalf = m => `Half-time in extra time. ${score(m)}.`;
export const toPens = m => `Extra time is over. ${score(m)}. It goes to a penalty shootout.`;
export const fulltime = m => {
  const [a, b] = m.teams, [x, y] = m.score;
  const res = x > y ? `${a.name} win` : y > x ? `${b.name} win` : `It ends all square`;
  return `Full time. ${score(m)}. ${res}.`;
};

export const flavour = (m, t, a, b) => {
  const o = opp(m, t);
  return pick([
    `${N(m, a)} keeps it moving for ${T(t)}.`,
    `${T(t)} pass it patiently across the back.`,
    `${N(m, a)} looks up and finds ${N(m, b)}.`,
    `${N(m, a)} plays a one-two with ${N(m, b)} in midfield.`,
    `${N(m, a)} switches the play out to ${N(m, b)}.`,
    `Neat work from ${N(m, a)} in the middle of the park.`,
    `${T(t)} probe for an opening.`,
    `${N(m, b)} drops deep to collect it from ${N(m, a)}.`,
    `${T(o)} sit in their shape, and ${T(t)} go sideways again.`,
    `${N(m, a)} carries the ball out of defence.`,
    `A long diagonal from ${N(m, a)} towards ${N(m, b)}, but it runs out for a throw-in.`,
    `Throw-in to ${T(t)} on the halfway line.`,
    `${N(m, a)} tries to thread one through to ${N(m, b)}; slightly overhit.`,
    `${T(t)} keep the ball well here, working it from side to side.`,
    `${N(m, a)} spreads it wide to ${N(m, b)}.`,
    `${N(m, b)} gets turned in midfield and ${T(t)} have to start again.`,
    `Goal kick to ${T(t)}.`,
    `${N(m, a)} wins a header in the middle of the pitch.`,
    `${T(t)} build slowly from the back.`,
    `${N(m, a)} shapes to cross, then checks back inside.`,
    `${N(m, a)} lays it off to ${N(m, b)}, who takes a touch and recycles it.`,
    `A loose pass from ${N(m, a)} gives it straight back to ${T(o)}.`,
    `${N(m, b)} is calling for it out wide, but ${N(m, a)} goes the other way.`,
    `Patient stuff from ${T(t)}, looking for a gap.`,
  ]);
};
export const keeperFlavour = (m, t, gk) => pick([
  `${N(m, gk)} takes his time over the goal kick.`,
  `${N(m, gk)} rolls it out to a defender.`,
  `${N(m, gk)} claims a hopeful ball into the box.`,
  `${N(m, gk)} launches it long down the middle.`,
  `${N(m, gk)} comes off his line to sweep up a long ball.`,
]);
export const pressFlavour = (m, t, id) => pick([
  `${T(t)} press high, and ${N(m, id)} forces a hurried clearance.`,
  `${N(m, id)} chases down the defender and wins a throw-in.`,
  `${T(t)} are hunting in packs here.`,
  `${N(m, id)} closes down the goalkeeper, who has to kick it out.`,
]);
export const crowd = (m, t) => {
  const home = m.teams[0];
  const d = lead(m, home);
  return pick(d > 0 ? [
    `The home fans are enjoying this.`, `The ${home.name} supporters are in full voice.`, `Olés from the home end as ${home.name} string some passes together.`,
  ] : d < 0 ? [
    `The home crowd are getting restless.`, `The travelling ${m.teams[1].name} fans are making themselves heard.`, `Groans around the ground at another misplaced pass.`,
  ] : [
    `A tense atmosphere here.`, `The crowd are trying to lift ${home.name}.`, `Both sets of fans are making plenty of noise.`, `The away end bursts into song.`,
  ]);
};
export function observation(m, t, kind) {
  const o = opp(m, t);
  switch (kind) {
    case 'midfield': return pick([`${T(t)} are winning the battle in midfield.`, `${T(t)} have taken control of the middle of the park.`, `${T(o)} can't get near the ball at the moment.`]);
    case 'pressure': return pick([`${T(t)} are pinning ${T(o)} back now.`, `It's all ${T(t)} at the moment.`, `${T(o)} are struggling to get out of their own half.`]);
    case 'counter': return pick([`${T(t)} are happy to sit deep and hit ${T(o)} on the break.`, `${T(t)} look dangerous whenever they win it and break.`]);
    case 'press': return pick([`${T(t)}'s high press is causing ${T(o)} problems.`, `${T(o)} are being rushed into mistakes by the press.`]);
    case 'direct': return pick([`${T(t)} keep going long, looking for the big man.`, `Lots of long balls from ${T(t)}.`]);
    case 'park': return pick([`${T(t)} have ten men behind the ball.`, `${T(t)} are defending deep and in numbers.`]);
    case 'even': return pick([`It's an even contest so far.`, `Not much to choose between the sides.`, `Neither side can take control.`]);
    case 'tired': return pick([`${T(t)} are starting to look leggy.`, `Some tired legs in the ${T(t)} side now.`]);
    default: return `${T(t)} are settling into their rhythm.`;
  }
}
export function statLine(m, minute) {
  const [a, b] = m.teams;
  const tot = a.st.poss + b.st.poss || 1;
  const pa = Math.round(100 * a.st.poss / tot);
  const shots = `shots ${a.st.shots} to ${b.st.shots}`;
  const on = a.st.on + b.st.on ? `, ${a.st.on} to ${b.st.on} on target` : '';
  return `${upper(numberWord(minute))} minutes gone. Possession ${pa} percent to ${100 - pa}, ${shots}${on}.`;
}
function numberWord(n) { return { 15: 'fifteen', 30: 'thirty', 60: 'sixty', 75: 'seventy-five' }[n] || String(n); }

export const breakdown = (m, A, D, stopper) => pick([
  `${N(m, stopper)} steps in to stop the ${A.name} attack.`,
  `${A.name} build, but ${N(m, stopper)} reads it well.`,
  `Good tackle from ${N(m, stopper)}.`,
  `${N(m, stopper)} intercepts and ${D.name} clear.`,
  `The move breaks down; ${N(m, stopper)} wins it back.`,
  `${N(m, stopper)} slides in and takes the ball cleanly.`,
  `${A.name} get into the final third, but ${N(m, stopper)} is there to snuff it out.`,
  `Promising from ${A.name}, but the final ball is cut out by ${N(m, stopper)}.`,
]);
export const offside = (m, A, id) => pick([`${N(m, id)} is caught offside.`, `The flag goes up against ${N(m, id)}.`, `${N(m, id)} timed his run too early. Offside.`]);
export const buildUp = (m, A, creator, type) => {
  const c = N(m, creator);
  switch (type) {
    case 'cross': return pick([`${c} gets to the byline...`, `${c} has space out wide...`, `${A.name} work it to ${c} on the flank...`]);
    case 'through': return pick([`${c} looks for the through ball...`, `${c} spots a run in behind...`, `${A.name} break forward, ${c} on the ball...`]);
    case 'dribble': return pick([`${c} drives at the defence...`, `${c} goes on a run...`, `${c} beats one man, then another...`]);
    case 'long': return pick([`${c} has room on the edge of the box...`, `It sits up for ${c} 25 yards out...`]);
    case 'cutback': return pick([`${c} gets to the byline and looks back...`, `${c} reaches the edge of the six-yard box...`]);
    case 'knock': return pick([`A long ball forward to ${c}...`, `${c} goes up for the long ball...`]);
    default: return `${A.name} attack.`;
  }
};
export const foul = (m, D, f, A, v, dangerous) => dangerous
  ? pick([`${N(m, f)} brings down ${N(m, v)} just outside the box. Free kick in a dangerous area.`, `Free kick to ${A.name} in a good position after ${N(m, f)} fouls ${N(m, v)}.`])
  : pick([`${N(m, f)} fouls ${N(m, v)}.`, `Free kick to ${A.name}; ${N(m, f)} was late on ${N(m, v)}.`, `${N(m, v)} goes down under the challenge from ${N(m, f)}.`, `${N(m, f)} clips the heels of ${N(m, v)}. Free kick.`, `The referee penalises ${N(m, f)} for a push on ${N(m, v)}.`]);
export const yellow = (m, D, f, A, v) => pick([`Yellow card for ${N(m, f)} of ${D.name} after a foul on ${N(m, v)}.`, `${N(m, f)} is booked for bringing down ${N(m, v)}.`, `The referee shows ${N(m, f)} a yellow card.`]);
export const yellowPen = (m, D, f) => `${N(m, f)} is booked for the foul.`;
export const secondYellow = (m, D, f) => `Second yellow card for ${N(m, f)}, and he is sent off! ${D.name} are down to ${11 - D.sentOff.size} men.`;
export const red = (m, D, f, A, v) => `Straight red card! ${N(m, f)} is sent off for a terrible challenge on ${N(m, v)}. ${D.name} are down to ${11 - D.sentOff.size} men.`;
export const dogso = (m, D, f) => `Red card! ${N(m, f)} is sent off for denying a clear goalscoring chance. ${D.name} are down to ${11 - D.sentOff.size} men.`;
export const cardReaction = (m, D) => pick([`The ${D.name} players surround the referee, but he isn't changing his mind.`, `The manager on the touchline can't believe it.`, `That changes the game.`]);
export const injury = (m, t, id) => pick([`${N(m, id)} of ${t.name} is down injured and needs treatment.`, `${N(m, id)} is down clutching his leg. The physio is on.`, `Play stops with ${N(m, id)} on the ground.`]);
export const injuryOn = (m, t, id) => pick([`${N(m, id)} is back on his feet and carries on.`, `Good news for ${t.name}: ${N(m, id)} can continue.`]);
export const injuryOff = (m, t, id) => pick([`${N(m, id)} can't continue.`, `That looks bad for ${N(m, id)}. He has to come off.`]);
export const noSubs = (m, t) => `${t.name} have no substitutions left, so they're down to ${onCount(t)} men.`;
const onCount = t => t.on.filter(s => s.pid).length;
export const penaltyAwarded = (m, A, s, D, d) => `Penalty to ${A.name}! ${N(m, d)} brings down ${N(m, s)} in the box.`;
export const penaltyStep = (m, A, k) => pick([`${N(m, k)} places the ball on the spot.`, `${N(m, k)} will take it.`]);

export const corner = (m, A, k) => pick([`Corner to ${A.name}. ${N(m, k)} to take.`, `${N(m, k)} swings in the corner.`, `${A.name} win a corner.`, `${N(m, k)} whips the corner towards the near post.`, `${N(m, k)} floats the corner to the back post.`]);
export const freekickCross = (m, A, k) => `${N(m, k)} whips the free kick into the box.`;
export const freekickLineUp = (m, A, k) => pick([`${N(m, k)} lines up the free kick.`, `${N(m, k)} stands over this one. Within range.`]);
export const cleared = (m, D, id) => pick([`${N(m, id)} heads it clear.`, `${D.name} clear their lines.`, `Cleared by ${N(m, id)}.`, `${N(m, id)} gets his head to it first and clears.`]);

export const blocked = (m, c) => c.big
  ? pick([`Huge chance for ${N(m, c.sid)}, but ${N(m, c.did)} throws himself in front of it!`, `${N(m, c.sid)} shoots from close range, blocked by ${N(m, c.did)}!`])
  : pick([`${N(m, c.sid)} shoots, but it's blocked.`, `${N(m, c.sid)} tries his luck; ${N(m, c.did)} blocks.`, `${N(m, c.sid)} lets fly, and it deflects behind off ${N(m, c.did)}.`]);
export const miss = (m, c) => {
  if (c.type === 'pen') return pick([`${N(m, c.sid)} misses the penalty! It goes wide.`, `${N(m, c.sid)} blazes the penalty over the bar!`]);
  if (c.post) return pick([`${N(m, c.sid)} hits the post! So close!`, `Off the crossbar! ${N(m, c.sid)} was inches away.`, `${N(m, c.sid)} rattles the woodwork!`]);
  if (c.big) return pick([`What a chance! ${N(m, c.sid)} is clean through but drags it wide.`, `${N(m, c.sid)} has to score, but puts it over the bar!`, `${N(m, c.cid)} sets up ${N(m, c.sid)}, who somehow misses from six yards.`, `${N(m, c.sid)} is all alone, and he scuffs it wide!`]);
  if (c.type === 'header' || c.type === 'corner') return pick([`${N(m, c.sid)} heads over.`, `${N(m, c.sid)} gets his head to it, but wide.`, `${N(m, c.sid)} glances a header just past the post.`]);
  if (c.type === 'long') return pick([`${N(m, c.sid)} tries from distance. Well over.`, `Speculative from ${N(m, c.sid)}, it flies wide.`, `${N(m, c.sid)} hits it from 30 yards, high into the stand.`]);
  if (c.type === 'freekick') return `${N(m, c.sid)}'s free kick goes over the wall and over the bar.`;
  return pick([`${N(m, c.sid)} shoots wide.`, `${N(m, c.sid)} fires over.`, `${N(m, c.sid)} curls it just past the post.`, `${N(m, c.sid)} snatches at it and it goes wide.`]);
};
export const missReaction = (m, A, sid) => pick([`${N(m, sid)} holds his head in his hands.`, `How has that not gone in?`, `The crowd can't believe it.`, `${A.name} will rue that one.`]);
export const save = (m, c) => {
  if (c.type === 'pen') return `Saved! ${N(m, c.gid)} dives to keep out ${N(m, c.sid)}'s penalty!`;
  if (c.big) return pick([`Great save! ${N(m, c.gid)} denies ${N(m, c.sid)} from close range.`, `${N(m, c.sid)} should score, but ${N(m, c.gid)} gets a hand to it!`, `Brilliant stop from ${N(m, c.gid)} to deny ${N(m, c.sid)}.`, `${N(m, c.gid)} spreads himself and blocks ${N(m, c.sid)}'s shot!`]);
  if (c.type === 'header' || c.type === 'corner') return `${N(m, c.sid)} heads on target, and ${N(m, c.gid)} catches.`;
  if (c.type === 'long') return `${N(m, c.sid)} shoots from range, straight at ${N(m, c.gid)}.`;
  if (c.type === 'freekick') return `${N(m, c.sid)}'s free kick is on target, but ${N(m, c.gid)} saves.`;
  return pick([`${N(m, c.sid)} shoots, saved by ${N(m, c.gid)}.`, `${N(m, c.gid)} gets down well to save from ${N(m, c.sid)}.`, `Comfortable save for ${N(m, c.gid)}.`, `${N(m, c.gid)} pushes ${N(m, c.sid)}'s effort round the post.`]);
};
function goalMood(m, side) {
  const us = m.score[side], them = m.score[1 - side];
  if (us === them) return pick(['All square.', 'Level again.', 'Game on.']);
  if (us === them + 1) return us === 1 ? pick(['They lead.', 'The breakthrough.', 'In front.']) : pick(['Back in front.', 'They lead again.', 'Ahead once more.']);
  if (us > them + 1) return pick(['That looks decisive.', 'Daylight now.', 'Surely that is that.']);
  return pick(['A lifeline.', 'They have one back.', 'Hope for them.']);
}
export const goal = (m, c) => {
  const who = N(m, c.sid), by = c.cid ? N(m, c.cid) : null, t = c.A.name;
  let how;
  switch (c.type) {
    case 'pen': how = `${who} sends the keeper the wrong way from the spot.`; break;
    case 'header': how = by ? `${by} crosses and ${who} heads it in.` : `${who} rises highest and heads home.`; break;
    case 'corner': how = by ? `From ${by}'s corner, ${who} powers in a header.` : `${who} heads in from the corner.`; break;
    case 'freekick': how = `${who} curls the free kick into the top corner.`; break;
    case 'long': how = `${who} hits it from 25 yards and it flies in!`; break;
    case 'through': how = by ? `${by} slides it through and ${who} finishes.` : `${who} runs through and slots it home.`; break;
    case 'dribble': how = `${who} beats his man and finishes low into the corner.`; break;
    case 'cutback': how = by ? `${by} cuts it back and ${who} sweeps it in.` : `${who} sweeps in the cut-back.`; break;
    case 'knock': how = by ? `${by} wins the long ball and knocks it down, and ${who} finishes.` : `${who} scores from the knock-down.`; break;
    default: how = by ? `${by} crosses, ${who} finishes.` : `${who} finishes.`;
  }
  return `Goal for ${t}! ${how} ${goalMood(m, c.A.side)} ${score(m)}.`;
};
export const goalReaction = (m, c) => {
  const t = c.A, home = t.side === 0;
  return pick([
    `${N(m, c.sid)} wheels away in celebration${home ? ' in front of the home fans' : ' towards the away end'}.`,
    home ? `The ground erupts!` : `The away end is bouncing!`,
    `${N(m, c.sid)} is mobbed by his team-mates.`,
    c.cid ? `What a ball that was from ${N(m, c.cid)}.` : `A moment of real quality.`,
    `${opp(m, t).name}'s players look at each other. Who was marking him?`,
  ]);
};
export const goalAnalysis = (m, c) => {
  const D = opp(m, c.A);
  return pick([
    `Looking again, the ${D.name} defence was caught square.`,
    c.did ? `${N(m, c.did)} was a yard off him, and that was all he needed.` : `Nobody got close enough to block it.`,
    `That's ${goalsFor(m, c.sid)} for ${N(m, c.sid)} tonight.`,
    `${D.name} must regroup quickly here.`,
  ]);
};
const goalsFor = (m, id) => { const n = m.teams.reduce((s, t) => s + (t.goals[id] || 0), 0); return n === 1 ? 'one' : n === 2 ? 'two' : n === 3 ? 'a hat-trick' : `${n}`; };
export const restartAfterGoal = (m, t) => pick([`${t.name} restart from the centre circle.`, `We go again, ${t.name} kick off.`]);

export const shootoutKick = (m, t, taker, gk, scored, sc) => {
  const s = scored ? pick([`${N(m, taker)} scores for ${t.name}.`, `${N(m, taker)} sends the keeper the wrong way.`, `${N(m, taker)} smashes it in.`])
    : pick([`${N(m, taker)} misses! It's wide.`, `Saved! ${N(m, gk)} keeps out ${N(m, taker)}'s penalty.`, `${N(m, taker)} hits the post!`]);
  return `${s} Penalties: ${m.teams[0].name} ${sc[0]}, ${m.teams[1].name} ${sc[1]}.`;
};
export const shootoutWon = (m, t, s) => `${t.name} win ${Math.max(...s)}–${Math.min(...s)} on penalties!`;

// Pre-match orders firing: one line for everything an order does.
export function orderLine(m, t, acts) {
  const parts = [];
  const sub = acts.find(a => a.sub);
  if (sub) parts.push(`${FN(m, sub.sub.on)} comes on for ${N(m, sub.sub.off)}`);
  const f = acts.find(a => a.f);
  const st = acts.find(a => a.st);
  if (sub && f) parts[0] += ` as ${t.name} switch to a ${formationLabel(f.f)}`;
  else if (f) parts.push(`${t.name} switch to a ${formationLabel(f.f)}`);
  if (st) {
    const w = { attack: `${sub || f ? 'and they' : `${t.name}`} push forward in search of a goal`, hold: `${sub || f ? 'and they' : `${t.name}`} drop deeper to hold on to what they have`, slow: `${sub || f ? 'and they' : `${t.name}`} slow the game right down`, normal: `${sub || f ? 'and they' : `${t.name}`} go back to their original approach` }[st.st];
    parts.push(w);
  }
  let s = parts.join(', ');
  if (sub && !f) s += `, playing ${posName(sub.sub.role).toLowerCase()}`;
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}
export const autoSub = (m, t, off, on, role) => `Substitution for ${t.name}: ${FN(m, on)} replaces ${N(m, off)}, playing ${posName(role).toLowerCase()}.`;

// ---------- Half-time show ----------

export function htStats(m) {
  const [a, b] = m.teams;
  const tot = a.st.poss + b.st.poss || 1, pa = Math.round(100 * a.st.poss / tot);
  return `First-half statistics. Possession: ${a.name} ${pa} percent, ${b.name} ${100 - pa}. Shots: ${a.st.shots} to ${b.st.shots}, with ${a.st.on} and ${b.st.on} on target. Expected goals: ${a.st.xg.toFixed(1)} to ${b.st.xg.toFixed(1)}. Corners: ${a.st.corners} to ${b.st.corners}.${a.st.yel + b.st.yel ? ` Yellow cards: ${a.st.yel} to ${b.st.yel}.` : ''}`;
}
export function pundit(m, best) {
  const [a, b] = m.teams;
  const lines = [];
  const xa = a.st.xg, xb = b.st.xg;
  const better = xa > xb + 0.4 ? a : xb > xa + 0.4 ? b : null;
  if (better) {
    const other = opp(m, better), d = lead(m, better);
    lines.push(d > 0 ? `Our pundit: "${better.name} deserve their lead. They've made the better chances and ${other.name} have rarely threatened."`
      : d === 0 ? `Our pundit: "${better.name} have been the better side, but they need to make it count. ${other.name} are still in this."`
        : `Our pundit: "${better.name} have had the better of it, believe it or not. If they keep creating like that, the goals will come."`);
  } else lines.push(pick([`Our pundit: "A tight first half. Neither side has really found a way through."`, `Our pundit: "There's very little in it. The next goal could decide this."`, `Our pundit: "Both managers will be fairly happy. It's been cagey."`]));
  if (best && m.P[best]) {
    const t = m.teams.find(t => t.on.some(s => s.pid === best) || t.off.includes(best));
    lines.push(`"${FN(m, best)} has been the standout player${t ? ` for ${t.name}` : ''}."`);
  }
  for (const t of m.teams) {
    const tr = Object.entries(t.energy).filter(([id]) => t.on.some(s => s.pid === id)).filter(([, e]) => e < 62).length;
    if (tr >= 3) { lines.push(`"${t.name} look tired already. Watch their legs in the second half."`); break; }
  }
  return lines;
}
export const elsewhere = list => list.length ? `Around the grounds: ${list.join('; ')}.` : '';

export const motm = (m, id) => `Player of the match: ${FN(m, id)}.`;
export function ftWrap(m) {
  const [a, b] = m.teams;
  const d = m.score[0] - m.score[1];
  if (d === 0) return pick([`A point apiece, and probably a fair result.`, `Honours even tonight.`, `Neither side could find a winner.`]);
  const w = d > 0 ? a : b, l = d > 0 ? b : a;
  if (Math.abs(d) >= 3) return pick([`A thumping win for ${w.name}.`, `${w.name} were in a different class tonight.`]);
  if (w.st.xg < l.st.xg - 0.5) return pick([`${w.name} rode their luck, but they'll take it.`, `${l.name} will feel hard done by.`]);
  return pick([`A deserved win for ${w.name}.`, `${w.name} take the points.`, `A good night's work for ${w.name}.`]);
}
export { ordinal, STYLE_SHIFT };
