// The focus timer: rounds of focus with a break between (none after the last), pause, five more minutes, skip.
// It's a list of phases with an end time, kept in localStorage, so closing the tab doesn't lose the round.
// A friend's link (card.js sessionPhase) drops you into the same phase with the same time left.
import { store } from './util.js';
import { sessionPhase } from './card.js';

const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function createTimer({ onPhase, onDone }) {
  let s = store.get('session', null);
  if (s && (!Array.isArray(s.phases) || s.i >= s.phases.length)) s = null;
  const save = () => store.set('session', s);

  function plan(focus, brk, rounds, from = 0) {
    const out = [];
    for (let r = 1; r <= rounds; r++) {
      out.push({ kind: 'focus', round: r, ms: focus * 60e3 });
      if (r < rounds) out.push({ kind: 'break', round: r, ms: brk * 60e3 });
    }
    return out.slice(from);
  }
  function begin({ focus, brk, rounds, task = '', phases, now = Date.now() }) {
    s = { focus, brk, rounds, task, phases: phases || plan(focus, brk, rounds), i: 0, endsAt: 0, pausedLeft: null, startedAt: now, focusedMs: 0, roundsDone: 0 };
    s.endsAt = now + s.phases[0].ms;
    save();
    if (onPhase) onPhase(null, s.phases[0]);
  }
  // time spent in focus phases so far, so a stopped session still counts what was done
  function credit(ms) {
    if (!s || s.phases[s.i].kind !== 'focus' || ms <= 0) return;
    s.focusedMs += ms;
    const log = store.get('focusLog', {}), k = day();
    log[k] = (log[k] || 0) + ms / 60e3;
    for (const key of Object.keys(log)) if (key < day(new Date(Date.now() - 60 * 864e5))) delete log[key];
    store.set('focusLog', log);
  }
  function advance(now) {
    const was = s.phases[s.i];
    credit(was.ms - Math.max(0, s.endsAt - now));
    if (was.kind === 'focus') s.roundsDone = (s.roundsDone || 0) + 1;
    s.i++;
    if (s.i >= s.phases.length) { const done = summary(); s = null; save(); if (onDone) onDone(done); return; }
    s.endsAt = now + s.phases[s.i].ms;
    save();
    if (onPhase) onPhase(was, s.phases[s.i]);
  }
  function summary() {
    return { minutes: Math.round(s.focusedMs / 60e3), rounds: Math.max(1, s.roundsDone || 0), task: s.task, focus: s.focus };
  }

  return {
    plan,
    get running() { return !!s; },
    get paused() { return !!(s && s.pausedLeft != null); },
    get state() {
      if (!s) return null;
      const p = s.phases[s.i], left = s.pausedLeft != null ? s.pausedLeft : Math.max(0, s.endsAt - Date.now());
      return { kind: p.kind, round: p.round, rounds: s.rounds, left, total: p.ms, task: s.task, endsAt: s.endsAt, paused: s.pausedLeft != null, focus: s.focus, brk: s.brk };
    },
    start(o) { begin(o); },
    // a friend's session: the same phase, the same time left, the rest of the plan after it
    join(link, now = Date.now()) {
      const ph = sessionPhase(link, now);
      if (ph.phase === 'done') return false;
      const from = (ph.round - 1) * 2 + (ph.phase === 'break' ? 1 : 0);
      const phases = plan(link.focus, link.brk, link.rounds, from);
      phases[0] = { ...phases[0], ms: ph.left };
      begin({ focus: link.focus, brk: link.brk, rounds: link.rounds, task: link.task || '', phases, now });
      return true;
    },
    tick(now = Date.now()) { if (s && s.pausedLeft == null && now >= s.endsAt) advance(now); },
    pause() { if (!s || s.pausedLeft != null) return; s.pausedLeft = Math.max(0, s.endsAt - Date.now()); save(); },
    resume() { if (!s || s.pausedLeft == null) return; s.endsAt = Date.now() + s.pausedLeft; s.pausedLeft = null; save(); },
    plus(min = 5) {
      if (!s) return;
      const add = min * 60e3; s.phases[s.i].ms += add;
      if (s.pausedLeft != null) s.pausedLeft += add; else s.endsAt += add;
      save();
    },
    skip() { if (s) { if (s.pausedLeft != null) { s.endsAt = Date.now() + s.pausedLeft; s.pausedLeft = null; } advance(Date.now()); } },
    stop() {
      if (!s) return null;
      const p = s.phases[s.i], left = s.pausedLeft != null ? s.pausedLeft : Math.max(0, s.endsAt - Date.now());
      credit(p.ms - left);
      if (p.kind === 'focus' && p.ms - left >= 60e3) s.roundsDone = (s.roundsDone || 0) + 1;      // a round you stopped partway still counts
      const done = summary(); s = null; save();
      return done;
    },
    // where this session's schedule would put a friend: a start time that ends this phase when ours does
    link() {
      if (!s) return null;
      const full = plan(s.focus, s.brk, s.rounds), idx = full.length - s.phases.length + s.i;   // a joined session starts mid-plan
      let span = 0; for (let k = 0; k <= idx; k++) span += full[k].ms;
      return { start: Date.now() + this.state.left - span, focus: s.focus, brk: s.brk, rounds: s.rounds, task: s.task };
    },
    today() { return Math.round(store.get('focusLog', {})[day()] || 0); },
    streak() {
      const log = store.get('focusLog', {});
      let n = 0;
      for (let d = new Date(); log[day(d)] >= 1; d = new Date(d.getTime() - 864e5)) n++;
      return n;
    },
  };
}
