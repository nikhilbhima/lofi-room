// Draws the room. Two canvases: `base` holds the picture and only redraws when it changes (a day/night wave,
// a weather fade, a resize); `fx` redraws every frame with everything that moves, which is small and cheap.
import { makeCanvas, shrink, hash2, rand, clamp, ease, rng } from './util.js';
import { moonPhase } from './sky.js';

// art space: the pictures are 2172x724 and lined up pixel for pixel
export const IW = 2172, IH = 724;
const BULB = { x: 432, y: 284 };              // night spreads out from the lamp
const SKY = { x: 1235, y: -320 };             // morning pours in from above the window
const WIN = { x0: 485, x1: 1982, y0: 0, y1: 432 };   // the outside view, down to the sill
const PANES = [[485, 913], [949, 1426], [1446, 1982]];
const MUG = { x: 641, y: 486 };
const LANTERN = [{ x: 1807, y: 452 }, { x: 1838, y: 452 }];
const TOWER = [{ x: 1899, y: 91 }, { x: 1932, y: 92 }];
const MOON = { x: 1712, y: 56, r: 12 };
const B = 16, JITTER = 0.12, T1 = 0.05, T2 = 0.10;
export const BG = { day: '#E4EAEF', night: '#08101A' };
const TINT = { night: 'rgba(255,176,80,0.20)', day: 'rgba(255,255,255,0.28)' };
const PX = 3;                                  // one "pixel" of the art, in art units, for things drawn on top

// weather looks: applied once to a copy of the picture, then cached
// sat/bright/tint on the whole room; sky: a colour the view outside fades towards, strongest at the top
const GRADES = {
  day: {
    clear: null,
    rain: { sat: 0.68, bright: 0.86, tint: ['rgba(70,90,115,0.10)'], sky: ['#9aa5b0', 0.42, 0.18] },
    storm: { sat: 0.5, bright: 0.66, tint: ['rgba(50,70,95,0.16)'], sky: ['#6c7884', 0.55, 0.25] },
    snow: { sat: 0.78, bright: 0.98, tint: ['rgba(120,150,190,0.08)'], sky: ['#e2e8ee', 0.5, 0.22] },
    fog: { sat: 0.85, bright: 0.97, sky: ['#dfe4e9', 0.86, 0.42] },
  },
  night: {
    rain: null,
    clear: null,
    storm: { sat: 0.9, bright: 0.84 },
    snow: { sat: 0.85, tint: ['rgba(110,130,170,0.08)'], sky: ['#3b3f4c', 0.32, 0.1] },
    fog: { sat: 0.85, sky: ['#2c3442', 0.62, 0.28] },
  },
};

export function createScene({ base, fx, stage, artBox, imgs, mask, skyline, lights: lightList, world, sprites, eyes = {} }) {
  const bctx = base.getContext('2d'), fctx = fx.getContext('2d');
  let W = 0, H = 0, dpr = 1, art = { x: 0, y: 0, w: 1, h: 1 }, view = art, k = 1;
  let off = {}, next = null, fade = null, tr = null, dirty = true;
  let bx, by, bi, bj, inArt, hash, th, n = 0;
  let maskC = null, wc = null, wctx = null;
  const lights = lightList.map((l) => ({ ...l, offUntil: 0 }));
  const graded = new Map();
  let shownWeather = world.weather;

  const ax = (x) => art.x + x * k, ay = (y) => art.y + y * k;
  const skyAt = (x) => skyline.y[clamp(Math.floor(x / skyline.step), 0, skyline.y.length - 1)];

  // ---------- the picture for a theme and weather ----------
  // a weather look painted onto a canvas holding the art region at (ox, oy), of size w x h
  function applyGrade(g, w, h, ox, oy, G) {
    if (G.sat != null && G.sat < 1) { g.globalCompositeOperation = 'saturation'; g.globalAlpha = 1 - G.sat; g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); }
    if (G.bright != null && G.bright < 1) { g.globalCompositeOperation = 'multiply'; g.globalAlpha = 1; const v = Math.round(G.bright * 255); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, 0, w, h); }
    if (G.tint) { g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = G.tint[0]; g.fillRect(0, 0, w, h); }
    if (G.sky) {
      // a haze layer, kept to the outside view by the mask, strongest at the top
      const [col, top, bottom] = G.sky;
      const hz = makeCanvas(w, h), hg = hz.getContext('2d');
      hg.fillStyle = col; hg.fillRect(0, 0, w, h);
      hg.globalCompositeOperation = 'destination-in';
      const a = hg.createLinearGradient(0, -oy, 0, WIN.y1 - oy);
      a.addColorStop(0, `rgba(0,0,0,${top})`); a.addColorStop(0.55, `rgba(0,0,0,${(top + bottom) / 2})`); a.addColorStop(1, `rgba(0,0,0,${bottom})`);
      hg.fillStyle = a; hg.fillRect(0, 0, w, h);
      hg.drawImage(mask, -ox, -oy);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.drawImage(hz, 0, 0);
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  function gradedFor(theme, weather) {
    const key = theme + ':' + weather;
    if (graded.has(key)) return graded.get(key);
    const src = theme === 'day' ? imgs.day : (weather === 'rain' || weather === 'storm') ? imgs.night : imgs.nightClear;
    const G = GRADES[theme][weather];
    let c = src;
    if (G) {
      c = makeCanvas(IW, IH);
      const g = c.getContext('2d');
      g.drawImage(src, 0, 0);
      applyGrade(g, IW, IH, 0, 0, G);
    }
    graded.set(key, c);
    // keep memory in check: only the pictures for the current and next weather
    if (graded.size > 6) for (const kk of graded.keys()) { if (!kk.endsWith(':' + world.weather) && !kk.endsWith(':' + shownWeather)) { graded.delete(kk); break; } }
    return c;
  }
  // the cut-outs (tail, head and what's behind them) get the same look as the room around them
  const spriteCache = new Map();
  function spritesFor(theme, weather) {
    const key = theme + ':' + weather;
    if (spriteCache.has(key)) return spriteCache.get(key);
    const G = GRADES[theme][weather], out = {};
    for (const nm of ['tail', 'tailplate', 'head', 'headplate']) {
      const r = SP[`${nm}-${theme}`];
      const c = makeCanvas(r.w, r.h), g = c.getContext('2d');
      g.drawImage(atlas, r.sx, r.sy, r.w, r.h, 0, 0, r.w, r.h);
      if (G) {
        applyGrade(g, r.w, r.h, r.x, r.y, G);
        if (!nm.endsWith('plate')) { g.globalCompositeOperation = 'destination-in'; g.drawImage(atlas, r.sx, r.sy, r.w, r.h, 0, 0, r.w, r.h); g.globalCompositeOperation = 'source-over'; }
      }
      // A plate only has to cover where the tail or head used to be. Cut to that
      // shape, or the whole box gets painted over the rain and snow drawn first,
      // and over a picture graded and scaled a little differently: a visible box.
      // Grown by 2px so the soft outline around the shape is covered too.
      if (nm.endsWith('plate')) {
        const sh = SP[`${nm.slice(0, -5)}-${theme}`];
        const m = makeCanvas(sh.w, sh.h), mg = m.getContext('2d');
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mg.drawImage(atlas, sh.sx, sh.sy, sh.w, sh.h, dx, dy, sh.w, sh.h);
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(m, 0, 0);
        g.globalCompositeOperation = 'source-over';
      }
      out[nm] = { c, x: r.x, y: r.y, w: r.w, h: r.h };
    }
    // the fur colour next to the eye, for blinks
    const pic = gradedFor(theme, weather), pg = makeCanvas(12, 1).getContext('2d');
    pg.drawImage(pic, 1294, 437, 12, 1, 0, 0, 12, 1);
    const d = pg.getImageData(0, 0, 12, 1).data;
    const fur = [0, 1, 2].map((i) => Math.round((d[i] + d[11 * 4 + i]) / 2));
    out.fur = `rgb(${fur[0]},${fur[1]},${fur[2]})`;
    out.lid = `rgb(${fur.map((v) => Math.round(v * 0.32)).join(',')})`;
    spriteCache.set(key, out);
    if (spriteCache.size > 6) spriteCache.delete(spriteCache.keys().next().value);
    return out;
  }

  function tiers(weather) {
    const o = {};
    for (const t of ['day', 'night']) {
      const full = shrink(gradedFor(t, weather), art.w * dpr, art.h * dpr);
      o[t] = { full, m16: shrink(full, art.w / B, art.h / B), m8: shrink(full, art.w / (B / 2), art.h / (B / 2)) };
    }
    return o;
  }

  // ---------- layout ----------
  let tierKey = '', square = false;
  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    for (const [c, g] of [[base, bctx], [fx, fctx]]) {
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = false;
    }
    square = getComputedStyle(stage).clipPath === 'none';
    measure();
    // the scaled pictures only depend on the size, so a scroll or a move doesn't rebuild them
    const key = `${art.w}x${art.h}@${dpr}`;
    if (key !== tierKey) {
      tierKey = key;
      off = tiers(shownWeather);
      if (next) next = tiers(world.weather);
      for (const t of ['day', 'night']) for (const c of Object.values(off[t])) bctx.drawImage(c, 0, 0, 1, 1);
      maskC = makeCanvas(art.w * dpr, art.h * dpr);
      const mg = maskC.getContext('2d'); mg.imageSmoothingQuality = 'high'; mg.drawImage(mask, 0, 0, maskC.width, maskC.height);
    }
    wc = makeCanvas(W * dpr, H * dpr); wctx = wc.getContext('2d'); wctx.setTransform(dpr, 0, 0, dpr, 0, 0); wctx.imageSmoothingEnabled = false;
    grid();
  }
  function measure() {
    const a = artBox.getBoundingClientRect(), v = stage.getBoundingClientRect();
    art = { x: Math.round(a.left), y: Math.round(a.top), w: Math.round(a.width), h: Math.round(a.height) };
    view = { x: Math.round(v.left), y: Math.round(v.top), w: Math.round(v.width), h: Math.round(v.height) };
    k = art.w / IW;
  }
  // the block grid for the wave, anchored to where the picture is right now
  function grid() {
    const i0 = -Math.ceil(art.x / B), i1 = Math.ceil((W - art.x) / B);
    const j0 = -Math.ceil(art.y / B), j1 = Math.ceil((H - art.y) / B);
    n = (i1 - i0) * (j1 - j0);
    bx = new Float32Array(n); by = new Float32Array(n); bi = new Int32Array(n); bj = new Int32Array(n);
    inArt = new Uint8Array(n); hash = new Float32Array(n); th = new Float32Array(n);
    let q = 0;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++, q++) {
      const x = art.x + i * B, y = art.y + j * B;
      bx[q] = x; by[q] = y; bi[q] = i; bj[q] = j; hash[q] = hash2(i, j);
      inArt[q] = (i >= 0 && j >= 0 && x + B > view.x && y + B > view.y && x < view.x + view.w && y < view.y + view.h) ? 1 : 0;
    }
    if (tr) thresholds(tr);
    dirty = true;
  }

  function viewPath(g) {
    const { x, y, w, h } = view, s = 4;
    g.beginPath();
    if (square) { g.rect(x, y, w, h); return; }
    g.moveTo(x + 2 * s, y); g.lineTo(x + w - 2 * s, y); g.lineTo(x + w - 2 * s, y + s); g.lineTo(x + w - s, y + s);
    g.lineTo(x + w - s, y + 2 * s); g.lineTo(x + w, y + 2 * s); g.lineTo(x + w, y + h - 2 * s); g.lineTo(x + w - s, y + h - 2 * s);
    g.lineTo(x + w - s, y + h - s); g.lineTo(x + w - 2 * s, y + h - s); g.lineTo(x + w - 2 * s, y + h); g.lineTo(x + 2 * s, y + h);
    g.lineTo(x + 2 * s, y + h - s); g.lineTo(x + s, y + h - s); g.lineTo(x + s, y + h - 2 * s); g.lineTo(x, y + h - 2 * s);
    g.lineTo(x, y + 2 * s); g.lineTo(x + s, y + 2 * s); g.lineTo(x + s, y + s); g.lineTo(x + 2 * s, y + s);
    g.closePath();
  }

  // ---------- the day/night wave ----------
  function originFor(to) { const p = to === 'night' ? BULB : SKY; return { x: ax(p.x), y: ay(p.y) }; }
  function thresholds(t) {
    const o = originFor(t.to);
    let maxD = 0;
    for (const [cx, cy] of [[0, 0], [W, 0], [0, H], [W, H]]) maxD = Math.max(maxD, Math.hypot(cx - o.x, cy - o.y));
    for (let q = 0; q < n; q++) {
      const d = Math.hypot(bx[q] + B / 2 - o.x, by[q] + B / 2 - o.y) / maxD;
      th[q] = Math.min(1, d) * (1 - JITTER) + hash[q] * JITTER;
    }
    t.maxD = maxD; t.o = o;
  }
  // 0 = still the old theme here, 1 = the new one has arrived (for things drawn on top)
  function arrivedAt(x, y) {
    if (!tr || tr.fade) return tr ? (tr.u >= 0.5 ? 1 : 0) : 1;
    const d = Math.min(1, Math.hypot(x - tr.o.x, y - tr.o.y) / tr.maxD) * (1 - JITTER) + 0.5 * JITTER;
    return tr.p - d >= T2 ? 1 : 0;
  }
  function themeAt(x, y) { if (!tr) return world.theme; return arrivedAt(x, y) ? tr.to : tr.from; }

  function drawPicture(t, o = off) {
    bctx.drawImage(o[t].full, art.x, art.y, art.w, art.h);
  }
  function drawBase() {
    bctx.globalAlpha = 1;
    bctx.fillStyle = BG[world.theme]; bctx.fillRect(0, 0, W, H);
    bctx.save(); viewPath(bctx); bctx.clip();
    drawPicture(world.theme);
    if (fade) { bctx.globalAlpha = ease(fade.u); drawPicture(world.theme, next); bctx.globalAlpha = 1; }
    bctx.restore();
  }
  function drawWave(t, p) {
    bctx.globalAlpha = 1;
    // the page around the picture has already turned; the wave stays inside the picture
    bctx.fillStyle = BG[t.to]; bctx.fillRect(0, 0, W, H);
    bctx.save(); viewPath(bctx); bctx.clip(); drawPicture(t.from); bctx.restore();
    // the picture: chunky mosaic, finer mosaic, then the real pixels
    const o = (t.toTiers || off)[t.to];
    bctx.save(); viewPath(bctx); bctx.clip();
    for (let q = 0; q < n; q++) {
      if (!inArt[q]) continue;
      const s = p - th[q]; if (s < 0) continue;
      const x = bx[q], y = by[q], i = bi[q], j = bj[q];
      if (s < T1) bctx.drawImage(o.m16, i, j, 1, 1, x, y, B, B);
      else if (s < T2) bctx.drawImage(o.m8, i * 2, j * 2, 2, 2, x, y, B, B);
      else bctx.drawImage(o.full, i * B * dpr, j * B * dpr, B * dpr, B * dpr, x, y, B, B);
    }
    bctx.fillStyle = TINT[t.to];
    for (let q = 0; q < n; q++) {
      if (!inArt[q]) continue;
      const s = p - th[q]; if (s >= 0 && s < T1) bctx.fillRect(bx[q], by[q], B, B);
    }
    bctx.restore();
  }

  // ---------- weather and life ----------
  const vis = { rain: 0, snow: 0, fog: 0, clear: 0 };
  const drops = [];
  const paneArea = PANES.map(([a, b]) => b - a), paneTotal = paneArea.reduce((a, b) => a + b, 0);
  function paneX() { let r = Math.random() * paneTotal, i = 0; while (r > paneArea[i]) r -= paneArea[i++]; return PANES[i][0] + r; }
  function spawnDrop(d, anywhere) {
    d.x = paneX(); d.y = anywhere ? rand(-30, WIN.y1) : -rand(10, 90);
    d.len = rand(12, 26); d.v = rand(560, 860); d.a = rand(0.16, 0.4);
    return d;
  }
  for (let q = 0; q < 260; q++) drops.push(spawnDrop({}, true));

  const flakes = [];
  function spawnFlake(f, anywhere) {
    f.x = paneX(); f.y = anywhere ? rand(-20, WIN.y1) : -rand(5, 60);
    f.v = rand(22, 58); f.s = Math.random() < 0.25 ? 2 : 1; f.ph = rand(0, 6.28); f.sw = rand(4, 13); f.a = rand(0.65, 1);
    return f;
  }
  for (let q = 0; q < 240; q++) flakes.push(spawnFlake({}, true));
  // snow piling up against the bottom of the glass, one height per 3px column
  const pile = new Float32Array(Math.ceil((WIN.x1 - WIN.x0) / PX));

  const beads = [];
  function spawnBead(b) {
    b.x = paneX(); b.y = rand(10, WIN.y1 - 20); b.r = Math.random() < 0.3 ? 2 : 1; b.v = 0; b.wait = rand(0.5, 9); b.trail = 0;
    return b;
  }
  for (let q = 0; q < 46; q++) beads.push(spawnBead({}));

  const r0 = rng(20261012);
  const stars = [];
  for (let q = 0; q < 140 && stars.length < 70; q++) {
    const x = WIN.x0 + r0() * (WIN.x1 - WIN.x0), y = r0() * 200;
    if (y < skyAt(x) - 6) stars.push({ x, y, ph: r0() * 6.28, sp: 0.6 + r0() * 1.8, big: r0() < 0.12 });
  }
  const fogBands = Array.from({ length: 7 }, (_, i) => ({ y: 40 + i * 52 + rand(-10, 10), x: rand(WIN.x0, WIN.x1), v: rand(6, 16) * (Math.random() < 0.5 ? -1 : 1), w: rand(260, 520), h: rand(26, 54), a: rand(0.1, 0.22) }));

  let flock = null, nextFlock = performance.now() + 2500, nextTwinkle = 0;
  const WING = [['X...X', '.X.X.', '..X..'], ['.....', 'XX.XX', '..X..']];
  const steam = [];
  let flash = null;
  const hearts = [];
  let catPurr = 0;

  // ---------- the people and the cat ----------
  const SP = sprites ? sprites.meta : null, atlas = sprites ? sprites.img : null;
  const EYE = { x: 1298, y: 431, w: 4, h: 13 };
  let nextBlink = performance.now() + 3000, blinkUntil = 0, happyUntil = 0;
  let flickAt = performance.now() + rand(6000, 14000), flickAmp = 0;
  // the code on the laptop: rows of little coloured words, typed a keystroke at a time
  const CODE = { day: { bg: '#35617f', ink: ['#bcd3e8', '#d0bbe4', '#eaa45e', '#a3c7e2'] }, night: { bg: '#0f4268', ink: ['#8cb8de', '#ad97d2', '#e3954f', '#74a6d2'] } };
  const ROWS = 9, ROW_H = 8;
  let code = [], typingRow = 0, typed = 0, nextKey = 0, codeC = null, codeG = null;
  const cr = rng(7);
  function codeLine() {
    const indent = cr.pick([0, 0, 6, 6, 12, 18]), words = [];
    let x = 4 + indent;
    const n = cr.int(1, 4);
    for (let i = 0; i < n && x < 84; i++) { const w = cr.int(4, 22); words.push({ x, w: Math.min(w, 88 - x), c: cr.int(0, 3) }); x += w + 3; }
    return { words, len: x - 4 - indent, start: 4 + indent };
  }
  for (let i = 0; i < ROWS - 2; i++) code.push(codeLine());
  typingRow = code.length; code.push(codeLine()); typed = 0;
  function stepCode(now) {
    const keys = world.levels.keys || 0;
    if (now < nextKey) return;
    const line = code[typingRow];
    if (typed < line.len) { typed = Math.min(line.len, typed + 2); nextKey = now + rand(60, 170) / (0.6 + keys * 1.6); return; }
    // line done: a pause to think, then the next one; scroll when the panel is full
    code.push(codeLine()); typingRow++; typed = 0;
    if (code.length > ROWS) { code.shift(); typingRow--; }
    nextKey = now + rand(350, 1100) / (0.6 + keys);
  }
  function drawCode(g, now, th) {
    if (!SP) return;
    const m = SP.screenmask;
    if (!codeC) { codeC = makeCanvas(m.w, m.h); codeG = codeC.getContext('2d'); }
    const pal = CODE[th];
    codeG.globalCompositeOperation = 'source-over';
    codeG.fillStyle = pal.bg; codeG.fillRect(0, 0, m.w, m.h);
    code.forEach((line, i) => {
      const y = 4 + i * ROW_H;
      const limit = i === typingRow ? line.start + typed : 999;
      for (const w of line.words) {
        if (w.x >= limit) break;
        codeG.fillStyle = pal.ink[w.c];
        codeG.fillRect(w.x, y, Math.min(w.w, limit - w.x), 2);
      }
      if (i === typingRow && Math.floor(now / 450) % 2 === 0) { codeG.fillStyle = '#ffffff'; codeG.fillRect(line.start + typed + 1, y - 2, 1, 5); }
    });
    codeG.globalCompositeOperation = 'destination-in';
    codeG.drawImage(atlas, m.sx, m.sy, m.w, m.h, 0, 0, m.w, m.h);
    g.drawImage(codeC, ax(m.x), ay(m.y), m.w * k, m.h * k);
  }
  // a cut-out (or one row of it) drawn on whole device pixels, so rows never leave gaps
  function blit(p, sy, sh, x, y) {
    const x0 = Math.round(ax(x) * dpr) / dpr, y0 = Math.round(ay(y) * dpr) / dpr;
    const x1 = Math.round(ax(x + p.w) * dpr) / dpr, y1 = Math.round(ay(y + sh) * dpr) / dpr;
    fctx.drawImage(p.c, 0, sy, p.w, sh, x0, y0, x1 - x0, y1 - y0);
  }
  function drawCat(now) {
    if (!SP) return;
    const th = themeAt(ax(1480), ay(440)), cut = spritesFor(th, shownWeather);
    // the tail: a lazy sway, now and then a flick; happier and quicker after a pet
    const happy = now < happyUntil;
    if (now > flickAt) { flickAmp = 1; flickAt = now + rand(7000, 16000); }
    flickAmp = Math.max(0, flickAmp - 0.018);
    const sway = Math.sin(now / (happy ? 380 : 1100)) * (happy ? 4.5 : 2.6) + Math.sin(now / 90) * flickAmp * 3.5;
    const t = cut.tail, plate = cut.tailplate;
    const base = t.h - 20;
    let moving = false;
    const offs = new Int8Array(t.h);
    for (let r = 0; r < t.h; r++) { const u = clamp((base - r) / base); offs[r] = Math.round(sway * u * u); if (offs[r]) moving = true; }
    if (moving) {
      blit(plate, 0, plate.h, plate.x, plate.y);
      for (let r = 0; r < t.h; r++) blit(t, r, 1, t.x + offs[r], t.y + r);
    }
    // blinks
    if (now > nextBlink) { blinkUntil = now + 130; nextBlink = now + rand(3200, 8000); if (Math.random() < 0.2) nextBlink = now + 320; }
    const E = th in eyes ? eyes[th] : EYE;  // null: the eye was painted out (eye.js), so there's nothing to blink
    if (E && (now < blinkUntil || happy)) {
      fctx.fillStyle = cut.fur; fctx.fillRect(ax(E.x), ay(E.y), E.w * k, E.h * k);
      fctx.fillStyle = cut.lid; fctx.fillRect(ax(E.x), ay(E.y + Math.round(E.h * 0.7)), E.w * k, Math.max(1 / dpr, 1.5 * k));
    }
  }
  // nodding along: down on the beat, back up by the half beat
  function drawHead() {
    if (!SP || !world.beat) return;
    const b = world.beat();
    if (!b || !b.drums) return;
    const ph = b.pos % 1, dy = Math.round(3 * Math.pow(Math.max(0, 1 - ph / 0.5), 1.4));
    if (!dy) return;
    const cut = spritesFor(themeAt(ax(960), ay(260)), shownWeather);
    blit(cut.headplate, 0, cut.headplate.h, cut.headplate.x, cut.headplate.y);
    blit(cut.head, 0, cut.head.h, cut.head.x, cut.head.y + dy);
  }

  function update(now, dt) {
    const L = world.levels;
    const want = { rain: L.rain || 0, snow: world.weather === 'snow' ? 1 : 0, fog: world.weather === 'fog' ? 1 : 0 };
    for (const key of ['rain', 'snow', 'fog']) vis[key] += clamp(want[key] - vis[key], -dt * 0.5, dt * 0.5);
    vis.clear = clamp(1 - vis.rain * 1.6 - vis.snow - vis.fog);
    const wind = L.wind || 0, slant = 0.04 + wind * 0.3;

    if (vis.rain > 0.01) for (const d of drops) {
      d.y += d.v * dt * (0.8 + vis.rain * 0.4); d.x -= d.v * dt * slant;
      if (d.y - d.len > WIN.y1 || d.x < WIN.x0 - 20) spawnDrop(d, false);
    }
    if (vis.snow > 0.01) for (const f of flakes) {
      f.y += f.v * dt; f.x += Math.sin(now / 1000 * 0.9 + f.ph) * f.sw * dt - wind * 40 * dt;
      const col = Math.floor((f.x - WIN.x0) / PX);
      const floor = WIN.y1 - (col >= 0 && col < pile.length ? pile[col] : 0);
      if (f.y > floor) {
        if (col >= 0 && col < pile.length && world.weather === 'snow') { pile[col] = Math.min(12, pile[col] + 0.12 * f.s); if (col > 0) pile[col - 1] = Math.min(12, pile[col - 1] + 0.04); if (col < pile.length - 1) pile[col + 1] = Math.min(12, pile[col + 1] + 0.04); }
        spawnFlake(f, false);
      }
    }
    if (world.weather !== 'snow') for (let i = 0; i < pile.length; i++) pile[i] = Math.max(0, pile[i] - dt * 0.15);
    if (vis.rain > 0.2) for (const b of beads) {
      if (b.wait > 0) { b.wait -= dt; continue; }
      b.v = Math.min(70, b.v + dt * 90); b.y += b.v * dt; b.x += Math.sin(b.y * 0.15) * 0.2; b.trail = Math.min(26, b.trail + b.v * dt);
      if (Math.random() < dt * 1.5) { b.v = 0; b.wait = rand(0.2, 1.4); }
      if (b.y > WIN.y1 + 4) spawnBead(b);
    }
    for (const f of fogBands) { f.x += f.v * dt; if (f.x > WIN.x1 + f.w) f.x = WIN.x0 - f.w; if (f.x < WIN.x0 - f.w) f.x = WIN.x1 + f.w; }

    // city windows going dark and lighting up again
    if (world.theme === 'night' && !tr && now > nextTwinkle && lights.length) {
      const dark = lights.filter((l) => l.offUntil > now).length;
      if (dark < 5) { const l = lights[Math.floor(Math.random() * lights.length)]; if (l.offUntil < now) l.offUntil = now + rand(2200, 6500); }
      nextTwinkle = now + rand(500, 1300);
    }
    // birds, more often the louder they are in the mixer
    const birdy = world.theme === 'day' && vis.clear > 0.4 ? (L.nature || 0) : 0;
    if (birdy > 0.05 && !tr && !flock && now > nextFlock) {
      const dir = Math.random() < 0.5 ? 1 : -1, y = rand(30, 110);
      flock = { dir, x: dir > 0 ? WIN.x0 - 40 : WIN.x1 + 40, v: rand(105, 140), birds: [[0, 0, 0], [-34, 14, 0.5], [-62, -8, 0.25]].slice(0, Math.random() < 0.5 ? 2 : 3).map(([ox, oy, ph]) => ({ ox: ox * dir, oy: y + oy, ph })) };
    }
    if (flock) {
      flock.x += flock.dir * flock.v * dt;
      if ((flock.dir > 0 && flock.x > WIN.x1 + 80) || (flock.dir < 0 && flock.x < WIN.x0 - 80)) { flock = null; nextFlock = now + rand(4000, 9000) / Math.max(0.3, birdy * 1.6); }
    }
    // steam from the mug
    if (steam.length < 26 && Math.random() < dt * 7) steam.push({ x: MUG.x + rand(-7, 7), y: MUG.y - 2, v: rand(13, 21), ph: rand(0, 6.28), life: rand(2.6, 4), age: 0 });
    for (let i = steam.length - 1; i >= 0; i--) { const s = steam[i]; s.age += dt; s.y -= s.v * dt; s.x += Math.sin(now / 600 + s.ph) * 6 * dt; if (s.age > s.life) steam.splice(i, 1); }
    for (let i = hearts.length - 1; i >= 0; i--) { const h = hearts[i]; h.age += dt; h.y -= 22 * dt; h.x += Math.sin(h.age * 3 + h.ph) * 8 * dt; if (h.age > 1.8) hearts.splice(i, 1); }
    catPurr = Math.max(0, catPurr - dt);
    stepCode(now);
    if (flash) { flash.age += dt; if (flash.age > 1.2) flash = null; }
  }

  // the lightning flicker: two or three quick pulses
  function flashLevel() {
    if (!flash) return 0;
    const t = flash.age, p = flash.pulses;
    let v = 0;
    for (const [at, a] of p) { const d = t - at; if (d >= 0) v = Math.max(v, a * Math.exp(-d * 14)); }
    return v * flash.i;
  }

  function pxRect(g, x, y, s, col) { g.fillStyle = col; g.fillRect(Math.round(ax(x) * dpr) / dpr, Math.round(ay(y) * dpr) / dpr, Math.max(1 / dpr, s * k), Math.max(1 / dpr, s * k)); }

  function drawWeather(g, now) {
    const night = world.theme === 'night';
    // stars and the moon on clear nights
    const clearNight = night ? vis.clear : 0;
    if (clearNight > 0.02) {
      for (const s of stars) {
        const tw = 0.55 + 0.45 * Math.sin(now / 1000 * s.sp + s.ph);
        g.globalAlpha = clearNight * tw * (s.big ? 0.95 : 0.7);
        pxRect(g, s.x, s.y, s.big ? 2 : 1.4, '#f6efd9');
      }
      g.globalAlpha = clearNight;
      drawMoon(g);
      g.globalAlpha = 1;
    }
    // birds
    if (flock) {
      g.fillStyle = 'rgba(46,54,62,0.82)';
      for (const b of flock.birds) {
        const frame = WING[Math.floor(now / 140 + b.ph * 2) % 2], x0 = flock.x + b.ox, y0 = b.oy;
        frame.forEach((row, ry) => { for (let rx = 0; rx < 5; rx++) if (row[rx] === 'X') pxRect(g, x0 + rx * PX, y0 + ry * PX, PX, 'rgba(46,54,62,0.82)'); });
      }
    }
    // the tower's red lights blink, slowly, like the real thing
    const on = Math.floor(now / 1100) % 2 === 0;
    for (const t of TOWER) {
      const th = themeAt(ax(t.x), ay(t.y));
      if (!on) { if (th === 'night') pxRect(g, t.x - 3, t.y - 3, 6, '#242c3d'); continue; }   // paint over the painted light
      if (th === 'night') {
        const r = 9 * k, gr = g.createRadialGradient(ax(t.x), ay(t.y), 0, ax(t.x), ay(t.y), r * 2.2);
        gr.addColorStop(0, 'rgba(255,70,60,0.55)'); gr.addColorStop(1, 'rgba(255,70,60,0)');
        g.fillStyle = gr; g.fillRect(ax(t.x) - r * 2.2, ay(t.y) - r * 2.2, r * 4.4, r * 4.4);
        pxRect(g, t.x - 2, t.y - 2, 4, '#ff5a4a');
      } else pxRect(g, t.x - 2, t.y - 2, 4, '#e2483c');
    }
    // fog drifting past
    if (vis.fog > 0.01) {
      for (const f of fogBands) {
        const cx = ax(f.x), cy = ay(f.y), rw = f.w * k, rh = f.h * k;
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rw);
        const c = night ? '150,160,182' : '236,240,244';
        gr.addColorStop(0, `rgba(${c},${f.a * vis.fog})`); gr.addColorStop(1, `rgba(${c},0)`);
        g.save(); g.translate(cx, cy); g.scale(1, rh / rw); g.translate(-cx, -cy);
        g.fillStyle = gr; g.fillRect(cx - rw, cy - rw, rw * 2, rw * 2); g.restore();
      }
    }
    // rain
    if (vis.rain > 0.01) {
      const count = Math.floor(drops.length * Math.min(1, vis.rain * 1.1));
      g.strokeStyle = night ? '#b4c8ee' : '#f2f6fa'; g.lineWidth = Math.max(1, art.w / 1300);
      const slant = 0.04 + (world.levels.wind || 0) * 0.3;
      g.beginPath();
      for (let i = 0; i < count; i++) {
        const d = drops[i];
        g.globalAlpha = d.a * (night ? 1 : 0.8);
        g.moveTo(ax(d.x), ay(d.y - d.len)); g.lineTo(ax(d.x - d.len * slant), ay(d.y));
        if (i % 24 === 23) { g.stroke(); g.beginPath(); }
      }
      g.stroke();
      g.globalAlpha = 1;
    }
    // drops on the glass, sliding down in fits and starts
    if (vis.rain > 0.2) {
      const a = Math.min(1, (vis.rain - 0.2) * 2);
      for (const b of beads) {
        if (b.trail > 2) { g.globalAlpha = 0.16 * a; g.fillStyle = night ? '#9fb3d6' : '#ffffff'; g.fillRect(Math.round(ax(b.x) * dpr) / dpr, ay(b.y - b.trail), Math.max(1 / dpr, k * 1.2), b.trail * k); }
        g.globalAlpha = 0.55 * a;
        pxRect(g, b.x, b.y, PX * b.r * 0.67 + 1, night ? '#2a3550' : '#c8d6e2');
        g.globalAlpha = 0.85 * a;
        pxRect(g, b.x, b.y, 1.2, night ? '#dfe8ff' : '#ffffff');
      }
      g.globalAlpha = 1;
    }
    // snow, and the snow piling up against the glass
    if (vis.snow > 0.01) {
      const count = Math.floor(flakes.length * vis.snow);
      for (let i = 0; i < count; i++) { const f = flakes[i]; g.globalAlpha = f.a * (night ? 0.85 : 1); pxRect(g, f.x, f.y, f.s === 2 ? PX : 2, night ? '#dfe6f2' : '#ffffff'); }
      g.globalAlpha = 1;
    }
    let anyPile = false;
    for (let i = 0; i < pile.length; i += 4) if (pile[i] > 0.4) { anyPile = true; break; }
    if (anyPile) {
      g.fillStyle = night ? '#c9d2e2' : '#f4f7fa';
      for (let i = 0; i < pile.length; i++) {
        const h = Math.round(pile[i] / 1.5) * 1.5; if (h < 1) continue;
        const x = WIN.x0 + i * PX;
        g.fillRect(Math.round(ax(x) * dpr) / dpr, ay(WIN.y1 - h), Math.ceil(PX * k * dpr) / dpr, h * k);
      }
    }
    // lightning: the sky lights up, and close strikes draw a bolt
    const fl = flashLevel();
    if (fl > 0.01) {
      g.fillStyle = `rgba(222,232,255,${0.6 * fl})`;
      g.fillRect(ax(WIN.x0), ay(0), (WIN.x1 - WIN.x0) * k, WIN.y1 * k);
      if (flash.bolt && flash.age < 0.22) {
        g.strokeStyle = `rgba(255,255,255,${Math.min(1, fl * 1.4)})`; g.lineWidth = Math.max(1.5, 2.5 * k);
        g.beginPath(); flash.bolt.forEach(([x, y], i) => (i ? g.lineTo(ax(x), ay(y)) : g.moveTo(ax(x), ay(y)))); g.stroke();
      }
    }
  }

  function drawMoon(g) {
    const { x, y, r } = MOON;
    if (y > skyAt(x) - r - 4) return;
    const { phase } = moonPhase(new Date());
    const cx = ax(x), cy = ay(y), R = r * k;
    // a soft halo
    const gr = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 3.2);
    gr.addColorStop(0, 'rgba(240,232,200,0.18)'); gr.addColorStop(1, 'rgba(240,232,200,0)');
    g.fillStyle = gr; g.fillRect(cx - R * 3.2, cy - R * 3.2, R * 6.4, R * 6.4);
    // the disc, pixel by pixel: lit where it faces the sun for today's phase
    const step = PX * k, lit = Math.cos(phase * 2 * Math.PI);      // 1 new, -1 full
    const waxing = phase < 0.5;
    for (let py = -r; py <= r; py += PX) for (let px = -r; px <= r; px += PX) {
      const dx = px + PX / 2, dy = py + PX / 2;
      if (dx * dx + dy * dy > r * r) continue;
      const half = Math.sqrt(r * r - dy * dy);                      // half-width of the disc on this row
      const term = lit * half;                                       // terminator position
      const u = waxing ? dx : -dx;
      const isLit = u > term;
      g.fillStyle = isLit ? '#f3ead2' : 'rgba(40,48,66,0.55)';
      g.fillRect(Math.round((cx + px * k) * dpr) / dpr, Math.round((cy + py * k) * dpr) / dpr, Math.ceil(step * dpr) / dpr, Math.ceil(step * dpr) / dpr);
    }
  }

  function drawLife(g, now) {
    const night = world.theme === 'night';
    // city windows switching off at night
    for (const l of lights) if (l.offUntil > now && themeAt(ax(l.x), ay(l.y)) === 'night') { g.fillStyle = l.c; g.fillRect(ax(l.x), ay(l.y), l.w * k, l.h * k); }
    drawHead();
    drawCat(now);
    drawCode(g, now, themeAt(ax(1080), ay(430)));
    // steam
    for (const s of steam) {
      const u = s.age / s.life, a = Math.sin(Math.PI * u) * (night ? 0.42 : 0.5);
      g.globalAlpha = a;
      const sz = u < 0.5 ? PX : PX + 1;
      pxRect(g, Math.round(s.x / PX) * PX, Math.round(s.y / PX) * PX, sz, night ? '#ffe9cc' : '#ffffff');
    }
    g.globalAlpha = 1;
    // the little lantern flickers like a candle, brighter with the fire up
    const fire = world.levels.fire || 0;
    for (const p of LANTERN) {
      const th = themeAt(ax(p.x), ay(p.y));
      const base = th === 'night' ? 0.35 + fire * 0.5 : 0.08 + fire * 0.12;
      const flick = base * (0.82 + 0.18 * Math.sin(now / 90 + p.x) * Math.sin(now / 230 + p.y));
      const r = 26 * k, gr = g.createRadialGradient(ax(p.x), ay(p.y), 0, ax(p.x), ay(p.y), r);
      gr.addColorStop(0, `rgba(255,190,90,${flick})`); gr.addColorStop(1, 'rgba(255,170,70,0)');
      g.fillStyle = gr; g.fillRect(ax(p.x) - r, ay(p.y) - r, r * 2, r * 2);
    }
    // hearts over the cat
    for (const h of hearts) {
      g.globalAlpha = Math.min(1, 2.2 - h.age * 1.2);
      const HEART = ['.X.X.', 'XXXXX', 'XXXXX', '.XXX.', '..X..'];
      HEART.forEach((row, ry) => { for (let rx = 0; rx < 5; rx++) if (row[rx] === 'X') pxRect(g, h.x + rx * 2.4, h.y + ry * 2.4, 2.4, '#ff6f8f'); });
    }
    g.globalAlpha = 1;
    // lightning reaching into the room
    const fl = flashLevel();
    if (fl > 0.01) { g.fillStyle = `rgba(205,218,255,${0.16 * fl})`; g.fillRect(view.x, view.y, view.w, view.h); }
  }

  function drawFx(now) {
    fctx.clearRect(0, 0, W, H);
    fctx.save(); viewPath(fctx); fctx.clip();
    // things outside the window are drawn on their own layer and cut to the glass by the mask
    const wx = ax(WIN.x0) - 2, wy = Math.max(view.y, ay(0)), ww = (WIN.x1 - WIN.x0) * k + 4, wh = WIN.y1 * k + 2;
    wctx.clearRect(wx, wy, ww, wh);
    drawWeather(wctx, now);
    wctx.globalCompositeOperation = 'destination-in';
    wctx.drawImage(maskC, art.x, art.y, art.w, art.h);
    wctx.globalCompositeOperation = 'source-over';
    fctx.drawImage(wc, wx * dpr, wy * dpr, ww * dpr, wh * dpr, wx, wy, ww, wh);
    drawLife(fctx, now);
    fctx.restore();
  }

  // ---------- the loop ----------
  let last = performance.now(), lastFx = 0;
  function frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    update(now, dt);
    if (tr) {
      const u = Math.min(1, (now - tr.start) / tr.dur);
      tr.u = u;
      if (tr.fade) {
        bctx.save(); bctx.fillStyle = BG[tr.to]; bctx.fillRect(0, 0, W, H); viewPath(bctx); bctx.clip(); drawPicture(tr.from);
        bctx.globalAlpha = ease(u); bctx.fillStyle = BG[tr.to]; bctx.fillRect(0, 0, W, H); drawPicture(tr.to, tr.toTiers || off); bctx.restore(); bctx.globalAlpha = 1;
      } else {
        const p = ease(u) * (1 + T2 + 0.01);
        tr.p = p;
        drawWave(tr, p);
      }
      if (tr.onFrame) tr.onFrame(ease(u));
      if (u >= 1) {
        const cb = tr.done;
        if (tr.toTiers) { off = tr.toTiers; next = null; shownWeather = tr.weather; }
        tr = null; dirty = true; if (cb) cb();
      }
    } else if (fade) {
      fade.u = Math.min(1, (now - fade.start) / fade.dur);
      drawBase();
      if (fade.u >= 1) { off = next; next = null; shownWeather = fade.weather; fade = null; dirty = true; }
    } else if (dirty) { drawBase(); dirty = false; }
    // the moving things run at 30 fps (smooth enough for pixels, kinder to batteries), full speed during a switch
    if (tr || now - lastFx > 31) { drawFx(now); lastFx = now; }
    requestAnimationFrame(frame);
  }

  return {
    layout,
    start() { layout(); requestAnimationFrame(frame); },
    get busy() { return !!tr; },
    // the day/night switch; `done` runs when the last block has turned
    wave(from, to, { dur, fadeOnly = false, onFrame, done, weather }) {
      tr = { from, to, start: performance.now(), dur, fade: fadeOnly, onFrame, done, u: 0, p: 0 };
      if (weather && weather !== shownWeather) { fade = null; next = tiers(weather); tr.toTiers = next; tr.weather = weather; }
      thresholds(tr);
    },
    setWeather(w, instant) {
      if (w === shownWeather && !fade) return;
      next = tiers(w);
      if (instant) { off = next; next = null; shownWeather = w; dirty = true; return; }
      fade = { start: performance.now(), dur: 2400, u: 0, weather: w };
    },
    lightning(intensity, distance) {
      // a close strike gets a bolt somewhere in the sky
      let bolt = null;
      if (distance < 0.45) {
        let x = paneX(), y = 0;
        const end = Math.min(WIN.y1 - 40, skyAt(x) + rand(10, 60));
        bolt = [[x, y]];
        while (y < end) { y += rand(14, 30); x += rand(-16, 16); bolt.push([x, Math.min(y, end)]); }
      }
      flash = { age: 0, i: intensity, bolt, pulses: [[0, 1], [0.09, 0.55], [0.2 + Math.random() * 0.15, 0.8]] };
    },
    puff() { for (let i = 0; i < 10; i++) steam.push({ x: MUG.x + rand(-9, 9), y: MUG.y - rand(0, 10), v: rand(18, 30), ph: rand(0, 6.28), life: rand(1.6, 2.6), age: 0 }); },
    pet(xArt, yArt) { for (let i = 0; i < 3; i++) hearts.push({ x: xArt + rand(-14, 10), y: yArt - i * 8, ph: rand(0, 6.28), age: -i * 0.12 }); catPurr = 4; happyUntil = performance.now() + 3200; },
    redraw() { dirty = true; },
    artToClient(x, y) { return { x: ax(x), y: ay(y) }; },
    // the whole picture as it looks right now (theme and weather graded in), for the share card
    picture(theme, weather = shownWeather) { return gradedFor(theme, weather); },
    get art() { return art; },
    IW, IH,
  };
}
