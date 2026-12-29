// The composer: turns a song title into a whole lofi song (key, tempo, chords, voicings, groove, melody, form).
// Every choice comes from a curated set of parts that are known to sound good together, picked by a seeded
// random generator, so the same title always gives the same song and no song is ever a random mess.
import { rng, hashString } from './util.js';

// ---------- harmony ----------
export const CHORDS = {
  maj7: [0, 4, 7, 11], maj9: [0, 4, 7, 11, 14], six9: [0, 4, 7, 9, 14], add9: [0, 4, 7, 14],
  m7: [0, 3, 7, 10], m9: [0, 3, 7, 10, 14], m11: [0, 3, 7, 10, 14, 17], m6: [0, 3, 7, 9],
  dom9: [0, 4, 7, 10, 14], dom13: [0, 4, 10, 14, 21], sus9: [0, 5, 7, 10, 14], dom7b9: [0, 4, 7, 10, 13],
  m7b5: [0, 3, 6, 10],
};
// [root offset from the tonic, chord, bars]; bars default to 1
const MAJOR = [
  [[0, 'maj9'], [9, 'm9'], [2, 'm9'], [7, 'dom13']],          // I vi ii V
  [[5, 'maj9'], [4, 'm7'], [2, 'm9'], [0, 'maj9']],           // IV iii ii I
  [[2, 'm9'], [7, 'dom13'], [0, 'maj9'], [0, 'six9']],        // ii V I
  [[5, 'maj9'], [7, 'sus9'], [4, 'm7'], [9, 'm9']],           // IV V iii vi, the "royal road"
  [[0, 'maj9'], [5, 'maj9'], [0, 'maj9'], [5, 'maj9']],       // I IV, a slow sway
  [[5, 'maj9'], [4, 'dom7b9'], [9, 'm9'], [7, 'm9', 0.5], [0, 'dom9', 0.5]], // "just the two of us"
  [[0, 'maj9'], [4, 'm7'], [5, 'maj9'], [5, 'm6']],           // I iii IV iv, the sad borrowed iv
  [[9, 'm9'], [5, 'maj9'], [0, 'maj9'], [7, 'sus9']],         // vi IV I V
  [[2, 'm9'], [4, 'm7'], [5, 'maj9'], [7, 'dom13']],          // ii iii IV V, climbing
  [[0, 'maj9'], [2, 'm9'], [4, 'm7'], [5, 'maj9']],           // I ii iii IV
];
const MINOR = [
  [[0, 'm9'], [5, 'm9'], [10, 'dom13'], [3, 'maj9']],         // i iv bVII bIII
  [[0, 'm9'], [8, 'maj9'], [3, 'maj9'], [10, 'dom9']],        // i bVI bIII bVII
  [[0, 'm9'], [5, 'dom9'], [0, 'm9'], [5, 'dom9']],           // dorian i IV
  [[2, 'm7b5'], [7, 'dom7b9'], [0, 'm9'], [0, 'm11']],        // minor ii V i
  [[8, 'maj9'], [7, 'dom7b9'], [0, 'm9'], [0, 'm11']],        // bVI V i
  [[0, 'm11'], [3, 'maj9'], [5, 'm9'], [7, 'm9']],            // i bIII iv v
  [[0, 'm9'], [10, 'six9'], [8, 'maj9'], [7, 'm9']],          // i bVII bVI v, walking down
  [[5, 'm9'], [7, 'm9'], [0, 'm9'], [0, 'm11']],              // iv v i
  [[0, 'm9'], [0, 'm11'], [8, 'maj9'], [10, 'dom9']],         // i i bVI bVII
  [[3, 'maj9'], [2, 'm7b5'], [7, 'dom7b9'], [0, 'm9']],       // bIII ii V i
];
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10] };

// expand a progression into chords with absolute pitch classes and lengths in bars
function chordsOf(prog, tonic, stretch) {
  return prog.map(([off, q, bars = 1]) => ({ root: (tonic + off) % 12, q, tones: CHORDS[q], bars: bars * stretch }));
}

// pick the voicing of `chord` that moves least from `prev`, inside lo..hi
export function voice(chord, prev, lo = 53, hi = 77) {
  let tones = chord.tones.slice();
  if (tones.length >= 5) tones = tones.filter((t) => t !== 0);              // the bass has the root
  if (tones.length >= 5) tones = tones.filter((t) => t !== 7);              // and the fifth is the least needed
  const pcs = tones.map((t) => (chord.root + t) % 12);
  const cands = [];
  for (let inv = 0; inv < pcs.length; inv++) {
    const order = pcs.slice(inv).concat(pcs.slice(0, inv));
    for (let base = lo - 12; base <= hi; base++) {
      if ((base % 12 + 12) % 12 !== order[0]) continue;
      const v = [base];
      for (let i = 1; i < order.length; i++) {
        let n = v[i - 1] + 1;
        while ((n % 12 + 12) % 12 !== order[i]) n++;
        v.push(n);
      }
      cands.push(v);
      if (v.length >= 4) {                                                  // drop-2: second voice from the top down an octave
        const d = v.slice(); const x = d.splice(d.length - 2, 1)[0] - 12; d.unshift(x); cands.push(d.sort((a, b) => a - b));
      }
    }
  }
  let best = null, bestScore = Infinity;
  for (const v of cands) {
    if (v[0] < lo || v[v.length - 1] > hi) continue;
    let s = 0;
    if (prev) {
      const a = v.slice().sort((x, y) => x - y), b = prev.slice().sort((x, y) => x - y);
      const n = Math.max(a.length, b.length);
      for (let i = 0; i < n; i++) s += Math.abs((a[Math.min(i, a.length - 1)]) - (b[Math.min(i, b.length - 1)]));
      s += Math.abs(a[a.length - 1] - b[b.length - 1]) * 0.6;              // keep the top line smooth
    } else {
      s += Math.abs((v[0] + v[v.length - 1]) / 2 - 64);
    }
    for (let i = 1; i < v.length; i++) if (v[i] - v[i - 1] < 3 && v[i - 1] < 58) s += 6;   // muddy low clusters
    if (v[v.length - 1] - v[0] > 15) s += 3;
    if (s < bestScore) { bestScore = s; best = v; }
  }
  return best || pcs.map((p) => 60 + p);
}

// ---------- rhythm ----------
// keys comping: [16th step, length in 16ths, velocity]; negative steps push in ahead of the bar
const COMPS = {
  whole: [[0, 16, 1]],
  push: [[-2, 18, 1]],
  halves: [[0, 8, 1], [8, 8, 0.78]],
  charleston: [[0, 3, 1], [6, 10, 0.82]],
  dotted: [[0, 6, 1], [6, 10, 0.8]],
  pushHalf: [[-2, 10, 1], [10, 6, 0.72]],
  lazy: [[1, 15, 0.95]],
  offbeats: [[2, 4, 0.78], [6, 2, 0.6], [10, 4, 0.78], [14, 2, 0.55]],
};
const COMP_KEYS = Object.keys(COMPS);     // what a song without a style picks from (styles add their own below)
// bass: [step, length, which note]
const BASSES = {
  root: [[0, 14, 'R']],
  long: [[0, 16, 'R']],
  rootFive: [[0, 8, 'R'], [10, 5, '5']],
  bounce: [[0, 6, 'R'], [6, 2, 'R'], [10, 6, '8']],
  syncop: [[0, 3, 'R'], [3, 8, 'R'], [14, 2, 'A']],
  kick: [[0, 5, 'R'], [7, 3, 'R'], [10, 6, '5']],
  walkup: [[0, 8, 'R'], [8, 4, '5'], [12, 4, 'A']],
};
const BASS_KEYS = Object.keys(BASSES);
// drums: k kick, s snare, r rim, h closed hat, o open hat, z shaker; [step, velocity]
const HAT8 = [[0, 0.55], [2, 0.32], [4, 0.5], [6, 0.32], [8, 0.55], [10, 0.32], [12, 0.5], [14, 0.34]];
const HAT16 = [[0, 0.5], [1, 0.18], [2, 0.32], [3, 0.16], [4, 0.46], [5, 0.18], [6, 0.32], [7, 0.2],
  [8, 0.5], [9, 0.18], [10, 0.32], [11, 0.16], [12, 0.46], [13, 0.18], [14, 0.34], [15, 0.22]];
const SHAKE = [[0, 0.4], [2, 0.6], [4, 0.4], [6, 0.65], [8, 0.4], [10, 0.6], [12, 0.4], [14, 0.7]];
const GROOVES = [
  { name: 'boom bap', k: [[0, 1], [7, 0.7], [10, 0.9]], s: [[4, 1], [12, 1]], h: HAT8 },
  { name: 'nod', k: [[0, 1], [3, 0.55], [8, 0.9]], s: [[4, 1], [12, 1], [15, 0.28]], h: HAT8 },
  { name: 'lean', k: [[0, 1], [10, 0.85]], s: [[4, 1], [12, 1]], h: HAT16 },
  { name: 'skip', k: [[0, 1], [6, 0.65], [9, 0.8]], s: [[4, 1], [12, 0.95]], h: HAT8, o: [[14, 0.35]] },
  { name: 'half', k: [[0, 1], [11, 0.7]], s: [[8, 1]], h: HAT8, half: true },
  { name: 'rim', k: [[0, 1], [8, 0.85]], r: [[4, 0.9], [12, 0.9], [14, 0.35]], z: SHAKE },
  { name: 'shuffle', k: [[0, 1], [7, 0.6], [8, 0.8]], s: [[4, 1], [12, 1]], h: HAT8, z: SHAKE },
];

// melody rhythms over two bars: [step, length]
const MOTIFS = [
  [[0, 4], [6, 2], [8, 6], [16, 4], [22, 8]],
  [[2, 2], [4, 4], [10, 6], [18, 2], [20, 10]],
  [[0, 2], [2, 2], [4, 8], [14, 2], [16, 12]],
  [[3, 3], [6, 6], [12, 4], [19, 3], [22, 8]],
  [[0, 6], [6, 6], [12, 4], [16, 14]],
  [[4, 2], [6, 2], [8, 4], [12, 4], [20, 2], [22, 2], [24, 8]],
  [[0, 3], [3, 3], [6, 10], [24, 2], [26, 6]],
  [[6, 2], [8, 2], [10, 6], [22, 2], [24, 8]],
];

// ---------- styles ----------
// A song can lean one way: bossa, jazz, chillhop, focus, piano or sleep. A style narrows the same curated
// progressions and instruments and adds a few parts of its own; a song without one is composed exactly as before.
COMPS.bossa = [[0, 3, 0.9], [3, 3, 0.72], [6, 4, 0.85], [10, 2, 0.74], [12, 4, 0.8]];   // the guitar's bossa push
BASSES.bossa = [[0, 6, 'R'], [6, 2, '5'], [8, 6, '5'], [14, 2, 'R']];
BASSES.walk = [[0, 4, 'R'], [4, 4, '3'], [8, 4, '5'], [12, 4, 'A']];                    // a walking line, one note a beat
const BOSSA = { name: 'bossa', k: [[0, 0.8], [6, 0.45], [8, 0.7], [14, 0.45]], r: [[0, 0.5], [3, 0.75], [6, 0.7], [10, 0.75], [13, 0.65]], z: SHAKE };
const BRUSH = { name: 'brush', k: [[0, 0.7], [10, 0.5]], s: [[4, 0.42], [12, 0.48]], z: SHAKE };
const G = Object.fromEntries(GROOVES.map((g) => [g.name, g]));
// major / minor: which progressions (by index above) the style uses; weights for keys and lead
const STYLES = {
  bossa: { minor: 0.25, modes: ['dorian'], bpm: [84, 92], swing: [0.5, 0.53], major: [0, 2, 8, 9], minorProgs: [2, 3],
    keys: [['pluck', 1]], strum: true, lead: [['flute', 4], ['bell', 1]], grooves: [BOSSA], comps: ['bossa'], bass: ['bossa'], pad: 0.15, stretch: 0.2 },
  jazz: { minor: 0.55, bpm: [70, 80], swing: [0.62, 0.67], major: [2, 5, 0], minorProgs: [3, 9, 4],
    keys: [['ep', 3], ['piano', 2]], lead: [['flute', 3], ['ep', 1], ['piano', 1]], grooves: [BRUSH, G.shuffle],
    comps: ['charleston', 'pushHalf', 'dotted', 'halves'], bass: ['walk'], pad: 0.3, stretch: 0.25 },
  chillhop: { minor: 0.15, bpm: [88, 94], swing: [0.56, 0.6], major: [0, 3, 5, 7, 8], minorProgs: [0, 2],
    keys: [['piano', 3], ['ep', 2]], lead: [['bell', 3], ['pluck', 2]], grooves: [G['boom bap'], G.nod, G.skip],
    comps: ['charleston', 'offbeats', 'dotted', 'pushHalf'], bass: ['bounce', 'syncop', 'kick'], pad: 0.2, stretch: 0 },
  focus: { minor: 0.4, modes: ['dorian', 'minor'], bpm: [78, 84], swing: [0.55, 0.6], major: [4, 1], minorProgs: [2, 7],
    keys: [['ep', 3], ['piano', 2]], lead: [['ep', 2], ['bell', 1]], grooves: [G.lean, G.nod],
    comps: ['whole', 'push', 'lazy'], bass: ['root', 'rootFive'], pad: 0.6, stretch: 0.5, steady: true },
  piano: { minor: 0.7, bpm: [66, 74], swing: [0.56, 0.62], major: [6, 7, 1], minorProgs: [6, 1, 8, 0],
    keys: [['piano', 1]], lead: [['piano', 1]], grooves: [G.half, G.nod],
    comps: ['halves', 'lazy', 'dotted', 'whole'], bass: ['long', 'root'], pad: 0.35, stretch: 0.5 },
  sleep: { minor: 0.5, bpm: [60, 66], swing: [0.55, 0.6], major: [4, 1, 6], minorProgs: [7, 2],
    keys: [['piano', 3], ['ep', 1]], lead: [['flute', 1], ['bell', 1]], grooves: [G.half],
    comps: ['whole', 'lazy', 'push'], bass: ['long'], pad: 1, stretch: 1, drumless: true },
};

// the radio's endless songs lean a style now and then, so it doesn't drift into one sound
export function radioStyle(n, mood) {
  const r = rng(hashString('style' + n + mood));
  return mood === 'night'
    ? r.weighted([[null, 5], ['jazz', 1.5], ['piano', 1], ['focus', 1]])
    : r.weighted([[null, 5], ['chillhop', 1.5], ['bossa', 1], ['focus', 1]]);
}

// ---------- songs ----------
// The order is the order they play in; a style mixes them up so two of a kind rarely sit together.
export const PLAYLIST = [
  { title: 'cold coffee', mood: 'day' },
  { title: 'corner café', mood: 'day', style: 'bossa' },
  { title: 'window seat', mood: 'day' },
  { title: 'slow morning', mood: 'day' },
  { title: 'bike to work', mood: 'day', style: 'chillhop' },
  { title: 'desk plant', mood: 'day' },
  { title: 'rooftop pigeons', mood: 'day' },
  { title: 'balcony bossa', mood: 'day', style: 'bossa' },
  { title: 'laundry sunday', mood: 'day' },
  { title: 'deep work', mood: 'day', style: 'focus' },
  { title: 'paper planes', mood: 'day' },
  { title: 'lunch break', mood: 'day' },
  { title: '2am commit', mood: 'night' },
  { title: 'blue hour', mood: 'night', style: 'jazz' },
  { title: 'yellow lamp', mood: 'night' },
  { title: 'rain on 4th street', mood: 'night' },
  { title: 'midnight piano', mood: 'night', style: 'piano' },
  { title: 'water tower', mood: 'night' },
  { title: 'last train home', mood: 'night' },
  { title: 'late set', mood: 'night', style: 'jazz' },
  { title: 'soft reboot', mood: 'night' },
  { title: 'cat on the keyboard', mood: 'night' },
  { title: 'after hours', mood: 'night' },
  { title: 'lights out', mood: 'night', style: 'sleep' },
];
const WORDS_A = ['quiet', 'warm', 'sleepy', 'late', 'small', 'blue', 'soft', 'paper', 'lazy', 'golden', 'faded', 'tiny', 'slow', 'cloudy', 'velvet', 'hazy'];
const WORDS_B = ['window', 'static', 'tea', 'street', 'notebook', 'radio', 'sweater', 'balcony', 'streetlight', 'sunday', 'tape', 'kettle', 'moon', 'pencil', 'bus stop', 'puddle'];
export function radioTitle(n) {
  const r = rng(hashString('radio' + n));
  return `${r.pick(WORDS_A)} ${r.pick(WORDS_B)}`;
}

export function compose(title, mood, style) {
  if (STYLES[style]) return composeStyled(title, mood, style);
  const r = rng(hashString(title));
  const night = mood === 'night';
  const minor = night ? r.chance(0.72) : r.chance(0.22);
  const mode = minor ? (r.chance(0.35) ? 'dorian' : 'minor') : 'major';
  const bpm = night ? r.int(66, 80) : r.int(74, 88);
  const swing = r.range(0.55, 0.64);
  const tonic = r.pick(minor ? [2, 4, 5, 7, 9, 0] : [5, 3, 8, 2, 7, 0, 10]);
  const stretch = r.chance(night ? 0.45 : 0.3) ? 2 : 1;                       // two bars per chord for slower songs
  const progs = minor ? MINOR : MAJOR;
  const main = chordsOf(r.pick(progs), tonic, stretch);
  let altProg = r.pick(progs); if (altProg === main) altProg = progs[(progs.indexOf(altProg) + 1) % progs.length];
  const alt = chordsOf(altProg, tonic, stretch);
  const keys = night ? r.weighted([['ep', 6], ['piano', 3], ['pluck', 1]]) : r.weighted([['piano', 5], ['ep', 3], ['pluck', 2]]);
  const lead = r.weighted([['bell', 3], ['flute', 3], ['pluck', 2], ['ep', 2]]);
  const groove = r.pick(GROOVES);
  const comps = [r.pick(COMP_KEYS), r.pick(COMP_KEYS)];
  const bass = [r.pick(BASS_KEYS), r.pick(BASS_KEYS)];
  const motif = r.pick(MOTIFS);
  const contour = r.pick(['arch', 'down', 'up', 'wave']);
  const pad = r.chance(night ? 0.55 : 0.3);
  const arp = keys === 'pluck' || r.chance(0.25);

  // the form: [name, bars, what plays]
  const form = [
    ['intro', 4, { keys: 1, pad, filter: 'open' }],
    ['a', 8, { keys: 1, drums: 1, bass: 1, pad }],
    ['b', 8, { keys: 1, drums: 1, bass: 1, lead: 1 }],
    ['a2', 8, { keys: 1, drums: 2, bass: 1, arp, pad }],
    ['break', 4, { keys: 1, lead: 1, pad: true, alt: true, hats: r.chance(0.5) }],
    ['b2', 8, { keys: 1, drums: 1, bass: 1, lead: 2 }],
    ['outro', 4, { keys: 1, pad, filter: 'close', end: true }],
  ];
  return {
    title, mood, mode, bpm, swing, tonic, main, alt, keys, lead, groove, comps, bass, motif, contour, form,
    seed: hashString(title), tapeStop: r.chance(0.4),
    scale: SCALE[mode].map((s) => (s + tonic) % 12),
  };
}

// a song in a style: the same shape of song, with every pick narrowed to what that style uses
function composeStyled(title, mood, style) {
  const st = STYLES[style], r = rng(hashString(title + '|' + style));
  const minor = r.chance(st.minor);
  const mode = minor ? r.pick(st.modes || ['minor', 'dorian']) : 'major';
  const bpm = r.int(st.bpm[0], st.bpm[1]);
  const swing = r.range(st.swing[0], st.swing[1]);
  const tonic = r.pick(minor ? [2, 4, 5, 7, 9, 0] : [5, 3, 8, 2, 7, 0, 10]);
  const stretch = r.chance(st.stretch) ? 2 : 1;
  const progs = minor ? MINOR : MAJOR, picks = minor ? st.minorProgs : st.major;
  const mainI = r.pick(picks);
  let altI = r.pick(picks); if (altI === mainI && picks.length > 1) altI = picks[(picks.indexOf(mainI) + 1) % picks.length];
  const main = chordsOf(progs[mainI], tonic, stretch), alt = chordsOf(progs[altI], tonic, stretch);
  const keys = r.weighted(st.keys), lead = r.weighted(st.lead);
  const groove = r.pick(st.grooves);
  const comps = [r.pick(st.comps), r.pick(st.comps)];
  const bass = [r.pick(st.bass), r.pick(st.bass)];
  const motif = r.pick(MOTIFS);
  const contour = r.pick(['arch', 'down', 'up', 'wave']);
  const pad = r.chance(st.pad);
  const arp = !st.strum && !st.drumless && r.chance(0.2);
  const d = st.drumless ? 0 : 1;
  const form = [
    ['intro', 4, { keys: 1, pad, filter: 'open' }],
    ['a', 8, { keys: 1, drums: d, bass: 1, pad }],
    ['b', 8, { keys: 1, drums: d, bass: 1, lead: 1 }],
    ['a2', 8, { keys: 1, drums: d && 2, bass: 1, arp, pad }],
    st.steady   // focus keeps the groove going through the break
      ? ['break', 4, { keys: 1, drums: 1, bass: 1, pad: true, alt: true }]
      : ['break', 4, { keys: 1, lead: 1, pad: true, alt: true, hats: !st.drumless && r.chance(0.5) }],
    ['b2', 8, { keys: 1, drums: d, bass: 1, lead: st.drumless ? 1 : 2 }],
    ['outro', 4, { keys: 1, pad, filter: 'close', end: true }],
  ];
  return {
    title, mood, style, mode, bpm, swing, tonic, main, alt, keys, lead, groove, comps, bass, motif, contour, form,
    strum: !!st.strum, seed: hashString(title + '|' + style), tapeStop: !st.drumless && r.chance(0.4),
    scale: SCALE[mode].map((s) => (s + tonic) % 12),
  };
}

// which chord is playing at a bar (counting from the section's first bar)
export function chordAt(prog, barInSection) {
  const total = prog.reduce((a, c) => a + c.bars, 0);
  let b = ((barInSection % total) + total) % total;
  for (const c of prog) {
    if (b < c.bars) return { chord: c, offset: b };
    b -= c.bars;
  }
  return { chord: prog[0], offset: 0 };
}

export { COMPS, BASSES, GROOVES };
