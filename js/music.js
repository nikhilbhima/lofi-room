// The radio: plays the songs from compose.js live with the Web Audio API.
// Instruments are synthesised (FM electric piano, Karplus-Strong guitar, bell, flute, pad, bass, drums) and,
// to keep phones cool, most are rendered once into samples at start-up and then played back as samples.
// The piano is sampled (Salamander Grand, CC-BY 3.0). Everything is glued with a lofi chain: tape wow and
// flutter, soft saturation, vinyl crackle, a small dark reverb and a sidechain duck from the kick.
import { compose, chordAt, voice, PLAYLIST, radioTitle, radioStyle, COMPS, BASSES } from './compose.js';
import { rng, clamp } from './util.js';

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const RANGE = { bell: [67, 84], flute: [62, 79], pluck: [60, 76], ep: [64, 81], piano: [64, 81] };

// ---------- voices (work on any context, live or offline) ----------
function noiseBuffer(c, secs = 1) {
  const b = c.createBuffer(1, Math.floor(c.sampleRate * secs), c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
function mk(c, type, f, t, end, detune = 0) {
  const o = c.createOscillator(); o.type = type; o.frequency.value = f; if (detune) o.detune.value = detune;
  o.start(t); o.stop(end); return o;
}
const amp0 = (c, v = 0) => { const g = c.createGain(); g.gain.value = v; return g; };

// FM electric piano: a 1:1 pair for the body and a 1:14 pair for the bell-like tine at the start
function epVoice(c, dest, t, midi, dur, vel) {
  const f = mtof(midi);
  const D = clamp(3.1 - (midi - 52) * 0.05, 0.9, 3.4);
  const end = t + Math.min(dur, D) + 0.5;
  const peak = 0.5 * Math.pow(0.975, Math.max(0, midi - 60));
  const a = amp0(c); a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(peak, t + 0.004);
  a.gain.setTargetAtTime(0, t + 0.004, D / 4.6); a.gain.setTargetAtTime(0, t + dur, 0.1);
  const c1 = mk(c, 'sine', f, t, end), m1 = mk(c, 'sine', f, t, end), i1 = amp0(c);
  i1.gain.setValueAtTime(f * (1.6 + vel * 2), t); i1.gain.setTargetAtTime(f * 0.8, t, 0.6);
  m1.connect(i1); i1.connect(c1.frequency);
  const c2 = mk(c, 'sine', f, t, end), m2 = mk(c, 'sine', f * 14, t, end), i2 = amp0(c), a2 = amp0(c);
  i2.gain.setValueAtTime(f * (0.5 + vel * 0.9), t); i2.gain.setTargetAtTime(0, t, 0.03);
  a2.gain.setValueAtTime(0.45, t); a2.gain.setTargetAtTime(0, t, 0.25);
  m2.connect(i2); i2.connect(c2.frequency);
  c1.connect(a); c2.connect(a2); a2.connect(a); a.connect(dest);
  return end;
}
// music-box bell: FM at 1:4 with a quick bright attack
function bellVoice(c, dest, t, midi, dur, vel) {
  const f = mtof(midi), end = t + Math.max(dur, 0.4) + 1.6;
  const a = amp0(c); a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(0.5, t + 0.003);
  a.gain.setTargetAtTime(0, t + 0.003, 0.5); a.gain.setTargetAtTime(0, t + Math.max(dur, 0.4), 0.25);
  const o = mk(c, 'sine', f, t, end), m = mk(c, 'sine', f * 4, t, end), i = amp0(c);
  i.gain.setValueAtTime(f * 2 * vel, t); i.gain.setTargetAtTime(f * 0.12, t, 0.12);
  m.connect(i); i.connect(o.frequency); o.connect(a); a.connect(dest);
  return end;
}
// breathy flute: sine and a little triangle, late vibrato, a puff of filtered noise
function fluteVoice(c, dest, t, midi, dur, vel, noise) {
  const f = mtof(midi), end = t + dur + 0.4;
  const a = amp0(c); a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(0.45, t + 0.07);
  a.gain.setTargetAtTime(0.36, t + 0.07, 0.3); a.gain.setTargetAtTime(0, t + dur, 0.12);
  const s = mk(c, 'sine', f, t, end), tri = mk(c, 'triangle', f, t, end), tg = amp0(c, 0.16);
  const vib = mk(c, 'sine', 5.1, t, end), vg = amp0(c); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.004, t + Math.min(dur, 0.6));
  vib.connect(vg); vg.connect(s.frequency); vg.connect(tri.frequency);
  s.connect(a); tri.connect(tg); tg.connect(a);
  const n = c.createBufferSource(); n.buffer = noise; n.loop = true; n.start(t, Math.random() * 0.5); n.stop(end);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 1.5;
  const ng = amp0(c); ng.gain.setValueAtTime(0, t); ng.gain.linearRampToValueAtTime(0.16, t + 0.04); ng.gain.setTargetAtTime(0.035, t + 0.05, 0.12);
  ng.gain.setTargetAtTime(0, t + dur, 0.08);
  n.connect(bp); bp.connect(ng); ng.connect(a);
  a.connect(dest);
  return end;
}
function noiseHit(c, noise, t, end, filters, env) {
  const n = c.createBufferSource(); n.buffer = noise; n.start(t, Math.random() * 0.5); n.stop(end);
  let node = n;
  for (const [type, f, q] of filters) { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q || 0.7; node.connect(b); node = b; }
  node.connect(env);
}
// a small dusty drum machine
function drumVoice(c, dest, t, name, noise) {
  if (name === 'kick') {
    const o = mk(c, 'sine', 130, t, t + 0.6), a = amp0(c);
    o.frequency.setValueAtTime(128, t); o.frequency.exponentialRampToValueAtTime(47, t + 0.11);
    a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(1, t + 0.002); a.gain.setTargetAtTime(0, t + 0.035, 0.07);
    o.connect(a); a.connect(dest);
    const k = amp0(c); k.gain.setValueAtTime(0.22, t); k.gain.setTargetAtTime(0, t, 0.005);
    noiseHit(c, noise, t, t + 0.04, [['bandpass', 3200, 0.8]], k); k.connect(dest);
  } else if (name === 'snare') {
    const a = amp0(c); a.gain.setValueAtTime(1, t); a.gain.setTargetAtTime(0, t, 0.065);
    noiseHit(c, noise, t, t + 0.45, [['bandpass', 2300, 0.5], ['highpass', 700]], a); a.connect(dest);
    const o = mk(c, 'triangle', 196, t, t + 0.3), b = amp0(c); b.gain.setValueAtTime(0.55, t); b.gain.setTargetAtTime(0, t, 0.04);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.07); o.connect(b); b.connect(dest);
  } else if (name === 'rim') {
    const a = amp0(c); a.gain.setValueAtTime(0.9, t); a.gain.setTargetAtTime(0, t, 0.012);
    noiseHit(c, noise, t, t + 0.12, [['bandpass', 2400, 2.2]], a); a.connect(dest);
    const o = mk(c, 'sine', 830, t, t + 0.12), b = amp0(c); b.gain.setValueAtTime(0.6, t); b.gain.setTargetAtTime(0, t, 0.016); o.connect(b); b.connect(dest);
  } else if (name === 'shaker') {
    const a = amp0(c); a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(1, t + 0.014); a.gain.setTargetAtTime(0, t + 0.016, 0.032);
    noiseHit(c, noise, t, t + 0.2, [['bandpass', 6400, 1.3]], a); a.connect(dest);
  } else {
    const open = name === 'open', a = amp0(c); a.gain.setValueAtTime(1, t); a.gain.setTargetAtTime(0, t, open ? 0.13 : 0.018);
    noiseHit(c, noise, t, t + (open ? 0.7 : 0.16), [['highpass', 6000], ['peaking', 9000, 1]], a); a.connect(dest);
  }
}
const DRUMS = ['kick', 'snare', 'rim', 'hat', 'open', 'shaker'];

// render notes offline into one buffer each, so playing them later costs one buffer source instead of a synth
async function renderSet(sr, items, secs, draw) {
  const per = Math.ceil(secs * sr);
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const oc = new OAC(1, per * items.length, sr);
  const noise = noiseBuffer(oc);
  items.forEach((it, i) => draw(oc, oc.destination, i * secs + 0.002, it, noise));
  const buf = await oc.startRendering();
  const all = buf.getChannelData(0), out = new Map();
  items.forEach((it, i) => {
    const b = new AudioBuffer({ length: per, numberOfChannels: 1, sampleRate: sr });
    const d = all.subarray(i * per, (i + 1) * per), w = b.getChannelData(0);
    w.set(d);
    const fade = Math.floor(sr * 0.02);                                     // no click at the very end
    for (let j = 0; j < fade; j++) w[per - 1 - j] *= j / fade;
    out.set(it, b);
  });
  return out;
}

export function createMusic(ac, dest, { onSong, base = '', test = {} } = {}) {
  // ---------- the lofi chain ----------
  const out = ac.createGain(); out.gain.value = 1; out.connect(dest);
  const glue = ac.createDynamicsCompressor();
  glue.threshold.value = -18; glue.knee.value = 10; glue.ratio.value = 2.2; glue.attack.value = 0.02; glue.release.value = 0.3;
  glue.connect(out);
  const tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 11000; tone.Q.value = 0.4; tone.connect(glue);
  const presence = ac.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 3000; presence.Q.value = 0.7; presence.gain.value = 5;
  presence.connect(tone);
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 32; hp.connect(presence);
  const sat = ac.createWaveShaper(); sat.curve = satCurve(1.3); sat.oversample = test.oversample || 'none'; sat.connect(hp);
  const tape = ac.createDelay(2); tape.delayTime.value = 0.015; tape.connect(sat);
  lfo(0.33, 0.0017, tape.delayTime);   // wow
  lfo(5.6, 0.00008, tape.delayTime);   // flutter
  const sum = ac.createGain(); sum.connect(tape);

  // everything a song plays goes through songGain (fades, pause) and songFilter (intro and outro sweeps)
  const songFilter = ac.createBiquadFilter(); songFilter.type = 'lowpass'; songFilter.frequency.value = 20000; songFilter.Q.value = 0.5;
  const songGain = ac.createGain(); songGain.gain.value = 0;
  songFilter.connect(songGain); songGain.connect(sum);

  const verb = ac.createConvolver(); verb.buffer = makeIR(ac, test.ir || 1.7);
  const verbOut = ac.createGain(); verbOut.gain.value = 0.8; verb.connect(verbOut); verbOut.connect(songFilter);

  const bus = {};
  function chan(name, level, send, chain = []) {
    const g = ac.createGain(); g.gain.value = level;
    let node = g;
    for (const n of chain) { node.connect(n); node = n; }
    node.connect(songFilter);
    if (send) { const s = ac.createGain(); s.gain.value = send; g.connect(s); s.connect(verb); }
    bus[name] = g;
    return g;
  }
  const duck = ac.createGain();   // the kick pushes the keys, pad and bass down a touch
  const keysPan = ac.createStereoPanner(); lfo(3.2, 0.2, keysPan.pan);   // suitcase-piano tremolo
  chan('keys', 0.62, 0.24, [duck, keysPan]);
  const padDuck = ac.createGain();
  const padLP = ac.createBiquadFilter(); padLP.type = 'lowpass'; padLP.frequency.value = 1100; padLP.Q.value = 0.6;
  lfo(0.07, 280, padLP.frequency);
  chan('pad', 0.3, 0.5, [padLP, padDuck]);
  const bassDrive = ac.createWaveShaper(); bassDrive.curve = satCurve(1.7);
  const bassLP = ac.createBiquadFilter(); bassLP.type = 'lowpass'; bassLP.frequency.value = 700; bassLP.Q.value = 0.7;
  const bassDuck = ac.createGain();
  chan('bass', 0.4, 0, [bassDrive, bassLP, bassDuck]);
  const drumSat = ac.createWaveShaper(); drumSat.curve = satCurve(1.6);
  const drumLP = ac.createBiquadFilter(); drumLP.type = 'lowpass'; drumLP.frequency.value = 9500; drumLP.Q.value = 0.5;
  chan('drums', 0.6, 0.06, [drumSat, drumLP]);
  const leadLP = ac.createBiquadFilter(); leadLP.type = 'lowpass'; leadLP.frequency.value = 5000;
  chan('lead', 0.5, 0.36, [leadLP]);
  // a soft echo on the melody, three eighths behind (set per song)
  const echo = ac.createDelay(3), echoFb = ac.createGain(), echoLP = ac.createBiquadFilter(), echoOut = ac.createGain();
  echo.delayTime.value = 0.6; echoFb.gain.value = 0.3; echoLP.type = 'lowpass'; echoLP.frequency.value = 2300; echoOut.gain.value = 0.24;
  bus.lead.connect(echo); echo.connect(echoLP); echoLP.connect(echoFb); echoFb.connect(echo); echoLP.connect(echoOut); echoOut.connect(songFilter);

  // vinyl crackle runs between songs too, so it skips songGain
  const crackle = ac.createBufferSource(); crackle.buffer = makeCrackle(ac); crackle.loop = true;
  const crackleGain = ac.createGain(); crackleGain.gain.value = 0;
  crackle.connect(crackleGain); crackleGain.connect(sum); crackle.start();

  const noise = noiseBuffer(ac);

  function lfo(freq, depth, param, type = 'sine') {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq; g.gain.value = depth;
    o.connect(g); g.connect(param); o.start();
    return { o, g };
  }

  // ---------- bookkeeping: every scheduled source, so pause and skip can silence them ----------
  let live = [];
  function track(src, end) { live.push([src, end]); if (live.length > 800) prune(); }
  function prune() { const now = ac.currentTime; live = live.filter(([, e]) => e > now); }
  function stopAll(at) { for (const [s] of live) { try { s.stop(at); } catch {} } live = []; }
  const gain = (v = 0) => { const g = ac.createGain(); g.gain.value = v; return g; };
  function osc(type, f, t, end, detune = 0) { const o = mk(ac, type, f, t, end, detune); track(o, end); return o; }

  // ---------- samplers ----------
  // each set maps a midi note (or drum name) to a rendered buffer; until they're ready the live synth plays
  const sets = { ep: null, bell: null, flute: null, drums: null };
  const range = (lo, hi, step) => { const a = []; for (let m = lo; m <= hi; m += step) a.push(m); return a; };
  const ready = (async () => {
    const sr = ac.sampleRate;
    try {
      sets.drums = await renderSet(sr, DRUMS, 0.8, (c, d, t, name, n) => drumVoice(c, d, t, name, n));
      sets.ep = await renderSet(sr, range(51, 84, 3), 3.2, (c, d, t, m) => epVoice(c, d, t, m, 3.2, 0.8));
      sets.bell = await renderSet(sr, range(63, 96, 3), 2.1, (c, d, t, m) => bellVoice(c, d, t, m, 0.6, 0.85));
      sets.flute = await renderSet(sr, range(60, 81, 3), 3, (c, d, t, m, n) => fluteVoice(c, d, t, m, 2.5, 0.85, n));
    } catch { /* old browsers: keep the live synths */ }
  })();
  function nearest(set, midi) {
    let best = null, dist = 99;
    for (const m of set.keys()) { const d = Math.abs(m - midi); if (d < dist) { dist = d; best = m; } }
    return best;
  }
  // play a rendered note: pitch-shift from the nearest sample, velocity sets level and brightness
  function sample(set, t, midi, dur, vel, dest, level, release, bright) {
    const m = nearest(set, midi), buf = set.get(m);
    const src = ac.createBufferSource(); src.buffer = buf; src.playbackRate.value = Math.pow(2, (midi - m) / 12);
    const g = gain(); g.gain.setValueAtTime(level * vel, t); g.gain.setTargetAtTime(0, t + dur, release);
    let node = src;
    if (bright) { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = bright[0] + vel * bright[1]; node.connect(lp); node = lp; }
    node.connect(g); g.connect(dest);
    const end = Math.min(t + buf.duration / src.playbackRate.value, t + dur + release * 6);
    src.start(t); src.stop(end); track(src, end);
  }
  function liveVoice(fn, t, midi, dur, vel, dest, level) {
    const g = gain(level * vel); g.connect(dest);
    const end = fn(ac, g, t, midi, dur, vel, noise);
    // the live voices aren't tracked node by node; a gate on their gain handles pause and skip
    track({ stop: (at) => { g.gain.cancelScheduledValues(at); g.gain.setValueAtTime(g.gain.value, at); g.gain.linearRampToValueAtTime(0, at + 0.02); } }, end);
  }

  // ---------- instruments ----------
  function ep(t, midi, dur, vel, dest = bus.keys) {
    if (sets.ep) sample(sets.ep, t, midi, dur, vel, dest, 0.24, 0.1);
    else liveVoice(epVoice, t, midi, dur, vel, dest, 0.24);
  }
  function bell(t, midi, dur, vel, dest = bus.lead) {
    if (sets.bell) sample(sets.bell, t, midi, Math.max(dur, 0.4), vel, dest, 0.3, 0.25);
    else liveVoice(bellVoice, t, midi, dur, vel, dest, 0.3);
  }
  function flute(t, midi, dur, vel, dest = bus.lead) {
    if (sets.flute) sample(sets.flute, t, midi, Math.min(dur, 2.8), vel, dest, 0.34, 0.12);
    else liveVoice(fluteVoice, t, midi, dur, vel, dest, 0.34);
  }

  // sampled piano (Salamander), pitch-shifted from the nearest sample; falls back to the electric piano
  const piano = { buffers: new Map(), loading: null };
  function loadPiano() {
    if (piano.loading) return piano.loading;
    const names = ['A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6'];
    const midiOf = (n) => { const m = n.match(/^([A-G])(s?)(\d)$/); return 12 * (+m[3] + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0); };
    piano.loading = Promise.all(names.map((n) => fetch(`${base}audio/piano/${n}.mp3`)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((b) => ac.decodeAudioData(b)).then((buf) => piano.buffers.set(midiOf(n), buf)).catch(() => {})));
    return piano.loading;
  }
  function pianoNote(t, midi, dur, vel, dest = bus.keys) {
    if (piano.buffers.size < 8) return ep(t, midi, dur, vel, dest);
    sample(piano.buffers, t, midi, dur, vel, dest, 0.26, 0.22);
  }

  // plucked string (Karplus-Strong), rendered once per pitch
  const ksCache = new Map();
  function ksBuffer(midi) {
    if (ksCache.has(midi)) return ksCache.get(midi);
    const sr = ac.sampleRate, f = mtof(midi), N = Math.max(2, Math.round(sr / f - 0.5)), len = Math.floor(sr * 2.4);
    const b = ac.createBuffer(1, len, sr), d = b.getChannelData(0), line = new Float32Array(N);
    const r = rng(midi * 7919);
    for (let i = 0; i < N; i++) line[i] = r() * 2 - 1;
    for (let pass = 0; pass < 2; pass++) for (let i = 1; i < N; i++) line[i] = (line[i] + line[i - 1]) * 0.5;   // a softer, nylon-ish pick
    const fb = Math.pow(0.001, 1 / (f * clamp(2.6 - (midi - 48) * 0.035, 0.7, 2.6)));
    let p = 0;
    for (let i = 0; i < len; i++) {
      const x = line[p], q = (p + 1) % N;
      d[i] = x;
      line[p] = (x + line[q]) * 0.5 * fb;
      p = q;
    }
    let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak) for (let i = 0; i < len; i++) d[i] /= peak;
    const res = { buffer: b, rate: f / (sr / (N + 0.5)) };
    ksCache.set(midi, res);
    return res;
  }
  function pluck(t, midi, dur, vel, dest = bus.keys, filtered = false) {
    const { buffer, rate } = ksBuffer(midi);
    const src = ac.createBufferSource(); src.buffer = buffer; src.playbackRate.value = rate;
    const g = gain(); g.gain.setValueAtTime(0.2 * vel, t); g.gain.setTargetAtTime(0, t + dur, 0.08);
    const end = t + dur + 0.5;
    if (filtered) src.connect(g);          // a strum's strings share one filter (strumFilter)
    else { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800 + vel * 2600; src.connect(lp); lp.connect(g); }
    g.connect(dest); src.start(t); src.stop(end); track(src, end);
  }
  function strumFilter(vel) {
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800 + vel * 2600; lp.connect(bus.keys);
    return lp;
  }

  // warm pad: two detuned saws, slow in and out
  function padChord(t, notes, dur, vel) {
    const end = t + dur + 3;
    for (const midi of notes) {
      const f = mtof(midi), g = gain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.045 * vel, t + 1.4);
      g.gain.setTargetAtTime(0, t + dur, 0.8);
      for (const d of [-7, 7]) osc('sawtooth', f, t, end, d).connect(g);
      g.connect(bus.pad);
    }
  }

  function bassNote(t, midi, dur, vel, from) {
    const f = mtof(midi), end = t + dur + 0.3;
    const g = gain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.42 * vel, t + 0.012);
    g.gain.setTargetAtTime(0.3 * vel, t + 0.02, 0.25); g.gain.setTargetAtTime(0, t + dur, 0.06);
    const o = osc('sine', f, t, end), o2 = osc('sine', f * 2, t, end), g2 = gain(0.15);
    if (from) { o.frequency.setValueAtTime(mtof(from), t); o.frequency.exponentialRampToValueAtTime(f, t + 0.07); o2.frequency.setValueAtTime(mtof(from) * 2, t); o2.frequency.exponentialRampToValueAtTime(f * 2, t + 0.07); }
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(bus.bass);
  }

  // drums: the little drum machine above, rendered once into samples
  const DRUM_LEVEL = { kick: 0.5, snare: 0.42, rim: 0.36, hat: 0.2, open: 0.16, shaker: 0.14 };
  const DRUM_PAN = { kick: 0, snare: 0.04, rim: -0.1, hat: 0.22, open: 0.25, shaker: -0.3 };
  function drum(name, t, vel) {
    const buf = sets.drums && sets.drums.get(name);
    const g = gain(DRUM_LEVEL[name] * vel), p = ac.createStereoPanner(); p.pan.value = DRUM_PAN[name];
    g.connect(p); p.connect(bus.drums);
    if (buf) {
      const s = ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = 1 + (Math.random() - 0.5) * 0.02;
      s.connect(g); s.start(t); const end = t + buf.duration + 0.05; s.stop(end); track(s, end);
    } else {
      drumVoice(ac, g, t, name, noise);
      track({ stop: (at) => { g.gain.cancelScheduledValues(at); g.gain.setValueAtTime(0, at); } }, t + 0.8);
    }
    if (name === 'kick') {
      for (const d of [duck, padDuck, bassDuck]) {
        d.gain.cancelScheduledValues(t); d.gain.setValueAtTime(1, t);
        d.gain.linearRampToValueAtTime(d === bassDuck ? 0.82 : 0.7, t + 0.012);
        d.gain.setTargetAtTime(1, t + 0.04, 0.09);
      }
    }
  }

  const KEYS = { ep, piano: pianoNote, pluck };
  const LEADS = { bell, flute, pluck: (t, m, d, v) => pluck(t, m, d, v, bus.lead), ep: (t, m, d, v) => ep(t, m, d, v, bus.lead), piano: (t, m, d, v) => pianoNote(t, m, d, v, bus.lead) };

  // ---------- the song timeline ----------
  let song = null, playing = false, mood = 'day', radioN = 0;
  let nextBar = 0, nextBarTime = 0, lastVoicing = null, lastBass = null;
  let melodyCache = new Map(), bars = [];
  const played = { day: -1, night: -1 };                    // how far through each mood's named songs we are
  const queueOf = (m) => PLAYLIST.map((s, i) => [s, i]).filter(([s]) => s.mood === m).map(([, i]) => i);
  const metaFor = (i) => ({ title: PLAYLIST[i].title, mood: PLAYLIST[i].mood, style: PLAYLIST[i].style, n: i, radio: false });

  // the named songs of the current mood first, then endless radio songs with made-up titles
  function nextMeta() {
    const pool = queueOf(mood), p = played[mood] + 1;
    if (p < pool.length) { played[mood] = p; return metaFor(pool[p]); }
    radioN++;
    return { title: radioTitle(radioN), mood, style: radioStyle(radioN, mood), n: -1, radio: true };
  }
  function prevMeta() {
    const pool = queueOf(mood);
    const p = song && song.radio ? pool.length - 1 : Math.max(0, played[mood] - 1);
    played[mood] = p;
    return metaFor(pool[p]);
  }

  function sectionAt(s, bar) {
    let b = bar;
    for (let i = 0; i < s.form.length; i++) {
      const [name, len, f] = s.form[i];
      if (b < len) return { name, len, f, bar: b, idx: i, next: s.form[i + 1] };
      b -= len;
    }
    return null;
  }

  function startSong(meta, at) {
    song = compose(meta.title, meta.mood, meta.style);
    song.n = meta.n; song.radio = meta.radio;
    if (song.keys === 'piano' || song.lead === 'piano') loadPiano();
    nextBar = 0; nextBarTime = at; lastVoicing = null; lastBass = null; melodyCache = new Map();
    echo.delayTime.setValueAtTime(Math.min(2.5, (60 / song.bpm) * 1.5), at);
    songFilter.frequency.cancelScheduledValues(at); songFilter.frequency.setValueAtTime(20000, at);
    songGain.gain.cancelScheduledValues(at); songGain.gain.setValueAtTime(0, at); songGain.gain.linearRampToValueAtTime(1, at + 0.05);
    // tell the page when the song is actually heard, not when it's scheduled
    const info = { title: song.title, mood: song.mood, style: song.style, n: meta.n, bpm: song.bpm, radio: meta.radio };
    if (onSong) setTimeout(() => onSong(info), Math.max(0, (at - ac.currentTime) * 1000));
  }

  // cut whatever is playing or scheduled
  function silence(fade = 0.12) {
    const t = ac.currentTime;
    songGain.gain.cancelScheduledValues(t); songGain.gain.setValueAtTime(songGain.gain.value, t); songGain.gain.linearRampToValueAtTime(0, t + fade);
    stopAll(t + fade + 0.01);
    for (const p of [tape.delayTime, songFilter.frequency, duck.gain, padDuck.gain, bassDuck.gain]) p.cancelScheduledValues(t + fade + 0.02);
    tape.delayTime.setValueAtTime(0.015, t + fade + 0.02);
    for (const d of [duck, padDuck, bassDuck]) d.gain.setValueAtTime(1, t + fade + 0.02);
    bars = [];
  }

  function scheduleBar(s, barIdx, t0) {
    const sec = sectionAt(s, barIdx);
    if (!sec) return false;
    const beat = 60 / s.bpm, barDur = beat * 4, step = barDur / 16, swingOff = (s.swing - 0.5) * 2 * step;
    const at = (st) => t0 + st * step + (((st % 2) + 2) % 2 === 1 ? swingOff : 0);
    const r = rng(s.seed ^ Math.imul(barIdx + 1, 2654435761));
    const f = sec.f, prog = f.alt ? s.alt : s.main;
    const varied = sec.name === 'a2' || sec.name === 'b2';
    bars.push({ t0, t1: t0 + barDur, drums: !!f.drums, beat });
    if (bars.length > 8) bars.shift();

    // chord spans inside this bar
    const spans = [];
    for (let st = 0; st < 16;) {
      const { chord, offset } = chordAt(prog, sec.bar + st / 16);
      const left = Math.round((chord.bars - offset) * 16);
      const len = Math.min(16 - st, Math.max(1, left));
      spans.push({ chord, st, en: st + len });
      st += len;
    }
    const spanAt = (st) => spans.find((sp) => st >= sp.st && st < sp.en) || spans[0];

    // sweeps
    if (f.filter === 'open' && sec.bar === 0) { songFilter.frequency.setValueAtTime(650, t0); songFilter.frequency.exponentialRampToValueAtTime(18000, t0 + barDur * sec.len); }
    if (f.filter === 'close' && sec.bar === 0) { songFilter.frequency.setValueAtTime(18000, t0); songFilter.frequency.exponentialRampToValueAtTime(700, t0 + barDur * sec.len); }

    // keys
    if (f.keys) {
      const play = KEYS[s.keys] || ep;
      const arp = f.arp || (s.keys === 'pluck' && !s.strum);      // a bossa guitar strums its chords
      if (arp) {
        const order = [0, 1, 2, 3, 2, 1, 0, 2];
        for (const sp of spans) {
          const v = voice(sp.chord, lastVoicing); lastVoicing = v;
          const sorted = v.slice().sort((a, b) => a - b);
          for (let st = sp.st, i = 0; st < sp.en; st += 2, i++) {
            const n = sorted[order[i % order.length] % sorted.length];
            play(at(st) + r.range(-0.004, 0.006), n, step * 3.2, 0.62 + r.range(-0.08, 0.1) + (st % 4 === 0 ? 0.08 : 0));
          }
        }
      } else {
        const pattern = COMPS[s.comps[varied ? 1 : 0]];
        const hits = [];
        for (const [st, len, vel] of pattern) hits.push({ st, en: Math.min(16, st + len), vel });
        for (const sp of spans) if (!hits.some((h) => Math.max(h.st, 0) >= sp.st && Math.max(h.st, 0) < sp.en)) hits.push({ st: sp.st, en: sp.en, vel: 0.85 });
        for (const h of hits) {
          if (h.st < 0 && barIdx === 0) h.st = 0;
          const sp = spanAt(Math.max(0, h.st));
          const v = voice(sp.chord, lastVoicing); lastVoicing = v;
          const end = Math.min(h.en, sp.en);
          const dur = Math.max(step, (end - h.st) * step - 0.03);
          const spread = r.range(0.004, 0.028), down = r.chance(0.15);
          const vel = h.vel * r.range(0.84, 1);
          const strum = s.strum ? strumFilter(vel) : null;
          const notes = strum && v.length > 3 ? v.slice(1) : v;      // a guitar strums three strings, not four
          notes.forEach((n, i) => {
            const k = down ? notes.length - 1 - i : i;
            const when = at(h.st) + k * spread + r.range(-0.003, 0.003);
            const nv = vel * (i === notes.length - 1 ? 1.05 : 0.9) * r.range(0.93, 1.03);
            if (strum) pluck(when, n, dur, nv, strum, true); else play(when, n, dur, nv);
          });
        }
      }
    }

    // pad, one swell per chord span
    if (f.pad) for (const sp of spans) {
      const v = voice(sp.chord, null, 48, 70);
      padChord(at(sp.st), v, (sp.en - sp.st) * step, 0.9);
    }

    // bass
    if (f.bass) {
      const pat = BASSES[s.bass[varied ? 1 : 0]];
      for (const [st, len, which] of pat) {
        const sp = spanAt(st), root = 33 + ((sp.chord.root - 9 + 12) % 12);
        let n = root;
        if (which === '5') n = root + 7 > 47 ? root - 5 : root + 7;
        else if (which === '3') n = root + sp.chord.tones[1] > 47 ? root + sp.chord.tones[1] - 12 : root + sp.chord.tones[1];
        else if (which === '8') n = root + 12 > 50 ? root : root + 12;
        else if (which === 'A') {
          const nx = 33 + ((chordAt(prog, sec.bar + 1).chord.root - 9 + 12) % 12);
          n = r.chance(0.6) ? nx - 1 : nx + 7 > 47 ? nx - 5 : nx + 7;
        }
        const slide = lastBass && r.chance(0.12) && Math.abs(lastBass - n) <= 5 ? lastBass : 0;
        bassNote(at(st) + r.range(-0.004, 0.004), n, len * step * 0.92, 0.85 + r.range(-0.06, 0.08), slide);
        lastBass = n;
      }
    }

    // drums
    const g = s.groove;
    const breakHats = !f.drums && f.hats;
    if (f.drums || breakHats) {
      const last = sec.bar === sec.len - 1, phraseEnd = sec.bar % 4 === 3;
      const nextQuiet = last && sec.next && !sec.next[2].drums;
      const fill = nextQuiet ? 'stop' : phraseEnd ? r.weighted([['none', 4], ['ghost', 2], ['drop', 1.5], ['open', 1.5], ['kick', 1]]) : 'none';
      const ok = (st) => !(fill === 'stop' && st >= 12) && !(fill === 'drop' && st >= 12);
      const hit = (name, st, vel, late = 0) => { if (ok(st)) drum(name, at(st) + late + r.range(-0.004, 0.004), vel * r.range(0.9, 1.05)); };
      if (f.drums) {
        for (const [st, v] of g.k || []) hit('kick', st, v);
        for (const [st, v] of g.s || []) hit('snare', st, v, r.range(0.008, 0.018));
        for (const [st, v] of g.r || []) hit('rim', st, v, r.range(0.004, 0.012));
        for (const [st, v] of g.o || []) if (r.chance(0.5)) hit('open', st, v);
        if (f.drums === 2) for (let st = 1; st < 16; st += 2) if (r.chance(0.1)) hit('snare', st, r.range(0.12, 0.22), 0.01);
        if (fill === 'ghost') for (const st of [13, 14, 15]) drum('snare', at(st) + 0.01, r.range(0.14, 0.3));
        if (fill === 'kick') hit('kick', 15, 0.6);
      }
      const hats = g.h || [];
      for (const [st, v] of hats) {
        if (fill === 'open' && st === 14) { hit('open', 14, 0.45); continue; }
        hit('hat', st, v * (breakHats ? 0.8 : 1));
      }
      if (f.drums === 2 && !g.z) for (let st = 0; st < 16; st += 2) if (r.chance(0.5)) hit('shaker', st, r.range(0.3, 0.5));
      for (const [st, v] of g.z || []) hit('shaker', st, v);
    }

    // melody
    if (f.lead) {
      const notes = melodyFor(s, sec, prog);
      const play = LEADS[s.lead] || bell;
      for (const nt of notes) if (nt.bar === sec.bar) play(at(nt.st) + r.range(-0.006, 0.008), nt.midi + (f.lead === 2 && nt.block >= 2 && s.lead !== 'flute' ? 12 : 0), nt.len * step, nt.vel);
    }

    // the end of the song
    if (f.end && sec.bar === sec.len - 1) {
      const tEnd = t0 + barDur;
      if (s.tapeStop) {
        const curve = new Float32Array(64), d = 1.4;
        for (let i = 0; i < 64; i++) { const u = (i / 63) * d; curve[i] = 0.015 + (u * u) / (2 * d); }
        tape.delayTime.setValueCurveAtTime(curve, tEnd - d * 0.6, d);
        songGain.gain.setTargetAtTime(0, tEnd + d * 0.35, 0.06);
        tape.delayTime.setValueAtTime(0.015, tEnd + d + 0.3);
      } else {
        songGain.gain.setTargetAtTime(0, tEnd - barDur * 0.3, 0.6);
      }
    }
    return true;
  }

  // a 2-bar motif re-sung over whatever chords are underneath, so it repeats without clashing
  function melodyFor(s, sec, prog) {
    const key = sec.idx;
    if (melodyCache.has(key)) return melodyCache.get(key);
    const [lo, hi] = RANGE[s.lead] || [64, 81];
    const notes = [];
    let prev = Math.round((lo + hi) / 2);
    for (let block = 0; block < sec.len / 2; block++) {
      const r = rng(s.seed * 31 + 7);              // the same decisions each block: that's what makes it a motif
      const answer = block % 2 === 1;
      const motif = s.motif;
      motif.forEach(([st, len], i) => {
        const bar = block * 2 + Math.floor(st / 16), inBar = st % 16;
        const { chord } = chordAt(prog, bar + inBar / 16);
        const tones = chord.tones.map((t) => (chord.root + t) % 12);
        const strong = inBar % 8 === 0 || len >= 6;
        const lastNote = i === motif.length - 1;
        let dir;
        const u = i / motif.length;
        if (s.contour === 'arch') dir = u < 0.5 ? 1 : -1;
        else if (s.contour === 'down') dir = -1;
        else if (s.contour === 'up') dir = 1;
        else dir = i % 2 ? -1 : 1;
        if (r.chance(0.25)) dir = -dir;
        const leap = r.chance(0.2) ? 2 : 1;
        let target = prev;
        if (i === 0 && block === 0) target = prev;
        else {
          let moves = r.int(1, 2) * leap;
          let n = prev;
          while (moves > 0) { n += dir; if (s.scale.includes(((n % 12) + 12) % 12)) moves--; }
          target = n;
        }
        if (target > hi) target -= 12; if (target < lo) target += 12;
        let pick = target;
        if (strong || (answer && lastNote)) {
          const pool = answer && lastNote ? [tones[0], tones[1]] : tones.slice(1);
          let bestD = 99;
          for (let m = lo; m <= hi; m++) if (pool.includes(m % 12) && Math.abs(m - target) < bestD) { bestD = Math.abs(m - target); pick = m; }
        } else if (!s.scale.includes(((pick % 12) + 12) % 12)) pick += 1;
        prev = pick;
        const L = answer && lastNote ? len + 4 : len;
        notes.push({ bar, st: inBar, len: Math.min(L, 32 - st), midi: pick, vel: (i === 0 ? 0.85 : 0.68) + r.range(-0.06, 0.06), block });
      });
    }
    melodyCache.set(key, notes);
    return notes;
  }

  // ---------- the clock ----------
  // a worker keeps ticking when the tab is in the background, where page timers get throttled
  const worker = (() => { try { return new Worker(`${base}js/tick.js`); } catch { return null; } })();
  function fill(until, max = 8) {
    let guard = 0;
    while (nextBarTime < until && guard++ < max) {
      if (!scheduleBar(song, nextBar, nextBarTime)) {
        startSong(nextMeta(), nextBarTime + (song.tapeStop ? 2.2 : 1.6));   // a breath of crackle between songs
        continue;
      }
      nextBar++; nextBarTime += 240 / song.bpm;
    }
  }
  function tick() {
    if (!playing || !song) return;
    fill(ac.currentTime + (document.hidden ? 3 : 1.2));
    if (Math.random() < 0.05) prune();
  }
  if (worker) worker.onmessage = tick; else setInterval(tick, 50);

  function begin(meta, delay = 0.3) {
    if (playing || song) silence();
    playing = true;
    startSong(meta, ac.currentTime + delay);
    tick();
  }

  return {
    get playing() { return playing; },
    get song() { return song && { title: song.title, mood: song.mood, style: song.style, n: song.n, bpm: song.bpm, radio: song.radio }; },
    list: PLAYLIST,
    setMood(m) { mood = m; },
    setVinyl(v) { crackleGain.gain.setTargetAtTime(v * 0.5, ac.currentTime, 0.2); },
    setSoft(v) { bus.drums.gain.setTargetAtTime(v ? 0 : 0.6, ac.currentTime, 0.8); bus.bass.gain.setTargetAtTime(v ? 0.22 : 0.4, ac.currentTime, 0.8); },
    preload() { return ready; },
    ready,
    play() {
      if (playing) return;
      if (!song) { begin(nextMeta(), 0.15); return; }
      // pick up from the top of the section we stopped in
      playing = true;
      const at = ac.currentTime + 0.15;
      nextBarTime = at;
      songGain.gain.cancelScheduledValues(at); songGain.gain.setValueAtTime(0, at); songGain.gain.linearRampToValueAtTime(1, at + 0.25);
      tick();
    },
    pause() {
      if (!playing) return;
      playing = false;
      silence(0.15);
      if (song) { const sec = sectionAt(song, nextBar); if (sec) nextBar -= sec.bar; }
    },
    toggle() { if (playing) this.pause(); else this.play(); },
    next() { begin(nextMeta()); },
    prev() { begin(prevMeta()); },
    select(i) {
      const m = PLAYLIST[i].mood, pool = queueOf(m);
      played[m] = pool.indexOf(i);
      begin(metaFor(i));
    },
    // how far into the song we are, for the player's bar
    progress() {
      if (!song) return null;
      const barDur = 240 / song.bpm, total = song.form.reduce((a, f) => a + f[1], 0) * barDur;
      const t = nextBar * barDur - (playing ? Math.max(0, nextBarTime - ac.currentTime) : 0);
      return { t: Math.max(0, Math.min(total, t)), d: total };
    },
    // a radio song heard before: its title, mood and style give the same song again
    replay(title, m, style) { begin({ title, mood: m, style, n: -1, radio: true }); },
    // offline rendering (tests): schedule everything up to `until` seconds
    renderTo(title, mood, until, style) {
      playing = true; startSong({ title, mood, style, n: -1, radio: false }, 0.05); fill(until, 10000);
    },
    // where the beat is right now, for things that move to the music
    beat() {
      if (!playing || !song) return null;
      const t = ac.currentTime - (ac.outputLatency || ac.baseLatency || 0) - 0.015;
      const b = bars.find((x) => t >= x.t0 && t < x.t1);
      if (!b) return null;
      return { pos: (t - b.t0) / b.beat, drums: b.drums, bpm: 60 / b.beat };
    },
  };
}

// ---------- generated buffers ----------
// soft clipper with unity gain for quiet signals; louder peaks round off towards 1/k
function satCurve(k) {
  const n = 2048, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / k; }
  return c;
}
// a small dark room: decaying noise that loses its highs as it fades
function makeIR(ac, secs) {
  const sr = ac.sampleRate, len = Math.floor(sr * secs), pre = Math.floor(sr * 0.014), b = ac.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr, u = t / secs;
      const env = Math.exp(-t * 3.1) * (1 - u);
      const a = 0.25 + 0.7 * u;
      lp += ((Math.random() * 2 - 1) - lp) * (1 - a);
      d[i] = lp * env * 0.6;
    }
  }
  return b;
}
// eight seconds of record surface: soft hiss, frequent small ticks, the odd louder pop
function makeCrackle(ac) {
  const sr = ac.sampleRate, len = sr * 8, b = ac.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let hp = 0, prev = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; hp = 0.97 * (hp + w - prev); prev = w; d[i] = hp * 0.006; }
    const pops = 8 * 26;
    for (let p = 0; p < pops; p++) {
      const at = Math.floor(Math.random() * (len - 400)), big = Math.random() < 0.06;
      const amp = (big ? 0.5 : 0.08 + Math.random() * 0.14) * (Math.random() < 0.5 ? -1 : 1);
      const dec = big ? 0.0016 : 0.0005;
      for (let j = 0; j < 300; j++) d[at + j] += amp * Math.exp(-j / (sr * dec)) * (j % 2 ? -0.6 : 1);
    }
  }
  return b;
}
