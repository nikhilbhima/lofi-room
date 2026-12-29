// The tapes: recorded lofi songs (Open Lo-Fi by Bilal Tahir, public domain), streamed through one <audio>
// element into the room's music chain, so the volume, the night filter, the vinyl and the sleep fade all apply.
// Each song's tempo and first beat were measured offline (tapelist.js), so the head still nods in time.
import { TAPES } from './tapelist.js';

// The 41 songs (about 89 MB) aren't in the repo, they stream from here. Running your own copy for other
// people? Host the MP3s yourself (they're all in Open Lo-Fi) and change this line.
export const SONG_BASE = 'https://lofi-songs.heytabi.workers.dev/';
const NIGHT_CUTOFF = 9000;      // the radio closes down to 4200 at night; real recordings only get a little warmer

export function createTapes(ac, dest, { onEnd } = {}) {
  const el = new Audio();
  el.crossOrigin = 'anonymous'; el.preload = 'auto';
  const src = ac.createMediaElementSource(el);
  const filter = ac.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = 0.5; filter.frequency.value = 20000;
  const gain = ac.createGain(); gain.gain.value = 0;
  src.connect(filter); filter.connect(gain); gain.connect(dest);
  let cur = -1, want = false;
  el.addEventListener('ended', () => { want = false; if (onEnd) onEnd(); });

  function fade(to, secs) { const t = ac.currentTime; gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(to, t + secs); }

  return {
    list: TAPES,
    get index() { return cur; },
    get playing() { return want && !el.paused; },
    get time() { return el.currentTime || 0; },
    get duration() { return el.duration || (cur >= 0 ? TAPES[cur].secs : 0); },
    load(i, at = 0) {
      cur = i; el.src = SONG_BASE + TAPES[i].file;
      if (at) el.addEventListener('loadedmetadata', () => { el.currentTime = Math.min(at, (el.duration || at + 1) - 1); }, { once: true });
    },
    play() { if (cur < 0) return Promise.resolve(); want = true; fade(1, 0.25); return el.play().catch(() => { want = false; }); },
    pause() { want = false; fade(0, 0.15); setTimeout(() => { if (!want) el.pause(); }, 170); },
    seek(frac) { if (el.duration) el.currentTime = Math.max(0, Math.min(el.duration - 0.5, frac * el.duration)); },
    // the lamp: a moment behind a wall, then a little warmer than by day
    setTheme(to, switching) {
      const t = ac.currentTime, f = filter.frequency;
      f.cancelScheduledValues(t); f.setValueAtTime(Math.max(f.value, 100), t);
      if (switching && to === 'night') { f.exponentialRampToValueAtTime(1200, t + 0.5); f.exponentialRampToValueAtTime(NIGHT_CUTOFF, t + 2.2); }
      else f.exponentialRampToValueAtTime(to === 'night' ? NIGHT_CUTOFF : 20000, t + (switching ? 1.8 : 0.6));
    },
    beat() {
      if (!this.playing || cur < 0) return null;
      const s = TAPES[cur], period = 60 / s.bpm, t = el.currentTime - s.first;
      if (t < 0) return null;
      return { pos: t / period, drums: s.drums !== false, bpm: s.bpm };
    },
  };
}
