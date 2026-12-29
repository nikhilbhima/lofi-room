// The share card (a photo of the room with a cassette-label strip under it) and the two links people share:
// ?room= opens the same room, ?focus= drops a friend into the same focus session.
import { SOUNDS, WEATHERS } from './presets.js';

const W = 1200, H = 675, PHOTO = 400;
// the room's palette (index.html :root)
const PAL = {
  day: { bg: '#E4EAEF', ink: '#17222D', mute: '#66727E', panel: '#F3F6F8', line: 'rgba(23,34,45,.18)', accent: '#B8661F' },
  night: { bg: '#08101A', ink: '#F1E2C6', mute: '#8C8472', panel: '#0F1724', line: 'rgba(241,226,198,.17)', accent: '#E8B04A' },
};
const FONT = '"Pixelify Sans", ui-monospace, monospace';
const SKY = { clear: 'clear', rain: 'rainy', storm: 'stormy', snow: 'snowy', fog: 'foggy' };
const where = (theme, weather) => `${SKY[weather] || 'quiet'} ${theme === 'night' ? 'night' : 'day'}`;
// the font joins f and i into one glyph that reads as an h at thumbnail size; a zero-width non-joiner keeps them apart
const apart = (t) => t.replace(/f(?=[il])/g, 'f\u200C');

export function focusTime(min) {
  min = Math.max(0, Math.round(min || 0));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
const dateLine = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toLowerCase();

// ---------- drawing ----------
// a rectangle with stepped (pixel) corners: `s` is one step, three steps deep
function stepped(g, x, y, w, h, s) {
  g.beginPath();
  g.moveTo(x + 3 * s, y); g.lineTo(x + w - 3 * s, y);
  g.lineTo(x + w - 3 * s, y + s); g.lineTo(x + w - 2 * s, y + s); g.lineTo(x + w - 2 * s, y + 2 * s);
  g.lineTo(x + w - s, y + 2 * s); g.lineTo(x + w - s, y + 3 * s); g.lineTo(x + w, y + 3 * s);
  g.lineTo(x + w, y + h - 3 * s); g.lineTo(x + w - s, y + h - 3 * s); g.lineTo(x + w - s, y + h - 2 * s);
  g.lineTo(x + w - 2 * s, y + h - 2 * s); g.lineTo(x + w - 2 * s, y + h - s); g.lineTo(x + w - 3 * s, y + h - s);
  g.lineTo(x + w - 3 * s, y + h); g.lineTo(x + 3 * s, y + h);
  g.lineTo(x + 3 * s, y + h - s); g.lineTo(x + 2 * s, y + h - s); g.lineTo(x + 2 * s, y + h - 2 * s);
  g.lineTo(x + s, y + h - 2 * s); g.lineTo(x + s, y + h - 3 * s); g.lineTo(x, y + h - 3 * s);
  g.lineTo(x, y + 3 * s); g.lineTo(x + s, y + 3 * s); g.lineTo(x + s, y + 2 * s);
  g.lineTo(x + 2 * s, y + 2 * s); g.lineTo(x + 2 * s, y + s); g.lineTo(x + 3 * s, y + s);
  g.closePath();
}
// the font has no ♪, so the note is drawn in pixels, `em` tall-ish, its left edge at x, sitting on the baseline
function note(g, x, base, em, color) {
  const p = Math.max(2, Math.round(em / 11));
  const rows = ['...XXX', '...X.XX', '...X..X', '...X', '...X', '.XXX', 'XXXX', 'XXXX', '.XX'];
  g.fillStyle = color;
  rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === 'X') g.fillRect(x + i * p, base - (rows.length - j) * p, p, p); });
  return 8 * p;
}
// one line of text and notes; the last text part is cut with an ellipsis so the line never runs past `max`
function line(g, parts, x, base, max, size, color) {
  const noteW = Math.round(size / 11) < 2 ? 16 : 8 * Math.max(2, Math.round(size / 11));
  const widthOf = (ps) => ps.reduce((a, p) => a + (p === '♪' ? noteW + size * 0.25 : g.measureText(apart(p)).width), 0);
  const ps = parts.filter((p) => p !== '' && p != null);
  if (widthOf(ps) > max) {
    const i = ps.map((p) => p !== '♪').lastIndexOf(true);
    let t = ps[i];
    while (t.length > 1 && widthOf([...ps.slice(0, i), t + '…', ...ps.slice(i + 1)]) > max) t = t.slice(0, -1);
    ps[i] = t.trimEnd() + '…';
  }
  let cx = x;
  g.fillStyle = color;
  for (const p of ps) {
    if (p === '♪') { note(g, cx, base, size, color); cx += noteW + size * 0.25; }
    else { g.fillStyle = color; g.fillText(apart(p), cx, base); cx += g.measureText(apart(p)).width; }
  }
  return cx - x;
}
// a small pixel cassette, the card's stamp
function cassette(g, x, y, p, pal) {
  const rows = [
    'XXXXXXXXXXXXXXXX',
    'X..............X',
    'X.XXXXXXXXXXXX.X',
    'X.X..........X.X',
    'X.X.XX....XX.X.X',
    'X.X.XX....XX.X.X',
    'X.X..........X.X',
    'X.XXXXXXXXXXXX.X',
    'X...XXXXXXXX...X',
    'XXXXXXXXXXXXXXXX',
  ];
  rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === 'X') { g.fillStyle = (j === 4 || j === 5) && r[i] === 'X' && i > 3 && i < 12 ? pal.accent : pal.ink; g.fillRect(x + i * p, y + j * p, p, p); } });
}

function drawPhoto(g, room, pal) {
  const sw = room.naturalWidth || room.width, sh = room.naturalHeight || room.height;
  // centre-crop to 3:1
  let cw = sw, ch = sw / 3;
  if (ch > sh) { ch = sh; cw = sh * 3; }
  const cx = (sw - cw) / 2, cy = (sh - ch) / 2;
  g.imageSmoothingEnabled = cw >= W;              // crisp pixels when the picture is blown up, smooth when shrunk
  g.imageSmoothingQuality = 'high';
  g.drawImage(room, cx, cy, cw, ch, 0, 0, W, PHOTO);
  g.imageSmoothingEnabled = true;
  // faint scanlines
  g.fillStyle = 'rgba(0,0,0,.07)';
  for (let y = 0; y < PHOTO; y += 4) g.fillRect(0, y, W, 2);
  // the perforated edge where the label is torn from the photo
  g.fillStyle = pal.bg;
  for (let x = 0; x < W; x += 16) g.fillRect(x, PHOTO - 6, 8, 6);
}

export async function renderCard(opts) {
  const { kind = 'focus', room, theme = 'night', weather = 'clear', minutes = 0, rounds = 0, task = '', song = '', date = new Date() } = opts || {};
  const pal = PAL[theme === 'day' ? 'day' : 'night'];
  try { await Promise.all([document.fonts.load(`600 64px ${FONT}`), document.fonts.load(`400 24px ${FONT}`)]); } catch {}
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = pal.bg; g.fillRect(0, 0, W, H);
  if (room) drawPhoto(g, room, pal);

  // the label: a panel with stepped corners and an ink rule, like a cassette's j-card
  const lx = 24, ly = PHOTO + 14, lw = W - 48, lh = H - ly - 18, s = 4;
  g.fillStyle = pal.panel; stepped(g, lx, ly, lw, lh, s); g.fill();
  g.strokeStyle = pal.line; g.lineWidth = 2; stepped(g, lx + 1, ly + 1, lw - 2, lh - 2, s); g.stroke();
  g.textBaseline = 'alphabetic';
  const px = lx + 40, right = lx + lw - 40, last = ly + lh - 32;

  // the corner: the cassette stamp and the date
  cassette(g, right - 16 * 5, ly + 30, 5, pal);
  g.font = `400 22px ${FONT}`; g.fillStyle = pal.mute; g.textAlign = 'right';
  g.fillText(dateLine(date), right, ly + 112);
  g.textAlign = 'left';
  const wide = right - 16 * 5 - 48 - px;            // beside the stamp
  const url = 'nikhilbhima.com/lofi';
  g.font = `400 24px ${FONT}`;
  const urlW = g.measureText(apart(url)).width;
  const under = right - urlW - 40 - px;              // a bottom line that leaves room for the address

  if (kind === 'focus') {
    g.font = `600 96px ${FONT}`; g.fillStyle = pal.ink;
    g.fillText(focusTime(minutes), px - 4, ly + 98);
    g.font = `400 30px ${FONT}`;
    line(g, ['focused in the lofi room'], px, ly + 142, wide, 30, pal.accent);
    const details = [rounds ? `${rounds} round${rounds === 1 ? '' : 's'}` : '', where(theme, weather)].filter(Boolean).join(' · ');
    g.font = `400 24px ${FONT}`;
    line(g, song ? [details + '  ·  ', '♪', song] : [details], px, ly + 182, wide, 24, pal.mute);
    if (task) { g.font = `400 26px ${FONT}`; line(g, [`“${task}”`], px, last, under, 26, pal.ink); }
    g.font = `400 24px ${FONT}`; g.fillStyle = pal.ink; g.textAlign = 'right'; g.fillText(apart(url), right, last); g.textAlign = 'left';
  } else {
    g.font = `600 72px ${FONT}`;
    line(g, [`a ${where(theme, weather)}`], px - 3, ly + 86, wide, 72, pal.ink);
    g.font = `400 30px ${FONT}`;
    line(g, ['in the lofi room'], px, ly + 130, wide, 30, pal.accent);
    if (song) { g.font = `400 24px ${FONT}`; line(g, ['♪', song], px, ly + 172, wide, 24, pal.mute); }
    // a receipt line: the words, a dotted leader, the address
    g.font = `400 26px ${FONT}`;
    const lead = line(g, ['open this room'], px, last, under, 26, pal.ink);
    g.fillStyle = pal.line;
    for (let x = px + lead + 16; x < right - urlW - 16; x += 12) g.fillRect(x, last - 4, 4, 4);
    g.font = `400 24px ${FONT}`; g.fillStyle = pal.ink; g.textAlign = 'right'; g.fillText(apart(url), right, last); g.textAlign = 'left';
  }
  return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
}

// ---------- sharing ----------
export async function shareImage(blob, { title, text, url } = {}) {
  let file;
  try { file = new File([blob], 'lofi-room.png', { type: 'image/png' }); } catch { return 'unsupported'; }
  if (!navigator.canShare || !navigator.canShare({ files: [file] })) return 'unsupported';
  try { await navigator.share({ files: [file], title, text: url ? `${text || ''} ${url}`.trim() : text }); return 'shared'; }
  catch (e) { return e && e.name === 'AbortError' ? 'cancelled' : 'unsupported'; }
}
export const xIntent = (text, url) => `https://x.com/intent/post?text=${encodeURIComponent(text || '')}${url ? `&url=${encodeURIComponent(url)}` : ''}`;
export function downloadBlob(blob, name = 'lofi-room.png') {
  const a = document.createElement('a'), href = URL.createObjectURL(blob);
  a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}

// ---------- links ----------
// one letter per level; ids presets.js no longer has are skipped both ways
const CODE = { music: 'm', rain: 'r', thunder: 't', wind: 'w', nature: 'n', city: 'c', cafe: 'a', fire: 'f', keys: 'k', purr: 'p', vinyl: 'v', noise: 'o' };
const IDS = ['music', ...SOUNDS.map((s) => s.id)].filter((id) => CODE[id]);
const BY_CODE = Object.fromEntries(IDS.map((id) => [CODE[id], id]));
const WX = { clear: 'c', rain: 'r', storm: 's', snow: 'w', fog: 'f' };
const WX_BY = Object.fromEntries(Object.entries(WX).filter(([w]) => WEATHERS.includes(w)).map(([w, k]) => [k, w]));
const SONG = /^[a-z0-9-]{1,60}$/;
const n100 = (v) => Math.round(Math.min(1, Math.max(0, +v || 0)) * 100);

// 1.n.r.m55r62w12v35.cold-coffee: version, night/day, weather, levels in hundredths, song
export function encodeRoom({ theme, weather, levels = {}, song } = {}) {
  const lv = IDS.map((id) => [id, n100(levels[id])]).filter(([, v]) => v > 0).map(([id, v]) => CODE[id] + v).join('');
  const parts = ['1', theme === 'night' ? 'n' : 'd', WX[weather] || 'c', lv || '-'];
  if (song && SONG.test(song)) parts.push(song);
  return parts.join('.');
}
export function decodeRoom(str) {
  if (typeof str !== 'string' || str.length > 200) return null;
  const p = str.split('.');
  if (p[0] !== '1' || p.length < 4 || p.length > 5) return null;
  if (p[1] !== 'n' && p[1] !== 'd') return null;
  const weather = WX_BY[p[2]];
  if (!weather) return null;
  const levels = Object.fromEntries(IDS.map((id) => [id, 0]));
  if (p[3] !== '-') {
    if (!/^([a-z]\d{1,3})+$/.test(p[3])) return null;
    for (const [, k, v] of p[3].matchAll(/([a-z])(\d{1,3})/g)) {
      const id = BY_CODE[k];
      if (!id || +v > 100) return null;
      levels[id] = +v / 100;
    }
  }
  const song = p[4] ?? null;
  if (song !== null && !SONG.test(song)) return null;
  return { theme: p[1] === 'n' ? 'night' : 'day', weather, levels, song };
}

const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)));
const MIN_START = Date.UTC(2024, 0, 1) / 1000, MAX_START = Date.UTC(2100, 0, 1) / 1000;

// 1.<start in seconds, base 36>.<focus min>.<break min>.<rounds>[.<task, base64url>]
export function encodeSession({ start, focus, brk = 0, rounds = 1, task } = {}) {
  const parts = ['1', Math.round(start / 1000).toString(36), Math.round(focus), Math.round(brk), Math.round(rounds)];
  const t = String(task || '').trim().slice(0, 60);
  if (t) parts.push(b64(t));
  return parts.join('.');
}
export function decodeSession(str) {
  if (typeof str !== 'string' || str.length > 160) return null;
  const p = str.split('.');
  if (p[0] !== '1' || p.length < 5 || p.length > 6) return null;
  if (!/^[0-9a-z]{1,9}$/.test(p[1]) || ![p[2], p[3], p[4]].every((x) => /^\d{1,3}$/.test(x))) return null;
  const secs = parseInt(p[1], 36), focus = +p[2], brk = +p[3], rounds = +p[4];
  if (secs < MIN_START || secs > MAX_START) return null;
  if (focus < 1 || focus > 180 || brk < 0 || brk > 60 || rounds < 1 || rounds > 8) return null;
  let task = '';
  if (p[5] !== undefined) {
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(p[5])) return null;
    try { task = unb64(p[5]).slice(0, 60); } catch { return null; }
  }
  return { start: secs * 1000, focus, brk, rounds, task };
}

// where anyone is in a session from the clock alone: focus, break, focus, ... with no break after the last round
export function sessionPhase({ start, focus, brk = 0, rounds = 1 }, now = Date.now()) {
  const F = focus * 60e3, B = brk * 60e3;
  let t = start;
  for (let r = 1; r <= rounds; r++) {
    if (now < t + F) return { phase: 'focus', round: r, endsAt: t + F, left: t + F - now };
    t += F;
    if (r < rounds && B > 0) {
      if (now < t + B) return { phase: 'break', round: r, endsAt: t + B, left: t + B - now };
      t += B;
    }
  }
  return { phase: 'done', round: rounds, endsAt: t, left: 0 };
}
