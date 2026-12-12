// Seeded random numbers (mulberry32), so a match or a day can be replayed exactly from its seed.
let s = 1;

export function hash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
export function seed(x) { s = (typeof x === 'string' ? hash(x) : x >>> 0) || 1; }
export function rngState() { return s; }
export function rand() {
  s = (s + 0x6D2B79F5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));
export const pick = arr => arr[Math.floor(rand() * arr.length)];
export const chance = p => rand() < p;
export function normal() {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export function poisson(lambda) {
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rand(); } while (p > L && k < 50);
  return k - 1;
}
export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}
export function weighted(items, w) {
  if (!items.length) return undefined;
  let tot = 0;
  const ws = items.map(x => { const v = Math.max(0, w(x)); tot += v; return v; });
  if (tot <= 0) return items[0];
  let r = rand() * tot;
  for (let i = 0; i < items.length; i++) { if ((r -= ws[i]) <= 0) return items[i]; }
  return items[items.length - 1];
}
// Run fn with its own seed, then put the previous random state back.
export function withSeed(x, fn) {
  const keep = s;
  seed(x);
  try { return fn(); } finally { s = keep; }
}
