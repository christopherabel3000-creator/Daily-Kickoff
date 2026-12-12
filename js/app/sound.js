// Match sounds, synthesised with Web Audio (no audio files): crowd, whistles, goals, near misses, cards. From Ninety Minutes.
let ctx = null, master = null, crowdGain = null, crowdSrc = null, enabled = true;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.7;
  master.connect(ctx.destination);
  return ctx;
}

function noiseBuffer(seconds = 2) {
  const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 + w * 0.15; }
  return b;
}

export function setSound(on) {
  enabled = on;
  if (!on) stopCrowd();
}
export function soundOn() { return enabled; }

// Call from a click so the browser allows audio.
export function unlock() {
  if (!enabled) return;
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
}

export function startCrowd() {
  if (!enabled || !ensure() || crowdSrc) return;
  crowdSrc = ctx.createBufferSource();
  crowdSrc.buffer = noiseBuffer(4);
  crowdSrc.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.6;
  crowdGain = ctx.createGain();
  crowdGain.gain.value = 0.05;
  crowdSrc.connect(f); f.connect(crowdGain); crowdGain.connect(master);
  crowdSrc.start();
}

export function stopCrowd() {
  if (crowdSrc) { try { crowdSrc.stop(); } catch { /* already stopped */ } crowdSrc = null; }
}

function swell(peak, attack, hold, release, freq = 800, q = 0.7) {
  if (!enabled || !ensure()) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(attack + hold + release + 0.2);
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.setValueAtTime(peak, t + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t); src.stop(t + attack + hold + release + 0.1);
}

function tone(freq, start, dur, vol = 0.25, type = 'sine') {
  if (!enabled || !ensure()) return;
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  // Pea whistle trill.
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  lfo.frequency.value = 28; lg.gain.value = freq * 0.04;
  lfo.connect(lg); lg.connect(o.frequency);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.setValueAtTime(vol, t + dur - 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.05); lfo.start(t); lfo.stop(t + dur + 0.05);
}

export function play(kind, ours) {
  if (!enabled) return;
  switch (kind) {
    case 'whistle': tone(2900, 0, 0.35); break;
    case 'whistle2': tone(2900, 0, 0.3); tone(2900, 0.4, 0.6); break;
    case 'whistle3': tone(2900, 0, 0.3); tone(2900, 0.4, 0.3); tone(2900, 0.8, 0.9); break;
    case 'goal':
      if (ours === false) swell(0.18, 0.15, 0.4, 1.2, 400, 0.5); // the away end
      else swell(0.6, 0.25, 1.6, 2.2, 900, 0.5);
      break;
    case 'ooh': swell(0.3, 0.2, 0.2, 0.9, 500, 0.8); break;
    case 'card': tone(2900, 0, 0.5); swell(0.15, 0.1, 0.2, 0.6, 300, 0.8); break;
    case 'sub': swell(0.12, 0.3, 0.6, 0.8, 1200, 0.6); break;
    default: break;
  }
}
