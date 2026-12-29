// The player: one set of controls over two sources, the tapes (recorded songs, in groups) and the radio
// (songs composed live, endless). Play, back, next, the bar, the lock screen and the list all talk to this.
import { TAPES, TAPE_GROUPS } from './tapelist.js';

export function createPlayer({ sound, onSong, onState }) {
  const tapes = sound.tapes, music = sound.music;
  let source = 'tape', group = null, shuffle = false, recent = [];
  const pool = () => TAPES.map((t, i) => [t, i]).filter(([t]) => !group || t.group === group).map(([, i]) => i);
  const state = () => onState && onState();

  function info() {
    if (source === 'tape' && tapes && tapes.index >= 0) {
      const t = TAPES[tapes.index], g = TAPE_GROUPS.find((x) => x.id === t.group);
      return { kind: 'tape', id: t.id, title: t.title, sub: g ? g.label : '', index: tapes.index };
    }
    const s = music && music.song;
    return s ? { kind: 'radio', title: s.title, sub: 'radio', radio: s } : null;
  }
  function tape(i, { at = 0, start = true } = {}) {
    if (!tapes) return;
    if (music && music.playing) music.pause();
    source = 'tape';
    tapes.load(i, at);
    recent = [i, ...recent.filter((x) => x !== i)].slice(0, 6);
    if (start) tapes.play().then(state);
    if (onSong) onSong(info());
    state();
  }
  function stepTape(dir) {
    const p = pool(), at = p.indexOf(tapes.index);
    if (shuffle && dir > 0 && p.length > 1) {
      const fresh = p.filter((i) => !recent.includes(i) && i !== tapes.index);
      const from = fresh.length ? fresh : p.filter((i) => i !== tapes.index);
      return tape(from[Math.floor(Math.random() * from.length)]);
    }
    tape(p[((at < 0 ? 0 : at + dir) + p.length) % p.length]);
  }

  return {
    get source() { return source; },
    get group() { return group; },
    get shuffle() { return shuffle; },
    set shuffle(v) { shuffle = !!v; state(); },
    get playing() { return source === 'tape' ? !!(tapes && tapes.playing) : !!(music && music.playing); },
    get now() { return info(); },
    // a tape, and the group it plays on through (null: every group)
    playTape(i, g = TAPES[i] ? TAPES[i].group : null) { group = g; tape(i); },
    cueTape(i, at = 0) { group = TAPES[i] ? TAPES[i].group : null; tape(i, { at, start: false }); },
    playGroup(g) { group = g; const p = pool(); tape(shuffle ? p[Math.floor(Math.random() * p.length)] : p[0]); },
    // the radio: a named composed song, a radio song heard before, or just carry on
    playRadio({ select, replay } = {}) {
      if (!music) return;
      if (tapes) tapes.pause();
      source = 'radio';
      if (select != null) music.select(select);
      else if (replay) music.replay(replay.title, replay.mood, replay.style);
      else if (!music.playing) music.play();
      state();
    },
    radioSong() { if (source === 'radio' && onSong) onSong(info()); },
    play() {
      if (source === 'tape') { if (tapes.index < 0) return this.playGroup(group); tapes.play().then(state); }
      else music.play();
      state();
    },
    pause() { if (source === 'tape') tapes.pause(); else music.pause(); setTimeout(state, 200); },
    toggle() { if (this.playing) this.pause(); else this.play(); },
    next() { if (source === 'tape') stepTape(1); else { music.next(); state(); } },
    prev() {
      if (source === 'tape') { if (tapes.time > 4) { tapes.seek(0); return; } stepTape(-1); }
      else { music.prev(); state(); }
    },
    ended() { stepTape(1); },
    seek(frac) { if (source === 'tape') tapes.seek(frac); },
    progress() {
      if (source === 'tape') return tapes && tapes.index >= 0 ? { t: tapes.time, d: tapes.duration, seekable: true } : null;
      const p = music && music.progress();
      return p && { ...p, seekable: false };
    },
    beat() { return source === 'tape' ? tapes && tapes.beat() : music && music.beat(); },
  };
}
