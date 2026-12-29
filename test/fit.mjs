// Fits on every screen shape: header, room and player inside the window, nothing overlapping, the song title
// never squeezed under 100px. Usage: node test/fit.mjs [url]  (default: http://127.0.0.1:4321/lofi/)
import { chromium } from 'playwright-core';
const U = process.argv[2] || 'http://127.0.0.1:4321/lofi/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
// real phones on their side: the browser bar eats some height, so these are the visible areas
for (const [name, vp, mobile] of [['iphone-15', { width: 852, height: 393 }, 1], ['iphone-se', { width: 667, height: 375 }, 1], ['android', { width: 800, height: 360 }, 1], ['iphone-15-bar', { width: 852, height: 340 }, 1], ['iphone-pro-max', { width: 932, height: 430 }, 1], ['desk', { width: 1440, height: 900 }, 0], ['laptop', { width: 1280, height: 720 }, 0], ['short-window', { width: 1280, height: 560 }, 0], ['phone-upright', { width: 390, height: 844 }, 1], ['ipad-upright', { width: 820, height: 1180 }, 1], ['tablet-upright', { width: 768, height: 1024 }, 1], ['ipad-sideways', { width: 1180, height: 820 }, 1]]) {
  const c = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: !!mobile, hasTouch: !!mobile });
  await c.addInitScript(() => { try { localStorage.setItem('lofi:toured', 'true'); } catch {} });
  const p = await c.newPage();
  await p.goto(U + '?muted', { waitUntil: 'load' }); await p.waitForTimeout(3000);
  const m = await p.evaluate(() => {
    const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
    const over = (a, b) => { const x = document.querySelector(a).getBoundingClientRect(), y = document.querySelector(b).getBoundingClientRect(); return x.right > y.left + 1 && x.left < y.right - 1 && x.bottom > y.top + 1 && x.top < y.bottom - 1; };
    const sw = document.querySelector('.stage').getBoundingClientRect().width;
    return { above: box('.above'), stage: box('.stage'), below: box('.below'), h: innerHeight, roomW: Math.round(sw), songW: Math.round(document.querySelector('.now').getBoundingClientRect().width), clash: over('.player', '.tools') || over('.time', '.actions') || over('.actions', '.controls'), sideways: document.documentElement.scrollWidth > innerWidth + 1 };
  });
  const cut = m.above[0] < 0 || m.below[1] > m.h || m.clash || m.sideways || m.songW < 100;
  console.log(name, `${vp.width}x${vp.height}`, cut ? 'CUT OFF' : 'fits', JSON.stringify(m));
  await p.screenshot({ path: `/tmp/lofi-fit-${name}.png` });
  await c.close();
}
await browser.close();
