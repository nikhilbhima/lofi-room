// Small helpers shared by every module.

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ease = (u) => -(Math.cos(Math.PI * u) - 1) / 2;
export const hash2 = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

// seeded random numbers, so a song or a sky comes out the same every time
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + next() * (hi - lo);
  next.int = (lo, hi) => Math.floor(lo + next() * (hi - lo + 1));
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  next.chance = (p) => next() < p;
  next.weighted = (pairs) => {          // [[value, weight], ...]
    let total = 0; for (const [, w] of pairs) total += w;
    let r = next() * total;
    for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; }
    return pairs[pairs.length - 1][0];
  };
  return next;
}
export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
// halve step by step so small versions average colours instead of skipping pixels
export function shrink(src, tw, th) {
  let cur = src;
  while (cur.width / 2 >= tw * 1.5 && cur.height / 2 >= th * 1.5) {
    const c = makeCanvas(cur.width / 2, cur.height / 2), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, c.width, c.height); cur = c;
  }
  const out = makeCanvas(tw, th), g = out.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, tw, th);
  return out;
}

// draws an 11x11 (or any size) pixel icon into an <svg> from a predicate
export function pixelSvg(svg, on, size = 11) {
  let d = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (on(x, y)) d += `M${x} ${y}h1v1h-1z`;
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.innerHTML = `<path fill="currentColor" d="${d}"/>`;
}
// same, from rows of text: 'X' is a pixel
export function pixelRows(svg, rows) {
  pixelSvg(svg, (x, y) => rows[y] && rows[y][x] === 'X', Math.max(rows.length, rows[0].length));
}

export const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('lofi:' + key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('lofi:' + key, JSON.stringify(value)); } catch {}
  },
};

const inPage = typeof window !== 'undefined';
export const params = new URLSearchParams(inPage ? location.search : '');
export const reduceMotion = inPage && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const touch = inPage && matchMedia('(hover: none)').matches;
