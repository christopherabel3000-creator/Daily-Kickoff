// Plays many matches and checks the engine's numbers look like real football.
import { makePlayer, squadTemplate } from '../js/engine/players.js';
import { aiPlan, effectivePlan } from '../js/engine/tactics.js';
import { simulate, realOffset } from '../js/engine/match.js';
import { seed } from '../js/engine/rng.js';
let nid = 1;
function team(id, q) {
  const players = {};
  for (const code of squadTemplate()) { const { p } = makePlayer('p' + (nid++), { quality: q, code, cid: id }); players[p.id] = p; }
  const club = { id, name: id === 'c1' ? 'Ashbridge United' : 'Kelmouth Rovers' };
  const plan = effectivePlan(aiPlan(club, Object.values(players)), Object.values(players));
  return { id, name: club.name, players, plan, fam: { f: 60, s: 60 }, coach: 5 };
}
seed(42);
const N = +process.argv[2] || 500;
let goals = 0, hw = 0, dr = 0, aw = 0, lines = 0, yel = 0, red = 0, inj = 0, orders = 0, maxGoals = 0, quietMins = 0, totalMins = 0;
const qa = +process.argv[3] || 45, qb = +process.argv[4] || 45;
for (let i = 0; i < N; i++) {
  seed(1000 + i);
  const h = team('c1', qa), a = team('c2', qb);
  const r = simulate({ home: h, away: a, seed: 77 + i, knockout: i % 10 === 0 });
  const g = r.score[0] + r.score[1]; goals += g; maxGoals = Math.max(maxGoals, g);
  if (r.winner === 0) hw++; else if (r.winner === 1) aw++; else dr++;
  lines += r.events.length; yel += r.stats[0].yel + r.stats[1].yel; red += r.stats[0].red + r.stats[1].red;
  inj += Object.values(r.players).filter(p => p.inj).length;
  orders += r.events.filter(e => e.k === 'order').length;
  const mins = new Set(r.events.filter(e => e.p === 1 || e.p === 3).map(e => e.p + ':' + e.c));
  totalMins += 90 + (r.plen[1] / 60 - 45) + (r.plen[3] / 60 - 45);
  quietMins += (90 + (r.plen[1] / 60 - 45) + (r.plen[3] / 60 - 45)) - mins.size;
}
console.log({ N, goalsPerMatch: (goals / N).toFixed(2), home: (hw / N).toFixed(3), draw: (dr / N).toFixed(3), away: (aw / N).toFixed(3), linesPerMatch: (lines / N).toFixed(0), yellow: (yel / N).toFixed(2), red: (red / N).toFixed(3), injuries: (inj / N).toFixed(2), ordersFired: (orders / N).toFixed(2), maxGoals, quietMinuteShare: (quietMins / totalMins).toFixed(3) });
const gpm = goals / N, hwr = hw / N;
const bad = [];
if (gpm < 2.2 || gpm > 3.3) bad.push(`goals per match ${gpm.toFixed(2)}`);
if (qa === qb && (hwr < 0.38 || hwr > 0.56)) bad.push(`home win rate ${hwr.toFixed(2)}`);
if (lines / N < 120) bad.push('too little commentary');
if (quietMins / totalMins > 0.15) bad.push('too many silent minutes');
console.log(bad.length ? `FAIL: ${bad.join(', ')}` : 'engine numbers look right');
process.exit(bad.length ? 1 : 0);
