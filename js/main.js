// The lofi room: wires the picture, the sound and the controls together.
import { $, $$, rand, clamp, store, params, reduceMotion, touch, pixelSvg, pixelRows } from './util.js';
import { ICONS } from './icons.js';
import { SOUNDS, WEATHERS, WEATHER_SOUND, MOODS, FIRST, ROLLS } from './presets.js';
import { createScene, BG } from './scene.js';
import { createSound } from './sound.js';
import { guessPlace } from './sky.js';
import { PLAYLIST } from './compose.js';
import { TAPES, TAPE_GROUPS } from './tapelist.js';
import { createPlayer } from './player.js';
import { createTimer } from './timer.js';
import { renderCard, shareImage, xIntent, downloadBlob, encodeRoom, decodeRoom, encodeSession, decodeSession, sessionPhase, focusTime } from './card.js';
import { createTour } from './tour.js';
import { patchEye } from './eye.js';

const BASE = '/lofi/';
const html = document.documentElement, body = document.body;
const stage = $('#stage'), artBox = $('#art');
const themeColor = document.querySelector('meta[name="theme-color"]');
if (params.has('clean')) body.classList.add('clean');

// ---------- icons ----------
const rowsSvg = (el, name) => el && pixelRows(el, ICONS[name]);
pixelSvg($('.toggle .sun'), (x, y) => { const dx = x - 5, dy = y - 5, r = Math.hypot(dx, dy); if (r < 2.6) return true; const ray = dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy); return ray && r > 3.6 && r < 5.8; });
pixelSvg($('.toggle .moon'), (x, y) => Math.hypot(x - 5, y - 5) < 5.2 && Math.hypot(x - 7.4, y - 3.4) > 4.1);
const speaker = (x, y) => (x <= 1 && y >= 4 && y <= 6) || (x >= 2 && x <= 4 && Math.abs(y - 5) <= x - 1);
pixelSvg($('#sound .on'), (x, y) => { if (speaker(x, y)) return true; const r = Math.hypot(x - 4, y - 5); return x >= 6 && ((r > 2.5 && r < 3.5) || (r > 4.6 && r < 5.6)); });
pixelSvg($('#sound .off'), (x, y) => speaker(x, y) || (x >= 6 && x <= 10 && y >= 3 && y <= 7 && (x - 6 === y - 3 || x - 6 === 7 - y)));
rowsSvg($('#play .play'), 'play'); rowsSvg($('#play .pause'), 'pause'); rowsSvg($('#next svg'), 'next'); rowsSvg($('#prev svg'), 'prev'); rowsSvg($('#listBtn svg'), 'list');
rowsSvg($('#mixBtn svg'), 'mixer'); rowsSvg($('#deskBtn svg'), 'enter'); rowsSvg($('#infoBtn svg'), 'info');
rowsSvg($('#timerBtn svg'), 'timer'); rowsSvg($('#diceBtn svg'), 'dice');
// the cassette: a body, a label, and two reels that turn by swapping spokes
(() => {
  const BODY = ['.XXXXXXXXXXXXXXXXXXXXXX.', 'X......................X', 'X.XXXXXXXXXXXXXXXXXXXX.X', 'X.X..................X.X', 'X.X...XXX......XXX...X.X',
    'X.X..X...X....X...X..X.X', 'X.X..X...X....X...X..X.X', 'X.X..X...X....X...X..X.X', 'X.X...XXX......XXX...X.X', 'X.X..................X.X',
    'X.XXXXXXXXXXXXXXXXXXXX.X', 'X......................X', 'X.....XXXXXXXXXXXX.....X', 'X....X............X....X', '.XXXXXXXXXXXXXXXXXXXXXX.'];
  const d = (cells) => cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('');
  const body = []; BODY.forEach((r, y) => [...r].forEach((c, x) => { if (c === 'X') body.push([x, y]); }));
  const reel = (spokes) => [6, 15].flatMap((x0) => spokes.map(([x, y]) => [x0 + x, 5 + y]));
  const plus = reel([[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]]), cross = reel([[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]]);
  $('#tape').innerHTML = `<path class="label" d="M3 3h18v1H3zM3 9h18v1H3z"/><path fill="currentColor" d="${d(body)}"/>`
    + `<path class="a" fill="currentColor" d="${d(plus)}"/><path class="b" fill="currentColor" d="${d(cross)}"/>`;
})();

// ---------- where and when ----------
let place = guessPlace();
// night first; once someone switches (the lamp, a mood, a roll) it opens that way next time
let theme = params.get('theme') === 'night' ? 'night' : params.get('theme') === 'day' ? 'day' : store.get('theme', 'night') === 'day' ? 'day' : 'night';

// ---------- the mix: what you had last time, or the room's first look ----------
const saved = store.get('mix', null);
const world = {
  theme,
  weather: saved && saved.pinned && WEATHERS.includes(saved.weather) ? saved.weather : FIRST[theme].weather,
  levels: { ...FIRST[theme].levels, ...(saved ? saved.levels : {}) },
  mood: saved ? saved.mood : null,
  pinned: saved ? !!saved.pinned : false,     // until you pick a weather, night brings rain and morning clears it
};
let live = store.get('live', false);
const save = () => store.set('mix', { weather: world.weather, levels: world.levels, mood: world.mood, pinned: world.pinned });

// ---------- sound ----------
const sound = createSound({ base: BASE, onSong: (s) => { if (s.radio) heardSong(s); if (player) player.radioSong(); }, onTapeEnd: () => player && player.ended() });
const music = sound.music;
const player = sound.ac ? createPlayer({ sound, onSong: (n) => showNow(n), onState: () => setPlayState() }) : null;
let soundAllowed = !params.has('muted') && store.get('sound', true);

function setSound(on, { startMusic = true } = {}) {
  sound.setOn(on);
  $('#sound').setAttribute('aria-pressed', String(on));
  $('#sound').setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on');
  if (on) {
    for (const s of SOUNDS) sound.setLevel(s.id, world.levels[s.id] || 0, 0.8);
    sound.setMusicVolume(world.levels.music);
    sound.setTheme(world.theme);
    if (startMusic && player && !player.playing) startMusicNow();
    wakeLock(true);
  } else if (!desk) wakeLock(false);
  setPlayState();
}
// pick up where you were (the tape and the second, or the radio), else a group that suits the hour
function startMusicNow() {
  if (!player) return;
  if (player.now) { player.play(); return; }
  const last = store.get('now', null);
  const ti = last && last.kind === 'tape' ? TAPES.findIndex((t) => t.id === last.id) : -1;
  if (ti >= 0) { player.cueTape(ti, last.t || 0); player.play(); }
  else if (last && last.kind === 'radio') player.playRadio();
  else player.playGroup(world.theme === 'night' ? 'late' : 'focus');
}
// the first tap anywhere wakes the sound (browsers don't allow it before)
let woke = false;
function wake(e) {
  if (woke) return;
  woke = true;
  if (e && e.target && e.target.closest && e.target.closest('#sound, #play')) return;   // those buttons decide for themselves
  if (soundAllowed) setSound(true);
}
addEventListener('pointerdown', wake, { capture: true });
addEventListener('keydown', wake, { capture: true });

$('#sound').addEventListener('click', () => {
  const on = !sound.on;
  soundAllowed = on; store.set('sound', on);
  setSound(on);
});
function setPlayState() {
  const playing = !!(player && player.playing && sound.on);
  $('#play').setAttribute('aria-pressed', String(playing));
  $('#play').setAttribute('aria-label', playing ? 'Pause music' : 'Play music');
  $('#deck').classList.toggle('on', playing);
  body.classList.toggle('playing', playing);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
}
function ensureSound() { if (!sound.on) { soundAllowed = true; store.set('sound', true); setSound(true, { startMusic: false }); } }
$('#play').addEventListener('click', () => {
  if (!player) return;
  if (!sound.on) { soundAllowed = true; store.set('sound', true); setSound(true); return; }
  if (player.playing) player.pause(); else startMusicNow();
  setPlayState();
});
$('#next').addEventListener('click', nextSong);
$('#prev').addEventListener('click', prevSong);
function nextSong() { if (!player) return; ensureSound(); player.next(); setPlayState(); done('laptop'); }
function prevSong() { if (!player) return; ensureSound(); player.prev(); setPlayState(); }

// the song title types itself out, the way the old "light mode" label did
const titleEl = $('#songTitle'), caret = $('#caret');
let typing = [];
function typeTitle(text) {
  typing.forEach(clearTimeout); typing = [];
  const from = titleEl.textContent, steps = [];
  titleEl.parentElement.classList.remove('marquee');
  if (reduceMotion) { titleEl.textContent = text; return; }
  for (let i = from.length - 1; i >= 0; i--) steps.push([from.slice(0, i), 28]);
  for (let i = 1; i <= text.length; i++) steps.push([text.slice(0, i), 55]);
  caret.classList.remove('blink'); caret.classList.add('on');
  let at = 60;
  for (const [t, gap] of steps) { at += gap; typing.push(setTimeout(() => { titleEl.textContent = t; }, at)); }
  typing.push(setTimeout(() => { caret.classList.remove('on'); void caret.offsetWidth; caret.classList.add('blink'); fitTitle(); }, at + 200));
}
// once typed, a title wider than the bar scrolls (a pixel a step, like an lcd)
function fitTitle() {
  const box = titleEl.parentElement;
  box.classList.remove('marquee');
  const over = titleEl.scrollWidth - box.clientWidth + 8;
  if (over > 4 && !reduceMotion) { box.style.setProperty('--shift', -over + 'px'); box.style.setProperty('--steps', String(Math.round(over / 2))); box.style.setProperty('--dur', Math.max(4, over / 12) + 's'); box.classList.add('marquee'); }
}
// what's playing: the title, its group, the list's marker, the lock screen
function showNow(n) {
  if (!n) return;
  typeTitle(n.title);
  $('#songGroup').textContent = n.kind === 'radio' ? 'radio · composed live' : n.sub;
  if (n.kind === 'tape') store.set('now', { kind: 'tape', id: n.id, t: 0 });
  else store.set('now', { kind: 'radio' });
  markCurrent();
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: n.title, artist: n.kind === 'radio' ? 'lofi room radio' : 'open lo-fi', album: 'nikhilbhima.com/lofi',
        artwork: [{ src: BASE + 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
    } catch {}
  }
}
function markCurrent() {
  const n = player && player.now;
  $$('.songs button').forEach((b) => b.setAttribute('aria-current', String(!!n && (n.kind === 'tape'
    ? b.dataset.tape === n.id
    : !b.dataset.tape && b.dataset.title === n.title && b.dataset.mood === (n.radio && n.radio.mood)))));
}
// the bar: where the song is, dragged to move on a tape; the radio's only shows how far it's got
const fmtT = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
let lastSave = 0;
function refreshSeek() {
  const p = player && player.progress(), seek = $('#seek');
  if (!p || !p.d) { $('#seekFill').style.width = '0'; $('#songTime').textContent = ''; return; }
  const u = clamp(p.t / p.d);
  $('#seekFill').style.width = u * 100 + '%';
  seek.classList.toggle('fixed', !p.seekable);
  seek.setAttribute('aria-valuenow', String(Math.round(u * 100)));
  $('#songTime').textContent = `${fmtT(p.t)} / ${fmtT(p.d)}`;
  // remember the second, so a reload carries on from here
  if (p.seekable && player.playing && Date.now() - lastSave > 5000) { lastSave = Date.now(); const n = player.now; if (n) store.set('now', { kind: 'tape', id: n.id, t: Math.floor(p.t) }); }
}
setInterval(refreshSeek, 250);
(() => {
  const seek = $('#seek');
  const at = (e) => { const r = seek.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width); };
  let drag = false;
  seek.addEventListener('pointerdown', (e) => { if (!player || player.source !== 'tape') return; drag = true; seek.setPointerCapture(e.pointerId); player.seek(at(e)); refreshSeek(); });
  seek.addEventListener('pointermove', (e) => { if (drag) { player.seek(at(e)); refreshSeek(); } });
  seek.addEventListener('pointerup', () => { drag = false; });
  seek.addEventListener('keydown', (e) => {
    if (!player || player.source !== 'tape') return;
    const p = player.progress(); if (!p || !p.d) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); player.seek(clamp((p.t + (e.key === 'ArrowRight' ? 10 : -10)) / p.d)); refreshSeek(); }
  });
})();
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  try {
    ms.setActionHandler('play', () => { if (!sound.on) setSound(true); else startMusicNow(); setPlayState(); });
    ms.setActionHandler('pause', () => { if (player) player.pause(); setPlayState(); });
    ms.setActionHandler('nexttrack', nextSong);
    ms.setActionHandler('previoustrack', prevSong);
  } catch {}
}

// ---------- levels ----------
function setLevel(id, v, { persist = true, secs } = {}) {
  v = clamp(Math.round(v * 100) / 100);
  world.levels[id] = v;
  if (id === 'music') sound.setMusicVolume(v); else sound.setLevel(id, v, secs);
  const tile = $(`.tile[data-id="${id}"]`);
  if (tile) { tile.classList.toggle('on', v > 0); const r = $('input', tile); r.value = v; r.style.setProperty('--v', v * 100 + '%'); $('button', tile).setAttribute('aria-pressed', String(v > 0)); }
  if (id === 'music') { const r = $('#musicLvl'); r.value = v; r.style.setProperty('--v', v * 100 + '%'); }
  if (persist) save();
}

// ---------- weather ----------
const WX_LABEL = { clear: 'clear', rain: 'rain', storm: 'storm', snow: 'snow', fog: 'fog' };
function wxIcon(w, t = world.theme) { return w === 'clear' ? (t === 'night' ? 'moon' : 'sun') : w; }
function setWeather(w, { sounds = true, instant = false, user = true } = {}) {
  world.weather = w;
  if (scene) scene.setWeather(w, instant);
  if (sounds) for (const [id, v] of Object.entries(WEATHER_SOUND[w])) setLevel(id, v, { persist: false, secs: 2.4 });
  if (user) { world.mood = null; world.pinned = true; markMood(); }
  if (w === 'storm' && scene) setTimeout(() => strike(0.15), 900);
  refreshWeatherUI();
  save();
}
function cycleWeather() {
  if (live) setLive(false);
  setWeather(WEATHERS[(WEATHERS.indexOf(world.weather) + 1) % WEATHERS.length]);
  done('window');
}
function refreshWeatherUI() {
  rowsSvg($('#weatherBtn svg'), wxIcon(world.weather));
  $$('.wx').forEach((b) => { b.setAttribute('aria-pressed', String(!live && b.dataset.w === world.weather)); rowsSvg($('svg', b), wxIcon(b.dataset.w)); });
  $('#liveBtn').setAttribute('aria-pressed', String(live));
  refreshMeta();
}

// lightning, then its thunder; closer ones are brighter and louder
let nextStrike = 0;
function strike(distance = Math.pow(Math.random(), 0.7)) {
  if (!scene) return;
  scene.lightning(1 - distance * 0.55, distance);
  sound.thunder(distance);
}
setInterval(() => {
  const t = world.levels.thunder || 0;
  if (t <= 0 || document.hidden) return;
  const now = performance.now();
  if (!nextStrike) nextStrike = now + rand(4000, 12000);
  if (now > nextStrike) { strike(); nextStrike = now + rand(9000, 38000) / (0.35 + t); }
}, 1000);

// ---------- live weather (on nikhilbhima.com: rough location from the network, weather from Open-Meteo) ----------
let liveData = null;
const WMO = (c) => (c === 45 || c === 48) ? 'fog' : (c >= 51 && c <= 67) || (c >= 80 && c <= 82) ? 'rain' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : c >= 95 ? 'storm' : 'clear';
async function initLive() {
  try {
    const geo = await fetch('/api/lofi-weather', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
    if (!geo || typeof geo.lat !== 'number') return;
    place = { lat: geo.lat, lon: geo.lon, tz: place.tz };
    liveData = { city: geo.city || '' };
    $('#liveBtn').hidden = false;
    await refreshLive();
    if (live) setLive(true);
    setInterval(refreshLive, 15 * 60e3);
  } catch {}
}
async function refreshLive() {
  if (!liveData) return;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat.toFixed(2)}&longitude=${place.lon.toFixed(2)}&current=weather_code,temperature_2m,is_day&timezone=auto&forecast_days=1`;
    const d = await fetch(u).then((r) => r.json());
    liveData.code = d.current.weather_code; liveData.temp = Math.round(d.current.temperature_2m); liveData.weather = WMO(liveData.code);
    $('#liveText').textContent = `${liveData.city ? liveData.city + ' · ' : ''}${WX_LABEL[liveData.weather]} ${liveData.temp}°`;
    $('#weatherCredit').hidden = false;
    if (live && liveData.weather !== world.weather) setWeather(liveData.weather, { user: false });
    refreshMeta();
  } catch {}
}
function setLive(on) {
  live = on && !!liveData; store.set('live', live);
  if (live && liveData && liveData.weather) setWeather(liveData.weather, { user: false });
  refreshWeatherUI();
}

// ---------- moods ----------
function markMood() { $$('#moods .chip').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === world.mood))); }
function applyMood(m) {
  world.mood = m.id; world.pinned = true;
  if (!m.keep) {
    if (m.theme !== world.theme) switchTheme(m.theme, { keepWeather: true });
    if (live) setLive(false);
    setWeather(m.weather, { sounds: false, user: false });
  }
  for (const s of SOUNDS) setLevel(s.id, m.levels[s.id] || 0, { persist: false, secs: 2 });
  setLevel('music', m.keep ? (world.levels.music || 0.7) : m.levels.music, { persist: false });
  if (music && music.setSoft) music.setSoft(!!m.soft);
  ensureSound();
  playFor(m.group);
  markMood(); save();
}
// a mood or a roll picks its songs: keep the tape if it's already in that group, else start the group
function playFor(group) {
  if (!player) return;
  const n = player.now;
  if (group === 'radio') { if (player.source !== 'radio' || !player.playing) player.playRadio(); }
  else if (group && !(n && n.kind === 'tape' && TAPES[n.index].group === group && player.playing)) player.playGroup(group);
  else if (!player.playing) startMusicNow();
  setPlayState(); renderSongs();
}

// ---------- day and night ----------
const glow = $('#glow'), dim = $('#dim'), toggleBtn = $('#toggle'), lampBtn = $('#lamp');
function setControls(to) {
  const night = to === 'night';
  toggleBtn.setAttribute('aria-pressed', String(night));
  toggleBtn.setAttribute('aria-label', night ? 'Switch to light mode' : 'Switch to dark mode');
  lampBtn.setAttribute('aria-label', night ? 'Turn the lamp off' : 'Turn the lamp on');
}
function finish(to) {
  world.theme = to;
  html.dataset.theme = to; stage.dataset.state = to; themeColor.content = BG[to];
  $$('.flip').forEach((el) => { el.dataset.t = to; });
  glow.style.transition = ''; dim.style.transition = ''; glow.style.opacity = ''; dim.style.opacity = '';
  refreshWeatherUI();
}
function switchTheme(to, { keepWeather = false } = {}) {
  if (!scene || scene.busy || to === world.theme) return;
  const from = world.theme;
  store.set('theme', to);     // every switch is someone's choice: the room opens this way next visit
  // the classic pairing, until someone picks a weather: lamp on, it rains; morning, it clears and the birds come back
  const pair = !keepWeather && !world.pinned && !live ? FIRST[to].weather : null;
  const weather = pair && pair !== world.weather ? pair : null;
  setControls(to);
  const waveAt = reduceMotion ? 0 : (to === 'night' ? 0.34 : 0.42);
  if (sound.on) {
    sound.play('audio/click.mp3', { level: 0.6 });
    sound.play('audio/switch-blips.mp3', { level: 0.55, at: waveAt, rate: to === 'night' ? 0.92 : 1.08 });
    sound.setTheme(to, { switching: true, at: waveAt });
  }
  if (weather) {
    world.weather = weather;
    setTimeout(() => { for (const [id, v] of Object.entries(WEATHER_SOUND[weather])) setLevel(id, v, { persist: false, secs: 2.6 }); save(); }, waveAt * 1000 + 300);
  }
  // the page around the picture turns at once; only the picture gets the wave
  const turnPage = () => { $$('.flip').forEach((el) => { el.dataset.t = to; }); html.dataset.theme = to; themeColor.content = BG[to]; };
  const go = (dur) => { turnPage(); scene.wave(from, to, { dur, weather, done: () => finish(to) }); };
  if (reduceMotion) { turnPage(); scene.wave(from, to, { dur: 450, fadeOnly: true, weather, done: () => finish(to) }); return; }
  if (to === 'night') {
    // the bulb catches, flickers, then the night spreads from it
    glow.style.transition = 'none'; glow.classList.remove('flicker'); void glow.offsetWidth; glow.classList.add('flicker');
    setTimeout(() => {
      glow.classList.remove('flicker'); glow.style.opacity = '1'; void glow.offsetWidth;
      glow.style.transition = 'opacity 1.4s ease .2s'; glow.style.opacity = '0';
      go(1700);
    }, 340);
  } else {
    // lamp off, a beat of dark, then morning comes in through the window
    dim.style.opacity = '1';
    setTimeout(() => { dim.style.transition = 'opacity .9s ease'; dim.style.opacity = '0'; go(1800); }, 420);
  }
}
function lamp() {
  if (scene.busy) return;
  const to = world.theme === 'day' ? 'night' : 'day';
  world.mood = null; markMood();
  switchTheme(to);
  done('lamp');
}
toggleBtn.addEventListener('click', lamp);

// ---------- the clock ----------
const hour12 = (() => { try { return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle !== 'h23'; } catch { return true; } })();
const clockText = $('#clockText'), ampm = $('#ampm');
const timer = createTimer({ onPhase: (was, next) => phaseChanged(was, next), onDone: (sum) => sessionDone(sum) });
let sleepAt = 0;      // the sleep fade's end, separate from focus sessions
function refreshClock() {
  const d = new Date(), st = timer.state;
  timer.tick();
  if (st) {
    const left = Math.ceil(st.left / 1000), m = Math.floor(left / 60), sec = left % 60;
    setClock(m, String(sec).padStart(2, '0'));
    ampm.textContent = st.paused ? 'paused' : st.kind;
    $('#tbar').hidden = false; $('#tbar').classList.toggle('break', st.kind === 'break');
    $('#tbarFill').style.width = clamp(1 - st.left / st.total) * 100 + '%';
    if (openName === 'timer') renderRun();
  } else if (sleepAt) {
    const left = Math.max(0, Math.ceil((sleepAt - Date.now()) / 1000));
    setClock(Math.floor(left / 60), String(left % 60).padStart(2, '0'));
    ampm.textContent = 'sleep'; $('#tbar').hidden = true;
    if (!left) sleepDone();
  } else {
    let h = d.getHours(); const mm = String(d.getMinutes()).padStart(2, '0');
    if (hour12) { ampm.textContent = h < 12 ? 'am' : 'pm'; h = h % 12 || 12; } else ampm.textContent = '';
    setClock(hour12 ? h : String(h).padStart(2, '0'), mm);
    $('#tbar').hidden = true;
  }
}
// written only when it changes, so the clock doesn't relayout every tick for nothing
function setClock(a, b) { const t = `${a}:${b}`; if (clockText.dataset.t !== t) { clockText.dataset.t = t; clockText.innerHTML = `${a}<i class="colon">:</i>${b}`; } }
const hhmm = (t) => { const e = new Date(t); return `${e.getHours() % (hour12 ? 12 : 24) || (hour12 ? 12 : 0)}:${String(e.getMinutes()).padStart(2, '0')}`; };
// under the clock: a running timer or a sleep fade, nothing otherwise (the room shows the day and the weather)
function refreshMeta() {
  const st = timer.state;
  let line = '';
  if (st) line = `${st.kind === 'focus' ? `round ${st.round} of ${st.rounds}` : 'break'}${st.paused ? '' : ` · until ${hhmm(st.endsAt)}`}`;
  else if (sleepAt) line = `sleep at ${hhmm(sleepAt)}`;
  $('#meta').textContent = line;
}
setInterval(() => { refreshClock(); if (new Date().getSeconds() === 0 || timer.running) refreshMeta(); }, 1000);

function phaseChanged(was, next) {
  refreshClock(); refreshMeta(); renderTimerPanel();
  if (!was) return;
  if (next.kind === 'break') {
    sound.chime(); setTimeout(() => sound.play('audio/meow-2.mp3', { level: 0.5, pan: 0.2 }), 1400);
    toast(`round ${was.round} done. a ${Math.round(next.ms / 60e3)} min break, the cat insists`);
  } else { sound.chime(); toast(`round ${next.round}: back to it`); }
}
// a whole session done: the chime, then the card to keep or share
function sessionDone(sum) {
  refreshClock(); refreshMeta(); renderTimerPanel();
  sound.chime(); setTimeout(() => sound.play('audio/meow-1.mp3', { level: 0.5, pan: 0.2 }), 1400);
  lastSession = { ...sum, at: Date.now() };
  store.set('lastSession', lastSession);
  openShare('focus', { done: true });
}
function startSleep(mins) { sleepAt = Date.now() + mins * 60e3; closePanels(); refreshClock(); refreshMeta(); renderTimerPanel(); toast(`sound fades out in ${mins} minutes`); }
function sleepDone() {
  sleepAt = 0; refreshClock(); refreshMeta(); renderTimerPanel();
  // everything fades out over a minute, then the sound goes off
  const t0 = Date.now(), from = { ...world.levels };
  const fadeTick = setInterval(() => {
    const u = Math.min(1, (Date.now() - t0) / 60e3);
    sound.setMusicVolume(from.music * (1 - u), 1);
    if (u >= 1) { clearInterval(fadeTick); setSound(false); sound.setMusicVolume(from.music); }
  }, 500);
}

// ---------- panels ----------
const panels = { weather: '#panel-weather', mix: '#panel-mix', songs: '#panel-songs', timer: '#panel-timer', info: '#panel-info', share: '#panel-share', join: '#panel-join' };
const anchors = { weather: '#weatherBtn', mix: '#mixBtn', songs: '#deck, #song, #listBtn', timer: '#timerBtn, #clock', info: '#infoBtn', share: '#shareBtn', join: '#clock' };
let openName = null;
function openPanel(name, from) {
  if (openName === name) { closePanels(); return; }
  closePanels();
  if (name === 'songs') renderSongs();
  if (name === 'timer') renderTimerPanel();
  const p = $(panels[name]), a = from || $(anchors[name]);     // under the button that opened it
  p.classList.add('open'); openName = name;
  $$(anchors[name]).forEach((x) => x.setAttribute('aria-expanded', 'true'));
  const r = a.getBoundingClientRect(), pw = p.offsetWidth, ph = p.offsetHeight;
  if (name === 'join') { p.style.left = Math.max(12, r.left) + 'px'; p.style.top = $('.time').getBoundingClientRect().bottom + 10 + 'px'; }   // under the date line, not over it
  else {
    const left = name === 'songs' || a.id === 'clock' ? r.left : r.right - pw;
    p.style.left = clamp(left, 12, innerWidth - pw - 12) + 'px';
    const below = a.id === 'clock' ? $('.time').getBoundingClientRect().bottom : r.bottom;      // the clock's panel clears the date line
    p.style.top = (r.top < innerHeight / 2 ? Math.min(below + 10, innerHeight - ph - 12) : Math.max(12, r.top - ph - 10)) + 'px';
  }
  const first = p.querySelector('button, input');
  if (first && !touch) first.focus({ preventScroll: true });
}
function closePanels() {
  for (const [n, sel] of Object.entries(panels)) { $(sel).classList.remove('open'); for (const a of $$(anchors[n])) if (a.hasAttribute('aria-expanded')) a.setAttribute('aria-expanded', 'false'); }
  openName = null;
  // the cursor leaves with the panel, or the next key lands in a hidden task box instead of being a shortcut
  const f = document.activeElement; if (f && f.closest('.panel')) f.blur();
}
$('#weatherBtn').addEventListener('click', () => openPanel('weather'));
$('#mixBtn').addEventListener('click', () => openPanel('mix'));
$('#song').addEventListener('click', () => openPanel('songs'));
$('#listBtn').addEventListener('click', () => openPanel('songs'));
$('#deck').addEventListener('click', () => openPanel('songs'));
$('#clock').addEventListener('click', () => openPanel('timer'));
$('#timerBtn').addEventListener('click', (e) => openPanel('timer', e.currentTarget));
$('#shareBtn').addEventListener('click', () => (openName === 'share' ? closePanels() : openShare('room')));
$('#diceBtn').addEventListener('click', () => roll());
$('#infoBtn').addEventListener('click', () => openPanel('info'));
addEventListener('pointerdown', (e) => {
  if (!openName) return;
  if (e.target.closest('.panel') || e.target.closest(anchors[openName])) return;
  closePanels();
});

// weather panel
for (const w of WEATHERS) {
  const b = document.createElement('button');
  b.className = 'wx stepped'; b.dataset.w = w; b.setAttribute('aria-pressed', 'false');
  b.innerHTML = `<svg aria-hidden="true"></svg><span>${WX_LABEL[w]}</span>`;
  b.addEventListener('click', () => { if (live) setLive(false); setWeather(w); });
  $('#weathers').appendChild(b);
}
$('#liveBtn').addEventListener('click', () => setLive(!live));

// moods and the mixer
for (const m of MOODS) {
  const b = document.createElement('button');
  b.className = 'chip stepped'; b.dataset.id = m.id; b.textContent = m.label; b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => applyMood(m));
  $('#moods').appendChild(b);
}
const lastOn = {};
for (const s of SOUNDS) {
  const t = document.createElement('div');
  t.className = 'tile stepped'; t.dataset.id = s.id;
  t.innerHTML = `<button aria-pressed="false"><svg aria-hidden="true"></svg><span></span></button><input class="lvl" type="range" min="0" max="1" step="0.05" aria-label="${s.label} volume">`;
  const btn = $('button', t), range = $('input', t);
  btn.addEventListener('click', () => {
    const v = world.levels[s.id] > 0 ? 0 : (lastOn[s.id] || 0.5);
    if (world.levels[s.id] > 0) lastOn[s.id] = world.levels[s.id];
    if (!sound.on) { soundAllowed = true; setSound(true); }
    setLevel(s.id, v); world.mood = null; markMood();
  });
  range.addEventListener('input', () => { setLevel(s.id, +range.value); world.mood = null; markMood(); });
  $('#sounds').appendChild(t);
}
function refreshTiles() {
  for (const s of SOUNDS) {
    const t = $(`.tile[data-id="${s.id}"]`), night = world.theme === 'night' && s.night;
    const icon = s.id === 'nature' ? (night ? 'crickets' : 'birds') : s.id;
    rowsSvg($('svg', t), icon);
    $('span', t).textContent = night ? s.night : s.label;
  }
}
$('#musicLvl').addEventListener('input', (e) => { setLevel('music', +e.target.value); world.mood = null; markMood(); });

// songs: a tab per group of tapes, plus the radio's composed songs; the group you open is the one that plays on
let tab = null;
const row = (label, small, onClick, data = {}) => {
  const b = document.createElement('button'), eq = document.createElement('i'), t = document.createElement('span'), x = document.createElement('span'), m = document.createElement('small');
  b.className = 'stepped'; eq.className = 'eq'; t.className = 't'; x.textContent = label; m.textContent = small;
  Object.assign(b.dataset, data); b.setAttribute('aria-current', 'false');
  t.append(eq, x); b.append(t, m);
  b.addEventListener('click', () => { ensureSound(); onClick(); setPlayState(); });
  return b;
};
function renderSongs() {
  const n = player && player.now;
  if (!tab) tab = n ? (n.kind === 'radio' ? 'radio' : TAPES[n.index].group) : (world.theme === 'night' ? 'late' : 'focus');
  $('#songTabs').replaceChildren(...[...TAPE_GROUPS, { id: 'radio', label: 'radio' }].map((g) => {
    const b = document.createElement('button');
    b.className = 'chip stepped'; b.textContent = g.label; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(g.id === tab));
    b.addEventListener('click', () => { tab = g.id; renderSongs(); });
    return b;
  }));
  const radio = tab === 'radio';
  $('#radioBox').hidden = !radio; $('#songList').hidden = radio;
  if (!radio) $('#songList').replaceChildren(...TAPES.map((t, i) => [t, i]).filter(([t]) => t.group === tab)
    .map(([t, i]) => row(t.title, fmtT(t.secs), () => player.playTape(i), { tape: t.id })));
  $('#shuffleBtn').setAttribute('aria-pressed', String(!!(player && player.shuffle)));
  markCurrent();
}
$('#shuffleBtn').addEventListener('click', () => { if (player) { player.shuffle = !player.shuffle; store.set('shuffle', player.shuffle); renderSongs(); } });
if (player) player.shuffle = store.get('shuffle', false);
// the radio's named songs, numbered within day and within night, the order they play in
function numIn(i) { return String(PLAYLIST.slice(0, i + 1).filter((x) => x.mood === PLAYLIST[i].mood).length).padStart(2, '0'); }
PLAYLIST.forEach((s, i) => {
  (s.mood === 'day' ? $('#songsDay') : $('#songsNight')).appendChild(row(s.title, numIn(i), () => { music.setMood(s.mood); player.playRadio({ select: i }); }, { title: s.title, mood: s.mood }));
});
// the radio's own songs, kept on this device so one you liked can be played again (newest first)
let heard = store.get('heard', []);
if (!Array.isArray(heard)) heard = [];
function heardSong(s) {
  heard = [{ title: s.title, mood: s.mood, style: s.style || null }, ...heard.filter((h) => !(h.title === s.title && h.mood === s.mood))].slice(0, 8);
  store.set('heard', heard);
  renderHeard();
}
function renderHeard() {
  $('#heardBox').hidden = !heard.length;
  $('#songsHeard').replaceChildren(...heard.map((h) => row(h.title, h.mood === 'day' ? 'by day' : 'by night', () => {
    music.setMood(h.mood); player.playRadio({ replay: { title: h.title, mood: h.mood, style: h.style || undefined } });
  }, { title: h.title, mood: h.mood })));
  markCurrent();
}
renderHeard();

// the timer panel: set up a session, or run one
let plan = { focus: store.get('focusLen', 25), rounds: store.get('focusRounds', 4) };
const brkFor = (f) => (f >= 90 ? 15 : f >= 50 ? 10 : 5);
const chip = (label, fn, pressed) => { const b = document.createElement('button'); b.className = 'chip stepped'; b.textContent = label; b.setAttribute('aria-pressed', String(!!pressed)); b.addEventListener('click', fn); return b; };
$('#taskIn').value = store.get('task', '');
$('#taskIn').addEventListener('input', (e) => store.set('task', e.target.value));
$('#taskIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#startBtn').click(); });
function renderTimerPanel() {
  const st = timer.state;
  $('#timerSetup').hidden = !!st; $('#timerRun').hidden = !st;
  $('#lenChips').replaceChildren(...[25, 50, 90].map((m) => chip(`${m} min`, () => { plan.focus = m; store.set('focusLen', m); renderTimerPanel(); }, plan.focus === m)));
  $('#roundChips').replaceChildren(...[1, 2, 4].map((n) => chip(n === 1 ? 'just one' : `${n}`, () => { plan.rounds = n; store.set('focusRounds', n); renderTimerPanel(); }, plan.rounds === n)));
  const total = plan.focus * plan.rounds + brkFor(plan.focus) * (plan.rounds - 1);
  $('#planNote').textContent = plan.rounds > 1 ? `${plan.rounds} rounds of ${plan.focus} min with a ${brkFor(plan.focus)} min break between. about ${focusTime(total)}.` : `one ${plan.focus} min round.`;
  if (st) renderRun();
  $('#sleepChips').replaceChildren(...(sleepAt ? [chip('stop the sleep timer', () => { sleepAt = 0; refreshClock(); refreshMeta(); renderTimerPanel(); }, true)] : [15, 30, 60].map((m) => chip(`${m} min`, () => startSleep(m)))));
  const today = timer.today(), streak = timer.streak();
  $('#todayLine').hidden = !today;
  $('#todayLine').textContent = `today: ${focusTime(today)} focused${streak > 1 ? ` · ${streak} days in a row` : ''}`;
}
function renderRun() {
  const st = timer.state; if (!st) return;
  $('#phaseName').textContent = st.kind === 'focus' ? `focus · round ${st.round} of ${st.rounds}` : 'break';
  const left = Math.ceil(st.left / 1000);
  $('#phaseLeft').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`;
  $('#roundDots').replaceChildren(...Array.from({ length: st.rounds }, (_, i) => { const d = document.createElement('i'); if (i + 1 < st.round || (i + 1 === st.round && st.kind === 'break')) d.className = 'done'; else if (i + 1 === st.round) d.className = 'now'; return d; }));
  $('#taskLine').textContent = st.task ? `on: ${st.task}` : '';
  $('#pauseBtn').textContent = st.paused ? 'resume' : 'pause';
}
$('#startBtn').addEventListener('click', () => {
  ensureSound();
  timer.start({ focus: plan.focus, brk: brkFor(plan.focus), rounds: plan.rounds, task: $('#taskIn').value.trim().slice(0, 60) });
  closePanels(); refreshClock(); refreshMeta();
  toast(`focus: ${plan.focus} minutes${plan.rounds > 1 ? `, round 1 of ${plan.rounds}` : ''}`);
  if (player && !player.playing) startMusicNow();
  done('timer');
});
$('#pauseBtn').addEventListener('click', () => { if (timer.paused) timer.resume(); else timer.pause(); refreshClock(); refreshMeta(); renderRun(); });
$('#plusBtn').addEventListener('click', () => { timer.plus(5); refreshClock(); refreshMeta(); renderRun(); toast('five more minutes'); });
$('#skipBtn').addEventListener('click', () => { timer.skip(); refreshClock(); refreshMeta(); renderTimerPanel(); });
$('#stopBtn').addEventListener('click', () => {
  const sum = timer.stop(); refreshClock(); refreshMeta(); renderTimerPanel();
  if (sum && sum.minutes >= 1) { lastSession = { ...sum, at: Date.now() }; store.set('lastSession', lastSession); openShare('focus', { done: true }); }
});
$('#inviteBtn').addEventListener('click', () => openShare('invite'));

// ---------- the dice: a whole new room that goes together ----------
let lastRoll = -1, staticImg = null;
function roll() {
  if (!scene || scene.busy) return;
  let i, guard = 0;
  do { i = Math.floor(Math.random() * ROLLS.length); } while (guard++ < 20 && (i === lastRoll || (ROLLS[i].theme === world.theme && ROLLS[i].weather === world.weather)));
  lastRoll = i;
  const r = ROLLS[i], btn = $('#diceBtn');
  ensureSound();
  btn.classList.remove('roll'); void btn.offsetWidth; btn.classList.add('roll');
  tvStatic();
  sound.play('audio/click.mp3', { level: 0.35, rate: 1.5 });
  world.mood = null; world.pinned = true; markMood();
  if (live) setLive(false);
  if (r.theme !== world.theme) switchTheme(r.theme, { keepWeather: true });
  setWeather(r.weather, { sounds: false, user: false });
  const jitter = (v) => (v ? clamp(Math.round((v + rand(-0.06, 0.06)) * 100) / 100, 0.05, 1) : 0);
  for (const sd of SOUNDS) setLevel(sd.id, jitter(r.levels[sd.id] || 0), { persist: false, secs: 1.6 });
  if (music && music.setSoft) music.setSoft(false);
  if (player) {
    if (r.group === 'radio') player.playRadio();
    else { const pool = TAPES.map((t, k) => [t, k]).filter(([t]) => t.group === r.group && (!player.now || t.id !== player.now.id)); player.playTape(pool[Math.floor(Math.random() * pool.length)][1]); }
  }
  setPlayState(); save(); toast(r.name);
  done('dice');
}
// a moment of old-tv static over the room: one small canvas of noise and scanlines, made once
function tvStatic() {
  if (reduceMotion) return;
  if (!staticImg) {
    const c = document.createElement('canvas'); c.width = 240; c.height = 80;
    const g = c.getContext('2d'), d = g.createImageData(240, 80);
    for (let y = 0; y < 80; y++) for (let x = 0; x < 240; x++) {
      const i = (y * 240 + x) * 4, v = (y % 2 ? 0.35 : 1) * Math.random() * 255;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255;
    }
    g.putImageData(d, 0, 0); staticImg = c.toDataURL();
    $('#static').style.background = `url(${staticImg}) center / cover`;
  }
  const el = $('#static'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
}

// ---------- sharing: this room, a session for friends to join, the card of a session done ----------
const ORIGIN = 'https://www.nikhilbhima.com/lofi';
let lastSession = store.get('lastSession', null), shareKind = 'room', shareBlob = null, shareUrl = '', shareText = '', shareJob = 0;
const canShareFiles = (() => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })); } catch { return false; } })();
const roomName = () => { const w = { clear: world.theme === 'night' ? 'a clear night' : 'a sunny day', rain: 'a rainy ' + (world.theme === 'night' ? 'night' : 'day'), storm: 'a stormy ' + (world.theme === 'night' ? 'night' : 'day'), snow: 'a snowy ' + (world.theme === 'night' ? 'night' : 'day'), fog: 'a foggy ' + (world.theme === 'night' ? 'night' : 'day') }; return w[world.weather]; };
function roomParam() { const n = player && player.now; return encodeRoom({ theme: world.theme, weather: world.weather, levels: world.levels, song: n && n.kind === 'tape' ? n.id : null }); }
// one thing at a time (three tabs under "share" read as a puzzle): the share button sends this room;
// the focus card opens by itself when a session ends; "focus with friends" in the timer panel sends the invite
function openShare(kind, { done: finished = false } = {}) {
  if (!scene) return;
  shareKind = kind === 'focus' && lastSession ? 'focus' : kind === 'invite' && timer.running ? 'invite' : 'room';
  $('#shareTitle').firstChild.textContent = { room: 'send this room ', focus: finished ? 'session done ' : 'my focus ', invite: 'focus with me ' }[shareKind];
  $('#shareSmall').textContent = shareKind === 'focus' ? `${focusTime(lastSession.minutes)} focused` : '';
  const n = player && player.now, song = n ? n.title : '';
  if (shareKind === 'room') {
    shareUrl = `${ORIGIN}?room=${roomParam()}`; shareText = `${roomName()} in the lofi room${song ? `, playing ${song}` : ''}`;
    $('#shareNote').textContent = 'the link opens this exact room for whoever taps it: the time of day, the weather, every sound and the song.';
  } else if (shareKind === 'focus') {
    shareUrl = `${ORIGIN}?room=${roomParam()}`; shareText = `focused ${focusTime(lastSession.minutes)} in the lofi room${lastSession.task ? `: ${lastSession.task}` : ''}`;
    $('#shareNote').textContent = 'your session on a card. the link opens the room as it is now.';
  } else {
    const st = timer.state, link = timer.link();
    shareUrl = `${ORIGIN}?focus=${encodeSession(link)}&room=${roomParam()}`;
    shareText = `focusing in the lofi room until ${hhmm(st.endsAt)}. come focus with me`;
    $('#shareNote').textContent = 'friends who open it join your session: the same round, the same time left, the same room and song.';
  }
  $('#shareGo').hidden = !canShareFiles;
  $('#shareGo').classList.toggle('primary', canShareFiles); $('#shareX').classList.toggle('primary', !canShareFiles);
  $('#shareX').href = xIntent(shareText, shareUrl);
  // the card is drawn now, so share can run straight from the tap (browsers refuse it after a wait)
  const job = ++shareJob, pic = $('#sharePic');
  shareBlob = null; pic.removeAttribute('src');
  const cardKind = shareKind === 'focus' ? 'focus' : 'room';
  renderCard({ kind: cardKind, room: scene.picture(world.theme, world.weather), theme: world.theme, weather: world.weather,
    minutes: lastSession ? lastSession.minutes : 0, rounds: lastSession ? lastSession.rounds : 0, task: shareKind === 'focus' && lastSession ? lastSession.task : '', song, date: new Date() })
    .then((blob) => { if (job !== shareJob) return; shareBlob = blob; if (pic.dataset.url) URL.revokeObjectURL(pic.dataset.url); pic.dataset.url = URL.createObjectURL(blob); pic.src = pic.dataset.url; pic.alt = shareText; })
    .catch(() => {});
  if (openName !== 'share') openPanel('share');
}
$('#shareGo').addEventListener('click', () => {
  if (!shareBlob) { toast('one moment, the card is printing'); return; }
  shareImage(shareBlob, { title: 'lofi room', text: shareText, url: shareUrl }).then((r) => { if (r === 'unsupported') copyLink(); });
});
function copyLink() {
  const ok = () => toast('link copied');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(shareUrl).then(ok, () => prompt('copy this link', shareUrl));
  else prompt('copy this link', shareUrl);
}
$('#shareCopy').addEventListener('click', copyLink);
$('#shareSave').addEventListener('click', () => { if (shareBlob) downloadBlob(shareBlob, 'lofi-room.png'); else toast('one moment, the card is printing'); });

// ---------- links: a friend's room, a friend's session ----------
const linkRoom = decodeRoom(params.get('room') || ''), linkSession = decodeSession(params.get('focus') || '');
let cued = null;
if (linkRoom) {
  world.theme = linkRoom.theme; world.weather = linkRoom.weather; world.levels = { ...world.levels, ...linkRoom.levels };
  world.pinned = true; world.mood = null; live = false;
  const ti = linkRoom.song ? TAPES.findIndex((t) => t.id === linkRoom.song) : -1;
  if (ti >= 0) cued = ti;
}
if (linkRoom || linkSession) history.replaceState(null, '', location.pathname);
function offerJoin() {
  const ph = sessionPhase(linkSession);
  if (ph.phase === 'done') { toast('that focus session has ended. the room is yours'); return; }
  const min = Math.max(1, Math.round(ph.left / 60e3));
  $('#joinText').textContent = ph.phase === 'focus' ? `round ${ph.round} of ${linkSession.rounds}, ${min} min left. join and your timer runs with theirs.` : `on a break, ${min} min left, then round ${ph.round + 1} of ${linkSession.rounds}.`;
  $('#joinTask').textContent = linkSession.task ? `they're on: ${linkSession.task}` : '';
  openPanel('join');
}
$('#joinBtn').addEventListener('click', () => {
  ensureSound();
  if (timer.join(linkSession)) { refreshClock(); refreshMeta(); toast('focusing together'); }
  closePanels();
  if (player && !player.playing) startMusicNow();
});
$('#joinNo').addEventListener('click', closePanels);

// ---------- the tour, offered once ----------
const spot = (x, y, w, h) => () => { const b = artBox.getBoundingClientRect(), k = b.width / 2172; return { left: b.left + x * k, top: b.top + y * k, width: w * k, height: h * k }; };
const rectOf = (...sels) => () => {
  const rs = sels.map((q) => $(q).getBoundingClientRect()).filter((r) => r.width);
  const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top)), r = Math.max(...rs.map((x) => x.right)), b = Math.max(...rs.map((x) => x.bottom));
  return { left: l, top: t, width: r - l, height: b - t };
};
const tour = createTour({
  steps: [
    { id: 'lamp', target: spot(365, 160, 140, 156), text: 'the lamp switches day and night, and the room remembers the one you pick.' },
    { id: 'window', target: spot(949, 10, 478, 410), text: 'tap the window for weather: rain, a storm, snow, fog, or a clear sky.' },
    { id: 'cat', target: spot(1295, 362, 226, 240), text: 'pet the cat. it purrs, and now and then it meows back.' },
    { id: 'songs', target: rectOf('#deck', '#song', '#seek', '#listBtn'), text: 'the cassette and the list hold every song, in groups: focus, rainy days, late night, jazz, sleep, and a radio that composes new ones.' },
    { id: 'sounds', target: rectOf('#mixBtn'), text: 'moods and sounds: rain, a café, the fire, typing, the cat purring. or just music.' },
    { id: 'timer', target: rectOf('#timerBtn'), text: 'a focus timer with breaks between rounds. finish one and you get a card to keep.' },
    { id: 'dice', target: rectOf('#diceBtn'), text: 'roll the dice for a whole new room: time of day, weather, sounds and songs that go together.' },
    { id: 'share', target: rectOf('#shareBtn'), text: 'send someone this exact room: the link opens it just the way you have it.' },
    { id: 'desk', target: rectOf('#deskBtn'), text: 'full screen for your desk. the controls hide until you move the mouse. enjoy the room.' },
  ],
  onEnd: ({ completed }) => {
    store.set('toured', true);
    if (completed) for (const id of ['lamp', 'window', 'cat', 'laptop']) { hintsDone.add(id); }
    store.set('hints', [...hintsDone]);
    scheduleHint(6000);
  },
});
function startTour() { closePanels(); hideHint(); clearTimeout(hintTimer); $('#tourTop').classList.remove('nudge'); tour.start(); }
$('#tourBtn').addEventListener('click', startTour);
$('#tourTop').addEventListener('click', startTour);

// ---------- desk mode: full screen, controls fade away, the screen stays awake ----------
let desk = false, idleTimer = 0, lock = null, wantLock = false;
async function wakeLock(on) {
  wantLock = on;
  try {
    if (on && 'wakeLock' in navigator && !lock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
    if (!on && lock) { await lock.release(); lock = null; }
  } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wantLock) wakeLock(true); });
function setDesk(on) {
  desk = on;
  body.classList.toggle('desk', on);
  $('#deskBtn').setAttribute('aria-pressed', String(on));
  $('#deskBtn').setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
  rowsSvg($('#deskBtn svg'), on ? 'exit' : 'enter');
  const fs = document.fullscreenElement || document.webkitFullscreenElement;
  if (on && !fs) {
    if (html.requestFullscreen) html.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    else if (html.webkitRequestFullscreen) html.webkitRequestFullscreen();
  }
  if (!on && fs) { if (document.exitFullscreen) document.exitFullscreen().catch(() => {}); else if (document.webkitExitFullscreen) document.webkitExitFullscreen(); }
  wakeLock(on || sound.on);
  poke();
  setTimeout(() => scene && scene.layout(), 120);
}
$('#deskBtn').addEventListener('click', () => setDesk(!desk));
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && desk) setDesk(false); });
// Like a video's controls: while music plays or a timer runs and the mouse rests, the buttons fade (calm) and come
// back on the next move. Full screen goes further and hides the player too (idle). Phones keep everything: no mouse.
const mouse = matchMedia('(hover: hover) and (pointer: fine)');
let overControls = false;
function poke(e) {
  if (e && e.type === 'pointermove') overControls = !!(e.target.closest && e.target.closest('.above, .below'));
  body.classList.remove('idle', 'calm');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(rest, 3500);
}
function rest() {
  const f = document.activeElement;
  if (openName || overControls || tour.running || (f && f.closest('.above, .below') && f.matches(':focus-visible'))) return;
  if (desk) body.classList.add('idle');
  else if (mouse.matches && (body.classList.contains('playing') || timer.running)) body.classList.add('calm');
}
for (const ev of ['pointermove', 'pointerdown', 'keydown']) addEventListener(ev, poke, { passive: true });

// ---------- things in the room ----------
let pets = 0;
function onSpot(name) {
  if (name === 'lamp') lamp();
  else if (name === 'window') cycleWeather();
  else if (name === 'laptop') nextSong();
  else if (name === 'cat') {
    scene.pet(1300, 368);
    pets++;
    sound.play('audio/purr.mp3', { level: 0.75, dur: 3.8 });
    if (pets % 3 === 1) setTimeout(() => sound.play(`audio/meow-${1 + (pets % 2)}.mp3`, { level: 0.45, pan: 0.25 }), 500);
    done('cat');
  } else if (name === 'mug') {
    if (scene.puff) scene.puff();
    sound.play('audio/mug-1.mp3', { level: 0.6, pan: -0.3 });
  } else if (name === 'lantern') {
    const v = world.levels.fire > 0 ? 0 : 0.5;
    if (!sound.on) { soundAllowed = true; setSound(true); }
    setLevel('fire', v); world.mood = null; markMood();
    toast(v ? 'fire on' : 'fire off');
  }
}
$$('.spot').forEach((b) => b.addEventListener('click', () => onSpot(b.dataset.spot)));

// ---------- hints: one at a time, pointing at the next thing to try ----------
const HINTS = [
  { id: 'lamp', text: touch ? 'tap the lamp' : 'click the lamp', x: 432, y: 168 },
  { id: 'window', text: 'tap the window for weather', x: 1188, y: 150 },
  { id: 'cat', text: 'pet the cat', x: 1318, y: 352 },
  { id: 'laptop', text: 'the laptop skips songs', x: 1112, y: 352 },
];
let hintsDone = new Set(store.get('hints', []));
const bubble = $('#bubble');
let hintTimer = 0, hintShown = null;
function done(id) {
  if (hintsDone.has(id)) return;
  hintsDone.add(id); store.set('hints', [...hintsDone]);
  if (hintShown === id) hideHint();
  scheduleHint(4000);
}
function hideHint() { bubble.classList.remove('show'); hintShown = null; }
function scheduleHint(ms) {
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    const h = HINTS.find((x) => !hintsDone.has(x.id));
    if (!h || openName) { if (h) scheduleHint(6000); return; }
    showHint(h);
    hintTimer = setTimeout(() => { hideHint(); scheduleHint(12000); }, 9000);
  }, ms);
}
function showHint(h) {
  const aw = artBox.offsetWidth, ah = artBox.offsetHeight;
  const x = (h.x / 2172) * aw, y = (h.y / 724) * ah;
  bubble.textContent = h.text;
  requestAnimationFrame(() => {
    const bw = bubble.offsetWidth;
    bubble.style.left = clamp(x, bw / 2 + 8, aw - bw / 2 - 8) + 'px';
    bubble.style.top = Math.max(bubble.offsetHeight + 14, y) + 'px';
    bubble.classList.add('show'); hintShown = h.id;
  });
}

// ---------- keys ----------
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest('input') && e.key !== 'Escape') return;
  const k = e.key.toLowerCase();
  if (k === ' ' && !e.target.closest('button')) { e.preventDefault(); $('#play').click(); }
  else if (k === 'n') nextSong();
  else if (k === 'b') prevSong();
  else if (k === 'r') roll();
  else if (k === 'd') lamp();
  else if (k === 'w') cycleWeather();
  else if (k === 'm') $('#sound').click();
  else if (k === 'f') setDesk(!desk);
  else if (k === 't') { e.preventDefault(); openPanel('timer'); }   // or the t lands in the task box the panel focuses
  else if (k === 's') openPanel('songs');
  else if (k === 'escape') { if (openName) closePanels(); else if (desk) setDesk(false); }
});

function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(t.timer); t.timer = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- boot ----------
let scene = null;
const font = window.FontFace ? new FontFace('Pixelify Sans', `url(${BASE}fonts/pixelify-sans-latin.woff2) format("woff2")`, { weight: '400 600' }) : null;
// Pixelify's 5 reads as an S ("01:4S"); the digits come from Departure Mono under the same family name
// (digits only: its colon sits in a wide monospaced cell, so "sleep: fade" would read "sleep : fade")
const digits = window.FontFace ? new FontFace('Pixelify Sans', `url(${BASE}fonts/departure-mono-digits.woff) format("woff")`, { weight: '400 600', unicodeRange: 'U+0030-0039' }) : null;
if (font) document.fonts.add(font);
if (digits) document.fonts.add(digits);
const img = (src) => { const i = new Image(); i.src = BASE + src; return i.decode().then(() => i); };
const json = (src, fb) => fetch(BASE + src).then((r) => r.json()).catch(() => fb);
Promise.all([
  img('assets/day.webp'), img('assets/night-aligned.webp'), img('assets/night-clear.webp'), img('assets/outside.png'),
  json('assets/windows.json', []), json('assets/skyline.json', { step: 4, y: new Array(543).fill(0) }),
  img('assets/sprites.png').catch(() => null), json('assets/sprites.json', null),
  font ? font.load().catch(() => {}) : Promise.resolve(),
  digits ? digits.load().catch(() => {}) : Promise.resolve(),
]).then(([day, night, nightClear, mask, lights, skyline, atlas, spriteMeta]) => {
  html.dataset.theme = world.theme; stage.dataset.state = world.theme; themeColor.content = BG[world.theme];
  $$('.flip').forEach((el) => { el.dataset.t = world.theme; });
  setControls(world.theme);
  world.beat = () => (player && sound.on ? player.beat() : null);
  scene = createScene({ base: $('#base'), fx: $('#fx'), stage, artBox, imgs: { day: patchEye(day), night: patchEye(night), nightClear: patchEye(nightClear) }, mask, skyline, lights, world,
    sprites: atlas && spriteMeta ? { img: atlas, meta: spriteMeta } : null, eyes: { day: null, night: null } });
  scene.start();
  for (const s of SOUNDS) setLevel(s.id, world.levels[s.id] || 0, { persist: false });
  setLevel('music', world.levels.music ?? 0.7, { persist: false });
  if (music) music.setMood(world.theme);
  refreshTiles(); refreshWeatherUI(); markMood(); renderTimerPanel(); refreshClock(); refreshMeta();
  if (player && cued != null) { player.cueTape(cued); }
  $('#installHint').textContent = touch ? 'On a phone, add it to your home screen to use it full screen, like an app.' : 'In Chrome you can install it as an app from the address bar.';
  body.classList.add('ready');
  if (linkSession) setTimeout(offerJoin, 900);
  else if (linkRoom) toast(`${roomName()}, the way a friend left it. tap anywhere to listen`);
  // the tour link is always there; on a first visit it blinks a few times to be found
  if (!store.get('toured', false) && !linkRoom && !linkSession && !reduceMotion) setTimeout(() => $('#tourTop').classList.add('nudge'), 1800);
  scheduleHint(store.get('toured', false) ? 2500 : 9000);
  initLive();
  if (params.has('auto')) { const s = parseFloat(params.get('auto')) || 6; setInterval(() => lamp(), s * 1000); }
});
let rt;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (scene) scene.layout(); if (!tour || !tour.running) closePanels(); }, 80); });
// the sounds tiles show birds by day and crickets by night
new MutationObserver(() => refreshTiles()).observe(html, { attributes: true, attributeFilter: ['data-theme'] });
if (params.has('debug')) window.__room = { world, sound, get scene() { return scene; } };
