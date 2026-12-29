// The tour: dims the room, cuts a stepped spotlight around one thing at a time, and says what it does
// in a pixel bubble. It only explains: clicks anywhere are held, so nothing changes under it.
// steps: [{ id, text, target: () => rect | null, before?: () => void | Promise, pad?: px }]

export const TOUR_CSS = `
  .tour { position: fixed; inset: 0; z-index: 40; }
  .tour-block { position: absolute; inset: 0; }
  .tour-dim { position: absolute; inset: 0; background: rgba(3, 6, 11, .64); pointer-events: none; }
  .tour-ring { position: absolute; inset: 0; background: var(--accent); pointer-events: none; }
  .tour-pop { position: absolute; z-index: 1; width: min(320px, calc(100vw - 24px)); }
  .tour-pop.pop { animation: tour-pop .16s steps(3) both; }
  @keyframes tour-pop { from { transform: translateY(6px); opacity: .4; } }
  .tour-box { background: var(--ink); padding: 2px; --s: 4px; }
  .tour-in { background: var(--panel); color: var(--ink); padding: 14px 16px 12px; --s: 3px; }
  .tour-text { margin: 0 0 14px; font-size: 15px; line-height: 1.45; }
  .tour-row { display: flex; align-items: center; gap: 6px; }
  .tour-count { font-size: 13px; color: var(--mute); margin-right: auto; }
  .tour button { font: inherit; border: 0; cursor: pointer; font-size: 14px; color: var(--ink); }
  .tour-skip { background: none; padding: 7px 8px 8px; color: var(--mute) !important; }
  .tour-skip:hover { color: var(--ink) !important; }
  .tour-back, .tour-next { background: var(--soft); padding: 7px 12px 8px; --s: 2px; }
  .tour-back:hover { background: var(--line); }
  .tour-next { background: var(--ink); color: var(--panel) !important; }
  .tour button:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
  /* the tip: a stepped arrow in the outline colour, its inside in the panel colour reaching up through the outline */
  .tour-tip { position: absolute; width: 20px; height: 10px; pointer-events: none; }
  .tour-tip.up { transform: scaleY(-1); }
  .tour-tip i { position: absolute; left: 0; width: 20px; height: 10px; }
  .tour-tip .o { top: 0; background: var(--ink);
    clip-path: polygon(0 0, 20px 0, 20px 2px, 18px 2px, 18px 4px, 16px 4px, 16px 6px, 14px 6px, 14px 8px, 12px 8px, 12px 10px, 8px 10px, 8px 8px, 6px 8px, 6px 6px, 4px 6px, 4px 4px, 2px 4px, 2px 2px, 0 2px); }
  .tour-tip .i { top: -2px; background: var(--panel);
    clip-path: polygon(2px 0, 18px 0, 18px 4px, 16px 4px, 16px 6px, 14px 6px, 14px 8px, 12px 8px, 12px 10px, 8px 10px, 8px 8px, 6px 8px, 6px 6px, 4px 6px, 4px 4px, 2px 4px); }
  .tour-pop.dock { left: 8px !important; right: 8px; width: auto; }
  .tour-pop.dock.bottom { top: auto !important; bottom: max(8px, env(safe-area-inset-bottom)); }
  @media (prefers-reduced-motion: reduce) { .tour-pop.pop { animation: none; } }
`;

const NARROW = 640, MARGIN = 12, GAP = 14, S = 4;
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// the room's stepped corner (index.html .stepped), as a path at x, y
function stepped(x, y, w, h, s) {
  const p = [[2 * s, 0], [w - 2 * s, 0], [w - 2 * s, s], [w - s, s], [w - s, 2 * s], [w, 2 * s], [w, h - 2 * s], [w - s, h - 2 * s],
    [w - s, h - s], [w - 2 * s, h - s], [w - 2 * s, h], [2 * s, h], [2 * s, h - s], [s, h - s], [s, h - 2 * s], [0, h - 2 * s],
    [0, 2 * s], [s, 2 * s], [s, s], [2 * s, s]];
  return 'M' + p.map(([a, b]) => `${x + a} ${y + b}`).join('L') + 'Z';
}

export function createTour({ steps, onEnd }) {
  if (!document.getElementById('tour-css')) {
    const st = document.createElement('style'); st.id = 'tour-css'; st.textContent = TOUR_CSS; document.head.appendChild(st);
  }
  let root = null, at = 0, running = false, back = null, raf = 0, follow = 0, token = 0;
  const el = {};

  function build() {
    root = document.createElement('div');
    root.className = 'tour';
    root.innerHTML = `<div class="tour-block"></div><div class="tour-dim"></div><div class="tour-ring"></div>
      <div class="tour-pop" role="dialog" aria-modal="true" aria-labelledby="tour-count" aria-describedby="tour-text">
        <div class="tour-box stepped"><div class="tour-in stepped">
          <p class="tour-text" id="tour-text"></p>
          <div class="tour-row"><span class="tour-count" id="tour-count"></span>
            <button class="tour-skip" type="button">skip</button>
            <button class="tour-back stepped" type="button">back</button>
            <button class="tour-next stepped" type="button">next</button></div>
        </div></div>
        <div class="tour-tip"><i class="o"></i><i class="i"></i></div>
      </div>`;
    for (const k of ['block', 'dim', 'ring', 'pop', 'text', 'count', 'skip', 'back', 'next', 'tip']) el[k] = root.querySelector('.tour-' + k);
    el.skip.addEventListener('click', () => end(false));
    el.back.addEventListener('click', () => go(at - 1));
    el.next.addEventListener('click', () => (at >= steps.length - 1 ? end(true) : go(at + 1)));
    for (const e of ['pointerdown', 'click', 'wheel', 'touchmove']) el.block.addEventListener(e, (ev) => { ev.preventDefault(); ev.stopPropagation(); }, { passive: false });
    document.body.appendChild(root);
  }

  // what the step points at, padded, in viewport px; null when there's nothing on screen to point at
  function rectOf(step) {
    const r = step.target && step.target();
    if (!r || !(r.width > 0) || !(r.height > 0)) return null;
    const pad = step.pad ?? 8, vw = innerWidth, vh = innerHeight;
    const x = Math.round(Math.max(2, r.left - pad)), y = Math.round(Math.max(2, r.top - pad));
    const w = Math.round(Math.min(vw - 2, r.left + r.width + pad)) - x, h = Math.round(Math.min(vh - 2, r.top + r.height + pad)) - y;
    return w > 4 && h > 4 ? { x, y, w, h } : null;
  }

  function layout() {
    if (!running) return;
    const vw = innerWidth, vh = innerHeight, r = rectOf(steps[at]), outer = `M0 0H${vw}V${vh}H0Z`;
    if (r) {
      const s = Math.min(S, Math.floor(Math.min(r.w, r.h) / 6));
      el.dim.style.clipPath = `path(evenodd, "${outer}${stepped(r.x, r.y, r.w, r.h, s)}")`;
      el.ring.style.clipPath = `path(evenodd, "${stepped(r.x, r.y, r.w, r.h, s)}${stepped(r.x + 2, r.y + 2, r.w - 4, r.h - 4, s)}")`;
      el.ring.hidden = false;
    } else { el.dim.style.clipPath = 'none'; el.ring.hidden = true; }

    const pop = el.pop;
    pop.classList.remove('dock', 'bottom');
    pop.style.left = pop.style.top = '';
    const narrow = vw < NARROW;
    let tipX = null, up = false;
    if (!r) {
      pop.style.left = Math.round((vw - pop.offsetWidth) / 2) + 'px';
      pop.style.top = Math.round((vh - pop.offsetHeight) / 2) + 'px';
    } else if (narrow) {
      // phones: the bubble docks to an edge, away from what it points at
      const cy = r.y + r.h / 2, bottom = cy < vh * 0.55;
      pop.classList.add('dock');
      if (bottom) pop.classList.add('bottom'); else pop.style.top = Math.max(MARGIN, r.y - GAP - pop.offsetHeight) + 'px';
      const b = pop.getBoundingClientRect();
      if (bottom ? b.top > r.y + r.h + 4 : b.bottom < r.y - 4) { tipX = r.x + r.w / 2 - b.left; up = bottom; }
    } else {
      const bw = pop.offsetWidth, bh = pop.offsetHeight;
      const below = r.y + r.h + GAP + bh <= vh - MARGIN, above = r.y - GAP - bh >= MARGIN;
      up = below || !above && vh - (r.y + r.h) > r.y;          // the bubble below the target, its tip pointing up
      const left = Math.round(Math.min(Math.max(MARGIN, r.x + r.w / 2 - bw / 2), vw - bw - MARGIN));
      const top = up ? Math.min(r.y + r.h + GAP, vh - bh - MARGIN) : Math.max(MARGIN, r.y - GAP - bh);
      pop.style.left = left + 'px'; pop.style.top = Math.round(top) + 'px';
      if (up ? top >= r.y + r.h : top + bh <= r.y) tipX = r.x + r.w / 2 - left;
    }
    if (tipX == null) { el.tip.hidden = true; return; }
    const bw = pop.offsetWidth, bh = pop.offsetHeight;
    el.tip.hidden = false;
    el.tip.classList.toggle('up', up);
    el.tip.style.left = Math.round(Math.min(Math.max(S * 3, tipX - 10), bw - 20 - S * 3)) + 'px';
    el.tip.style.top = (up ? -10 : bh) + 'px';
  }
  // follow a moving target (a smooth scroll, a resize) for a moment, then stop
  function track(ms = 700) {
    follow = performance.now() + ms;
    if (raf) return;
    const tick = () => { layout(); raf = performance.now() < follow && running ? requestAnimationFrame(tick) : 0; };
    raf = requestAnimationFrame(tick);
  }
  const onMove = () => track(200);

  async function go(i) {
    if (!running || i < 0 || i >= steps.length) return;
    at = i;
    const step = steps[i], mine = ++token;
    el.text.textContent = step.text;
    el.count.textContent = `${i + 1} / ${steps.length}`;
    el.back.hidden = i === 0;
    el.next.textContent = i === steps.length - 1 ? 'done' : 'next';
    el.pop.style.visibility = 'hidden';
    try { if (step.before) await step.before(); } catch {}
    if (mine !== token || !running) return;
    el.pop.style.visibility = '';
    layout(); track();
    if (!reduce()) { el.pop.classList.remove('pop'); void el.pop.offsetWidth; el.pop.classList.add('pop'); }
    el.next.focus({ preventScroll: true });
  }

  // keys: Escape skips, arrows and Return step; Tab stays inside the bubble; the room's own keys wait
  function onKey(e) {
    if (!running) return;
    const onButton = e.target instanceof HTMLButtonElement && root.contains(e.target);
    if (e.key === 'Escape') { e.preventDefault(); end(false); }
    else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !onButton)) { e.preventDefault(); el.next.click(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const list = [el.skip, el.back, el.next].filter((b) => !b.hidden);
      const k = list.indexOf(document.activeElement);
      list[(k + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
    }
    e.stopPropagation();
  }

  function end(completed) {
    if (!running) return;
    running = false; token++;
    cancelAnimationFrame(raf); raf = 0;
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', onMove);
    removeEventListener('scroll', onMove, true);
    root.remove(); root = null;
    if (back && back.isConnected) back.focus({ preventScroll: true });
    if (onEnd) onEnd({ completed, at });
  }

  return {
    start(from = 0) {
      if (running || !steps.length) return;
      back = document.activeElement;
      running = true; build();
      addEventListener('keydown', onKey, true);
      addEventListener('resize', onMove);
      addEventListener('scroll', onMove, { capture: true, passive: true });
      go(Math.min(Math.max(0, from), steps.length - 1));
    },
    // ends it from outside, as a skip
    stop() { end(false); },
    get running() { return running; },
  };
}
