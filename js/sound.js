// The room's audio: the radio, the mixer sounds, and the little noises things make when you touch them.
// Browsers keep audio silent until the first tap, so nothing plays before that.
import { SOUNDS, SOUND_GAIN } from './presets.js';
import { createMusic } from './music.js';
import { createTapes } from './tapes.js';
import { clamp, rand } from './util.js';

const MASTER = 1.5;                                         // a touch hot, so screen recordings aren't quiet
const CUTOFF = { day: 16000, night: 4200 };                 // the radio sounds warmer and further away at night

export function createSound({ base, onSong, onTapeEnd }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = AC ? new AC({ latencyHint: 'balanced' }) : null;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}   // iPhone: play with the silent switch on
  if (!ac) return stub();

  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -8; limiter.knee.value = 6; limiter.ratio.value = 8; limiter.attack.value = 0.003; limiter.release.value = 0.2;
  limiter.connect(ac.destination);
  const master = ac.createGain(); master.gain.value = 0; master.connect(limiter);
  const musicFilter = ac.createBiquadFilter(); musicFilter.type = 'lowpass'; musicFilter.Q.value = 0.5; musicFilter.frequency.value = CUTOFF.day;
  const musicGain = ac.createGain(); musicGain.gain.value = 0.7;
  musicFilter.connect(musicGain); musicGain.connect(master);
  const amb = ac.createGain(); amb.connect(master);
  const sfx = ac.createGain(); sfx.connect(master);

  const music = createMusic(ac, musicFilter, { base, onSong });
  const tapes = createTapes(ac, musicGain, { onEnd: onTapeEnd });       // recordings skip the radio's night filter

  // ---------- loading ----------
  const buffers = new Map();
  function load(url) {
    if (!buffers.has(url)) {
      const p = fetch(base + url).catch(() => fetch(base + url))
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then((b) => ac.decodeAudioData(b))
        .catch(() => null);
      buffers.set(url, p);
    }
    return buffers.get(url);
  }
  // mp3 decoders can put a few ms of silence up front; loop from just after it, for exactly the loop length
  function loopPoints(buf, secs) {
    const d = buf.getChannelData(0), max = Math.min(d.length, Math.floor(buf.sampleRate * 0.2));
    let i = 0;
    while (i < max && Math.abs(d[i]) < 1e-4) i++;
    const a = i / buf.sampleRate;
    return [a, Math.min(buf.duration, a + (secs || buf.duration))];
  }

  // ---------- the mixer ----------
  // each channel: a gain, and a looping source once its file has loaded
  const ch = {};
  function channel(id) {
    if (ch[id]) return ch[id];
    const g = ac.createGain(); g.gain.value = 0; g.connect(amb);
    ch[id] = { g, srcs: {}, level: 0 };
    return ch[id];
  }
  function startLoop(c, key, url, secs, gainNode) {
    if (c.srcs[key]) return;
    c.srcs[key] = 'loading';
    load(url).then((buf) => {
      if (!buf || c.srcs[key] !== 'loading') { if (!buf) delete c.srcs[key]; return; }
      const s = ac.createBufferSource(), [a, b] = loopPoints(buf, secs);
      s.buffer = buf; s.loop = true; s.loopStart = a; s.loopEnd = b;
      s.connect(gainNode || c.g); s.start(0, a + Math.random() * (b - a) * 0.9);     // start somewhere random, so two visits never line up
      c.srcs[key] = s;
    });
  }
  function stopLoops(c) {
    for (const k of Object.keys(c.srcs)) { const s = c.srcs[k]; if (s && s !== 'loading') { try { s.stop(); } catch {} } delete c.srcs[k]; }
  }

  let theme = 'day';
  const levels = {};
  const rainHeavy = ac.createGain(); rainHeavy.gain.value = 0;
  const natureDay = ac.createGain(), natureNight = ac.createGain();
  natureDay.gain.value = 1; natureNight.gain.value = 0;
  let noiseBuf = null;

  function setLevel(id, v, secs = 0.4) {
    v = clamp(v);
    levels[id] = v;
    if (id === 'vinyl') { music.setVinyl(v); return; }
    if (id === 'thunder') return;                       // thunder is one-shots; main.js schedules them
    const meta = SOUNDS.find((s) => s.id === id);
    const c = channel(id);
    const t = ac.currentTime;
    if (id === 'rain') {
      // light rain fills the first half of the slider, a heavy downpour joins in the second half
      c.g.gain.setTargetAtTime(Math.min(1, v / 0.5) * SOUND_GAIN.rain, t, secs / 3);
      rainHeavy.gain.setTargetAtTime(clamp((v - 0.45) / 0.55) * 0.85, t, secs / 3);
      if (v > 0) startLoop(c, 'light', meta.file, meta.loop);
      if (v > 0.4) { if (!rainHeavy.connected) { rainHeavy.connect(c.g); rainHeavy.connected = true; } startLoop(c, 'heavy', meta.extra, meta.extraLoop, rainHeavy); }
    } else if (id === 'nature') {
      c.g.gain.setTargetAtTime(v * SOUND_GAIN.nature, t, secs / 3);
      if (!natureDay.connected) { natureDay.connect(c.g); natureNight.connect(c.g); natureDay.connected = true; }
      if (v > 0) {
        if (theme === 'day') startLoop(c, 'day', meta.file, meta.loop, natureDay);
        else startLoop(c, 'night', meta.nightFile, meta.nightLoop, natureNight);
      }
    } else if (id === 'noise') {
      c.g.gain.setTargetAtTime(v * SOUND_GAIN.noise, t, secs / 3);
      if (v > 0 && !c.srcs.noise) {
        if (!noiseBuf) noiseBuf = brownNoise(ac);
        const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.connect(c.g); s.start();
        c.srcs.noise = s;
      }
    } else if (meta && meta.file) {
      c.g.gain.setTargetAtTime(v * (SOUND_GAIN[id] || 0.8), t, secs / 3);
      if (v > 0) startLoop(c, 'main', meta.file, meta.loop);
    }
    // let go of sounds that stay off for a while, so a long session doesn't hold every file in memory
    clearTimeout(c.idle);
    if (v === 0) c.idle = setTimeout(() => { if (!levels[id]) stopLoops(c); }, 30000);
  }

  // ---------- day and night ----------
  function setTheme(to, { switching = false, at = 0 } = {}) {
    theme = to;
    const t = ac.currentTime + at;
    const f = musicFilter.frequency;
    f.cancelScheduledValues(t);
    if (switching && to === 'night') {
      // the lamp clicks on: the song ducks behind a wall for a moment, then settles warm
      f.setValueAtTime(Math.max(f.value, 1000), t);
      f.exponentialRampToValueAtTime(900, t + 0.5);
      f.exponentialRampToValueAtTime(CUTOFF.night, t + 2.2);
    } else {
      f.setValueAtTime(Math.max(f.value, 100), t);
      f.exponentialRampToValueAtTime(CUTOFF[to], t + (switching ? 1.8 : 0.6));
    }
    // birds hand over to crickets
    natureDay.gain.setTargetAtTime(to === 'day' ? 1 : 0, t + 0.3, 0.7);
    natureNight.gain.setTargetAtTime(to === 'night' ? 1 : 0, t + 0.3, 0.7);
    if (levels.nature > 0) setLevel('nature', levels.nature);
    tapes.setTheme(to, switching);
    music.setMood(to);
  }

  // ---------- one-shots ----------
  // a one-shot; with `dur`, a slice of a longer file (from a random point) that fades in and out
  function play(url, { level = 0.7, rate = 1, at = 0, pan = 0, dur = 0 } = {}) {
    if (!on) return;
    load(url).then((buf) => {
      if (!buf) return;
      const s = ac.createBufferSource(), g = ac.createGain(), t = ac.currentTime + at;
      s.buffer = buf; s.playbackRate.value = rate;
      let node = g;
      if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); node = p; }
      s.connect(g); node.connect(sfx);
      if (dur) {
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.25);
        g.gain.setTargetAtTime(0, t + dur - 0.6, 0.25);
        s.start(t, Math.random() * Math.max(0, buf.duration - dur - 0.1)); s.stop(t + dur + 0.5);
      } else { g.gain.value = level; s.start(t); }
    });
  }
  // thunder: a far one is quieter, duller and arrives later than its flash
  function thunder(distance) {
    if (!on || !levels.thunder) return;
    const n = 1 + Math.floor(Math.random() * 3);
    load(`audio/thunder-${n}.mp3`).then((buf) => {
      if (!buf) return;
      const s = ac.createBufferSource(), g = ac.createGain(), lp = ac.createBiquadFilter();
      s.buffer = buf; s.playbackRate.value = rand(0.86, 1.04);
      lp.type = 'lowpass'; lp.frequency.value = 9000 - distance * 7000;
      g.gain.value = levels.thunder * SOUND_GAIN.thunder * (1 - distance * 0.6) * 0.85;
      s.connect(lp); lp.connect(g); g.connect(sfx); s.start(ac.currentTime + 0.4 + distance * 2.6);
    });
  }
  function chime() {
    if (!on) return;
    const t = ac.currentTime;
    [[76, 0], [83, 0.18], [88, 0.36]].forEach(([m, d]) => {
      const f = 440 * Math.pow(2, (m - 69) / 12), o = ac.createOscillator(), mod = ac.createOscillator(), mg = ac.createGain(), g = ac.createGain();
      o.frequency.value = f; mod.frequency.value = f * 3.5; mg.gain.value = f * 1.2;
      mg.gain.setTargetAtTime(0, t + d, 0.25);
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.12, t + d + 0.005); g.gain.setTargetAtTime(0, t + d + 0.01, 0.6);
      mod.connect(mg); mg.connect(o.frequency); o.connect(g); g.connect(sfx);
      o.start(t + d); mod.start(t + d); o.stop(t + d + 4); mod.stop(t + d + 4);
    });
  }

  // ---------- on and off ----------
  let on = false;
  // a silent <audio> keeps the media keys and the lock-screen controls tied to this page
  const keepAlive = new Audio(base + 'audio/silence.mp3');
  keepAlive.loop = true; keepAlive.preload = 'auto';
  function setOn(v) {
    on = v;
    const t = ac.currentTime;
    if (v) {
      ac.resume();
      music.preload();
      master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(MASTER, t, 0.5);
      keepAlive.play().catch(() => {});
    } else {
      master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(0, t, 0.12);
      keepAlive.pause();
    }
  }

  return {
    ac, music, tapes, levels,
    get on() { return on; },
    setOn, setLevel, setTheme, play, thunder, chime,
    setMusicVolume(v, secs = 0.3) { levels.music = v; musicGain.gain.setTargetAtTime(v * v * 1.1, ac.currentTime, secs / 3); },
  };
}

// brown noise: steps of a random walk, kept from drifting off; 8 seconds is long enough not to notice the loop
function brownNoise(ac) {
  const len = ac.sampleRate * 8, fade = 4410, b = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const raw = new Float32Array(len + fade);
    let last = 0;
    for (let i = 0; i < raw.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; raw[i] = last * 3.2; }
    const d = b.getChannelData(c);
    d.set(raw.subarray(0, len));
    // the first samples fade from the run-on after the end into the start, so the wrap is seamless
    for (let i = 0; i < fade; i++) { const u = i / fade; d[i] = raw[i] * u + raw[len + i] * (1 - u); }
  }
  return b;
}

function stub() {
  const noop = () => {};
  return { ac: null, music: null, tapes: null, levels: {}, on: false, setOn: noop, setLevel: noop, setTheme: noop, play: noop, thunder: noop, chime: noop, setMusicVolume: noop };
}
