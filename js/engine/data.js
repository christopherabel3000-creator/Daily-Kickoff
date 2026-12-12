// Names and fixed data for the fictional world. Everything here is invented.
import { pick, chance, shuffle } from './rng.js';

export const GAME = 'Daily Kickoff';
export const COUNTRY = 'Arland';
export const DISCORD_URL = 'https://discord.gg/AJyaS2CdY';

export const FIRST = `Aaron Abel Adam Adrian Ahmed Aidan Alan Albert Aleks Alex Alfie Ali Alvaro Amadou Andre Andrei Angel
Anton Arlo Arthur Aryan Ben Bilal Blake Bo Bram Brandon Bruno Caleb Callum Carlos Casper Cian Cole Connor Cristian
Dalton Dami Damian Daniel Dario David Dean Declan Diego Dimitri Dominic Duncan Eamon Eddie Elias Elliot Emil Emeka
Enzo Eric Ethan Evan Felix Finn Frank Freddie Gabriel Gareth George Gio Hamza Hans Harry Hector Henry Hugo Ian Ibrahim
Idris Igor Isaac Ivan Jack Jacob Jaden Jake Jamal James Jamie Jan Jason Javier Jay Joel Jonah Jordan Jorge Jose Joshua
Jude Julian Kai Kamal Karim Kasper Keith Kenji Kevin Kieran Kofi Kwame Lars Leo Leon Liam Lucas Luis Luka Malik Marco
Marcus Mario Mason Mateo Matt Max Mehdi Miguel Mikel Milan Mo Musa Nathan Neil Niall Nico Noah Oliver Omar Oscar Owen
Pablo Patrick Paul Pedro Pierre Rafael Rami Reece Rhys Ricardo Riley Robbie Roman Ronan Ross Ruben Ryan Sami Samuel Sean
Sebastian Seb Sergio Shane Simon Stefan Sven Taylor Teo Theo Thiago Thomas Tobias Tom Tomas Tyler Victor Viktor Wes
Will Xavi Yannick Yusuf Zach Zane`.split(/\s+/);

export const LAST = `Abbott Acosta Adebayo Ahmadi Akers Alvarez Andersen Archer Armstrong Asante Ashby Bailey Baker Banda Barnes
Barros Bauer Becker Bell Bennett Berg Blackwood Bonnet Booth Bosch Bowen Boyd Brady Brennan Brooks Burke Byrne Caldwell
Campbell Cardoso Carter Castillo Chambers Clarke Coleman Conti Cooper Costa Cruz Dalton Daly Davies Dawson Delgado Diallo
Dixon Doyle Duarte Dunn Eriksen Evans Farrell Ferreira Fischer Fleming Flores Foster Fox Garcia Garner Gibson Goh Gomez
Gray Greene Gunn Hale Hall Hansen Harding Harper Hayes Henderson Hoffmann Holt Hughes Hunt Ibrahim Ingram Jensen Johansson
Jones Jordan Kane Keane Keller Kelly Kemp Khan Kimura Klein Knight Koroma Kovac Kruger Lambert Lane Larsen Lawson Lee Lewis
Lindqvist Lopez Lowe Lucas Lynch Maddox Mahoney Mann Marsh Martinez Mason Mbeki Mendes Mensah Meyer Miller Moreau Moreno
Morgan Murphy Murray Nash Navarro Neville Nielsen Noble Novak Nunez Obi Okafor Oliveira Olsen Ortiz Osei Owusu Palmer
Park Parsons Patel Pearce Pereira Perry Petrov Phillips Pires Porter Price Quinn Ramos Reid Reyes Richter Riley Rios
Rivera Roberts Robinson Rocha Rossi Rowe Russo Ryan Saldana Santos Sato Schmidt Schneider Scott Sharpe Silva Sim Sloane
Smith Sorensen Stark Stone Sullivan Suzuki Sweeney Tanaka Taylor Teixeira Thornton Torres Traore Turner Vance Vargas Vega
Vidal Vogel Wagner Walsh Ward Warren Watson Weber West Whelan Wilde Wolfe Wong Wright Yeboah Young Zielinski`.split(/\s+/);

const TOWN_A = `Ash Bar Bel Black Bram Brook Cal Car Clay Cold Cor Dal Dun East Elm Fair Fen Glen Gold Grey Hal Har Hart High
Hol Iron Kel Ken King Lang Lark Lin Long Mar Mill Mor New North Oak Pen Port Red Ros Salt Sand Shel Silver South Stan Stone
Sum Thorn Tre Val War West White Wil Win Wolf`.split(/\s+/);
const TOWN_B = `bridge bury by caster cliffe combe dale den field ford gate ham haven hill holme hurst ington ley mere minster
mouth ness port stead stoke ton vale wick worth wood`.split(/\s+/);
const SUFFIX = ['United', 'City', 'Town', 'Athletic', 'Rovers', 'Wanderers', 'Albion', 'FC', 'Harriers', 'Rangers', 'County',
  'Borough', 'Villa', 'Swifts', 'Celtic', 'Thistle', 'Argyle', 'Victoria', 'Olympic', 'Corinthians'];
const PREFIX = ['Sporting', 'Real', 'Dynamo', 'Inter', 'Athletic'];
const GROUND = ['Park', 'Road', 'Lane', 'Stadium', 'Arena', 'Meadow', 'Fields', 'Ground'];

export const COLORS = [
  ['red', '#c8102e'], ['white', '#f8fafc'], ['royal blue', '#1d4ed8'], ['navy', '#0b1f4b'], ['sky blue', '#6cabdd'],
  ['green', '#15803d'], ['black', '#111111'], ['yellow', '#facc15'], ['orange', '#f97316'], ['claret', '#7a263a'],
  ['purple', '#6b21a8'], ['maroon', '#7f1d1d'], ['gold', '#b8860b'], ['grey', '#6b7280'], ['amber', '#f59e0b'], ['teal', '#0f766e'],
];
export const colorHex = name => (COLORS.find(c => c[0] === name) || COLORS[0])[1];

// Unique town names for a world. Used names are passed in so new leagues never repeat one.
export function townName(used) {
  for (let i = 0; i < 500; i++) {
    const a = pick(TOWN_A), b = pick(TOWN_B);
    let t = a + b;
    if (a.endsWith(b[0]) && chance(0.7)) continue;
    if (chance(0.06)) t = `${t} ${pick(['Bay', 'Cross', 'Green', 'Heath', 'Park', 'Falls'])}`;
    if (!used.has(t)) { used.add(t); return t; }
  }
  const t = `New ${pick(TOWN_A)}${pick(TOWN_B)} ${used.size}`;
  used.add(t);
  return t;
}
export function clubName(town) {
  if (chance(0.07)) return `${pick(PREFIX)} ${town}`;
  return `${town} ${pick(SUFFIX)}`;
}
export function groundName(town, clubN) {
  if (chance(0.35)) return `${town} ${pick(GROUND)}`;
  if (chance(0.5)) return `${pick(LAST)} ${pick(['Park', 'Stadium', 'Road'])}`;
  return `The ${pick(['Old', 'New', 'Royal', 'Victoria', 'Memorial', 'Riverside', 'Hillside', 'Priory'])} ${pick(['Ground', 'Park', 'Stadium'])}`;
}
export function clubColors() {
  const c = shuffle(COLORS.map(x => x[0]).slice());
  let a = c[0], b = c[1];
  if (a === b) b = 'white';
  return [a, b];
}
export function shortName(name) {
  const w = name.replace(/^(Sporting|Real|Dynamo|Inter|Athletic) /, '').split(' ')[0];
  return w.length <= 12 ? w : w.slice(0, 12);
}

// League names by tier and branch: tier 1 is the Premier Division; below it each league splits into two.
const REGION2 = ['North', 'South'];
const REGION3 = ['North-West', 'North-East', 'South-West', 'South-East'];
export function leagueName(tier, index) {
  if (tier === 1) return 'Premier Division';
  const div = ['', '', 'First Division', 'Second Division', 'Third Division', 'Fourth Division', 'Fifth Division'][tier] || `Division ${tier - 1}`;
  if (tier === 2) return `${div} ${REGION2[index] || index + 1}`;
  if (tier === 3) return `${div} ${REGION3[index] || index + 1}`;
  return `${div} ${REGION3[Math.floor(index / Math.pow(2, tier - 3)) % 4]} ${index % Math.pow(2, tier - 3) + 1}`;
}

// Words that may not appear in club or manager names.
const BLOCK = ['fuck', 'shit', 'cunt', 'nigg', 'fag', 'bitch', 'whore', 'slut', 'rape', 'nazi', 'hitler', 'porn', 'dick', 'cock', 'pussy', 'wank', 'twat', 'bastard', 'retard', 'kike', 'spic', 'chink'];
export function cleanName(s, min = 2, max = 28) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (t.length < min || t.length > max) return null;
  if (!/^[\p{L}\p{N} .'&-]+$/u.test(t)) return null;
  const low = t.toLowerCase().replace(/[^a-z]/g, '');
  if (BLOCK.some(w => low.includes(w))) return null;
  return t;
}
