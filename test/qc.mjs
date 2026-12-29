// The full QC: 48 real-life checks on desktop, laptop, phone upright and sideways, a fast-forwarded focus
// session, share links, a friend joining. Usage: node test/qc.mjs <url> <tag>; screenshots go to OUT.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://127.0.0.1:4321/lofi/';
const TAG = process.argv[3] || 'local';
const OUT = '/tmp/lofi-qc-';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
const results = [], errs = [];
const ok = (name, pass, info = '') => { results.push({ name, pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? '  | ' + info : ''}`); };
const watch = (p, tag) => {
  p.on('pageerror', (e) => errs.push(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !t.includes('lofi-weather') && !/status of 404/.test(t)) errs.push(`${tag} console: ${t}`); if (/Content Security Policy/i.test(t)) errs.push(`${tag} CSP: ${t}`); });
  p.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('lofi-weather') && !r.url().includes('favicon')) errs.push(`${tag} ${r.status()} ${r.url()}`); });
};
async function open(vp, { touch = false, toured = true, url = BASE + '?muted', perms = [] } = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch, permissions: perms });
  // "toured" unless the run is about a first visit
  await ctx.addInitScript((t) => { try { if (t) localStorage.setItem('lofi:toured', 'true'); } catch {} }, toured);
  const p = await ctx.newPage(); watch(p, `${TAG}/${vp.width}`);
  // click like a person: the mouse travels to the button first (which also wakes faded controls)
  if (!touch) { const click = p.click.bind(p); p.click = async (sel, o) => { const h = await p.$(sel); const r = h && await h.boundingBox(); if (r) await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 3 }); await p.waitForTimeout(80); return click(sel, o); }; }
  await p.goto(url, { waitUntil: 'load' }); await p.waitForTimeout(2500);
  return { ctx, p };
}
const text = (p, s) => p.$eval(s, (e) => e.textContent.trim()).catch(() => null);
const visible = (p, s) => p.isVisible(s).catch(() => false);
const DESK = { width: 1440, height: 900 }, LAP = { width: 1280, height: 720 }, PHONE = { width: 390, height: 844 }, LAND = { width: 844, height: 390 };

// ---------- desktop ----------
{
  const { ctx, p } = await open(DESK, { perms: ['clipboard-read', 'clipboard-write'] });
  ok('desktop: loads, clock shows a time', /^\d{1,2}:\d{2}$/.test((await text(p, '#clockText')) || ''), await text(p, '#clockText'));
  ok('desktop: no day/weather line', (await text(p, '#meta')) === '' && !(await visible(p, '#meta')));
  ok('desktop: header has share, tour, timer, dice', (await Promise.all(['#shareBtn', '#tourTop', '#timerBtn', '#diceBtn', '#sound', '#toggle'].map((s) => visible(p, s)))).every(Boolean));
  const ov = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  ok('desktop: no sideways scroll', !ov);
  await p.screenshot({ path: OUT + `${TAG}-desk-first.png` });
  // play a tape
  await p.click('#play'); await p.waitForTimeout(3500);
  const t1 = await text(p, '#songTime'); await p.waitForTimeout(2000); const t2 = await text(p, '#songTime');
  ok('desktop: a song plays (time moves)', t1 && t2 && t1 !== t2, `${await text(p, '#songTitle')} ${t1} -> ${t2}`);
  const a = await text(p, '#songTitle'); await p.click('#next'); await p.waitForTimeout(2500); const b = await text(p, '#songTitle');
  ok('desktop: next changes the song', a !== b, `${a} -> ${b}`);
  await p.click('#prev'); await p.waitForTimeout(2000);
  ok('desktop: back returns', (await text(p, '#songTitle')) === a, await text(p, '#songTitle'));
  // songs panel, pick one
  await p.click('#deck'); await p.waitForTimeout(400);
  ok('desktop: song list opens', await visible(p, '#panel-songs'));
  const picks = await p.$$('#songList button'); if (picks.length > 3) { await picks[3].click(); await p.waitForTimeout(2500); }
  ok('desktop: picking a song from the list plays it', picks.length > 3 && (await p.$eval('#play', (e) => e.getAttribute('aria-pressed'))) === 'true', `${picks.length} songs, now ${await text(p, '#songTitle')}`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // calm
  await p.mouse.move(720, 500); await p.waitForTimeout(4300);
  const calm = await p.evaluate(() => document.body.classList.contains('calm'));
  await p.screenshot({ path: OUT + `${TAG}-desk-calm.png` });
  await p.mouse.move(740, 520); await p.waitForTimeout(600);
  ok('desktop: calm fades the buttons while music plays, a move brings them back', calm && !(await p.evaluate(() => document.body.classList.contains('calm'))));
  // share: one thing
  await p.mouse.move(700, 400);
  await p.click('#shareBtn'); await p.waitForTimeout(1500);
  const st = await text(p, '#shareTitle');
  ok('share: opens as "send this room", no tabs', (await visible(p, '#panel-share')) && /send this room/.test(st) && !(await p.$('#shareTabs')), st);
  ok('share: the card picture prints', await p.$eval('#sharePic', (e) => !!e.src && e.complete && e.naturalWidth > 0).catch(() => false));
  await p.screenshot({ path: OUT + `${TAG}-desk-share.png` });
  await p.click('#shareCopy'); await p.waitForTimeout(500);
  const link = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  ok('share: copy link gives a ?room= link', /\?room=/.test(link), link);
  const xh = await p.$eval('#shareX', (e) => e.href);
  ok('share: post on x link is set', /x\.com|twitter\.com/.test(xh));
  await p.keyboard.press('Escape');
  // the shared link opens the same room
  if (link) {
    const theme = await p.evaluate(() => document.documentElement.dataset.theme);
    const local = link.replace(/^https:\/\/www\.nikhilbhima\.com\/lofi/, BASE);
    const o = await open(DESK, { url: local + '&muted' });
    ok('share: the link opens the same time of day', (await o.p.evaluate(() => document.documentElement.dataset.theme)) === theme, `${theme} / ${local.slice(0, 90)}`);
    await o.ctx.close();
  }
  // timer: start, line under the clock, invite, stop
  await p.click('#timerBtn'); await p.waitForTimeout(400);
  ok('timer: panel opens from the button', await visible(p, '#panel-timer'));
  await p.fill('#taskIn', 'qc pass'); await p.click('#startBtn'); await p.waitForTimeout(1200);
  ok('timer: clock counts down and the line says the round', /^\d{1,2}:\d{2}$/.test(await text(p, '#clockText')) && /round 1|until/.test((await text(p, '#meta')) || ''), `${await text(p, '#clockText')} / ${await text(p, '#meta')}`);
  await p.screenshot({ path: OUT + `${TAG}-desk-timer.png` });
  await p.click('#timerBtn'); await p.waitForTimeout(400);
  await p.click('#inviteBtn'); await p.waitForTimeout(1200);
  ok('timer: "focus with friends" opens the invite', /focus with me/.test((await text(p, '#shareTitle')) || ''), await text(p, '#shareTitle'));
  await p.click('#shareCopy'); await p.waitForTimeout(400);
  const inv = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  ok('timer: the invite link has ?focus=', /[?&]focus=/.test(inv));
  if (inv) {
    const o = await open(DESK, { url: inv.replace(/^https:\/\/www\.nikhilbhima\.com\/lofi/, BASE) + '&muted' });
    ok('timer: a friend opening the invite sees "focus with them"', await visible(o.p, '#panel-join'), await text(o.p, '#joinTitle'));
    await o.ctx.close();
  }
  await p.keyboard.press('Escape');
  await p.click('#timerBtn'); await p.waitForTimeout(300); await p.click('#stopBtn'); await p.waitForTimeout(600); await p.keyboard.press('Escape');
  ok('timer: stop clears the line under the clock', (await text(p, '#meta')) === '', `"${await text(p, '#meta')}"`);
  // roll, switch, weather, sounds, info
  const before = await p.evaluate(() => document.documentElement.dataset.theme + '/' + document.querySelector('#songTitle').textContent);
  await p.click('#diceBtn'); await p.waitForTimeout(3500);
  ok('roll a room: something changes', before !== (await p.evaluate(() => document.documentElement.dataset.theme + '/' + document.querySelector('#songTitle').textContent)));
  const th0 = await p.evaluate(() => document.documentElement.dataset.theme);
  await p.click('#toggle'); await p.waitForTimeout(700);
  const mid = await p.evaluate(() => [document.documentElement.dataset.theme, document.querySelector('#clock').dataset.t, document.querySelector('#play').dataset.t]);
  ok('switch: the page turns at once (theme, clock, buttons)', mid.every((t) => t !== th0), mid.join(','));
  await p.waitForTimeout(2600);
  await p.click('#weatherBtn'); await p.waitForTimeout(300);
  const wx = await p.$$('#weathers button'); if (wx[3]) await wx[3].click(); await p.waitForTimeout(800);
  ok('weather: panel opens and a weather can be picked', wx.length === 5);
  await p.keyboard.press('Escape');
  await p.click('#mixBtn'); await p.waitForTimeout(300);
  const moods = await p.$$('#moods button'); if (moods[1]) await moods[1].click(); await p.waitForTimeout(500);
  ok('sounds: panel opens with moods and sounds', moods.length > 2 && (await p.$$('#sounds .tile')).length > 6);
  await p.keyboard.press('Escape');
  await p.click('#infoBtn'); await p.waitForTimeout(300);
  ok('info: opens, credits mention Departure Mono', await visible(p, '#panel-info') && /Departure Mono/.test(await text(p, '#panel-info')));
  await p.keyboard.press('Escape');
  // keys
  const k0 = await text(p, '#songTitle'); await p.keyboard.press('n'); await p.waitForTimeout(1500);
  ok('keys: n is next song', (await text(p, '#songTitle')) !== k0);
  await p.keyboard.press('t'); await p.waitForTimeout(300); const kt = await visible(p, '#panel-timer'); const typed = await p.inputValue('#taskIn'); await p.keyboard.press('Escape');
  ok('keys: t opens the timer without typing a t into the task box', kt && !/t$/.test(typed), `task "${typed}"`);
  await p.keyboard.press('s'); await p.waitForTimeout(300); const ks = await visible(p, '#panel-songs'); await p.keyboard.press('Escape');
  await p.waitForTimeout(300); const after = await visible(p, '#panel-songs');
  ok('keys: t opens timer, s opens songs, escape closes', kt && ks && !after, `t ${kt} s ${ks} open after escape ${after} focus ${await p.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName))}`);
  await p.keyboard.press(' '); await p.waitForTimeout(500);
  ok('keys: space pauses', (await p.$eval('#play', (e) => e.getAttribute('aria-pressed'))) === 'false');
  // tour from the corner
  await p.click('#tourTop'); await p.waitForTimeout(700);
  let steps = 0; while (steps < 20 && await visible(p, '.tour-next')) { await p.click('.tour-next'); await p.waitForTimeout(450); steps++; }
  ok('tour: runs from the corner link to the end', steps >= 6 && !(await visible(p, '.tour-pop')), `${steps} steps`);
  await ctx.close();
}
// first visit: tour link blinks, nothing broken
{
  const { ctx, p } = await open(LAP, { toured: false });
  await p.waitForTimeout(1200);
  ok('first visit: the tour link nudges', await p.$eval('#tourTop', (e) => e.classList.contains('nudge')));
  ok('laptop 1280x720: whole room and controls fit', await p.evaluate(() => { const r = document.querySelector('.below').getBoundingClientRect(); return r.bottom <= innerHeight; }));
  await p.screenshot({ path: OUT + `${TAG}-laptop.png` });
  await ctx.close();
}
// a whole focus session, fast-forwarded: the focus card opens by itself
{
  const ctx = await browser.newContext({ viewport: DESK });
  await ctx.addInitScript(() => { try { localStorage.setItem('lofi:toured', 'true'); localStorage.setItem('lofi:focusRounds', '1'); } catch {} });
  const p = await ctx.newPage(); watch(p, `${TAG}/session`);
  await p.clock.install();
  await p.goto(BASE + '?muted', { waitUntil: 'load' }); await p.clock.runFor(3000);
  await p.click('#timerBtn'); await p.clock.runFor(400);
  const one = await p.$$('#roundChips button'); if (one[0]) await one[0].click();
  await p.click('#startBtn'); await p.clock.runFor(1000);
  await p.clock.fastForward('26:00');
  await p.clock.runFor(2000);
  const t = await text(p, '#shareTitle');
  ok('session: when it ends, "session done" opens with the focus card', (await visible(p, '#panel-share')) && /session done/.test(t || ''), `${t} ${await text(p, '#shareSmall')}`);
  await p.screenshot({ path: OUT + `${TAG}-session-done.png` });
  await ctx.close();
}
// ---------- phone ----------
for (const [name, vp] of [['phone', PHONE], ['phone-land', LAND]]) {
  const { ctx, p } = await open(vp, { touch: true });
  const ov = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  ok(`${name}: no sideways page scroll`, !ov);
  await p.screenshot({ path: OUT + `${TAG}-${name}.png` });
  if (name === 'phone') {
    ok('phone: header, player and icons all on screen', await p.evaluate(() => ['.above', '.player', '.tools'].every((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1; })));
    const whole = await p.$eval('#stage', (e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), scrolls: e.scrollWidth > e.clientWidth + 1 }; });
    ok('phone: the whole picture shows, edge to edge, no swiping', !whole.scrolls && whole.w >= 389 && Math.abs(whole.w / whole.h - 3) < 0.05, JSON.stringify(whole));
    ok('phone: a first visit opens at night', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'night');
    await p.tap('#play'); await p.waitForTimeout(3500);
    const a = await text(p, '#songTime'); await p.waitForTimeout(1500);
    ok('phone: a song plays after a tap', a !== (await text(p, '#songTime')));
    await p.waitForTimeout(4500);
    ok('phone: nothing fades (no mouse)', !(await p.evaluate(() => document.body.classList.contains('calm'))));
    for (const [btn, panel] of [['#timerBtn', '#panel-timer'], ['#shareBtn', '#panel-share'], ['#deck', '#panel-songs'], ['#mixBtn', '#panel-mix'], ['#weatherBtn', '#panel-weather'], ['#infoBtn', '#panel-info']]) {
      await p.tap(btn); await p.waitForTimeout(700);
      const fits = await p.$eval(panel, (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.top >= 0; });
      ok(`phone: ${panel.slice(7)} panel opens as a sheet that fits`, fits);
      if (panel === '#panel-share') await p.screenshot({ path: OUT + `${TAG}-phone-share.png` });
      if (panel === '#panel-timer') await p.screenshot({ path: OUT + `${TAG}-phone-timer.png` });
      await p.tap('.time', { position: { x: 5, y: 5 } }).catch(() => {}); await p.keyboard.press('Escape').catch(() => {}); await p.waitForTimeout(300);
    }
    await p.tap('#diceBtn'); await p.waitForTimeout(3000);
    await p.tap('#toggle'); await p.waitForTimeout(3200);
    await p.screenshot({ path: OUT + `${TAG}-phone-after.png` });
    await p.tap('#tourTop'); await p.waitForTimeout(800);
    let steps = 0; while (steps < 20 && await visible(p, '.tour-next')) { await p.tap('.tour-next'); await p.waitForTimeout(600); steps++; }
    ok('phone: tour runs to the end', steps >= 6, `${steps} steps`);
  }
  await ctx.close();
}
console.log('\nerrors:', errs.length ? errs : 'none');
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed`);
await browser.close();
