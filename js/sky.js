// Where the sun and moon are, without asking anyone for their location.
// Formulas follow SunCalc (Vladimir Agafonkin, BSD-2), which follows "Astronomical Algorithms" (Meeus).
import { TZ } from './tz.js';

const rad = Math.PI / 180, dayMs = 864e5, J1970 = 2440588, J2000 = 2451545, e = rad * 23.4397;
const toDays = (date) => date.valueOf() / dayMs - 0.5 + J1970 - J2000;
const decl = (l, b) => Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
const rasc = (l, b) => Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));

function sunCoords(d) {
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + Math.PI;
  return { dec: decl(L, 0), ra: rasc(L, 0) };
}
function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.22935 * d);
  const l = L + rad * 6.289 * Math.sin(M), b = rad * 5.128 * Math.sin(F);
  return { ra: rasc(l, b), dec: decl(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

// degrees above the horizon
export function sunAltitude(date, lat, lon) {
  const d = toDays(date), c = sunCoords(d), phi = rad * lat;
  const H = rad * (280.16 + 360.9856235 * d) + rad * lon - c.ra;
  return Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H)) / rad;
}

// fraction lit (0..1) and phase (0 new, .25 first quarter, .5 full, .75 last quarter)
export function moonPhase(date) {
  const d = toDays(date), s = sunCoords(d), m = moonCoords(d), sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra),
    Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  return { fraction: (1 + Math.cos(inc)) / 2, phase: 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / Math.PI };
}

// a rough position from the time zone (its main city); good to about half an hour of sunset
export function guessPlace() {
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {}
  if (TZ[tz]) return { lat: TZ[tz][0], lon: TZ[tz][1], tz };
  return { lat: 30, lon: -new Date().getTimezoneOffset() / 4, tz };
}

// day once the sun is less than 3 degrees below the horizon, which is about when the sky looks light
export const DAY_ALT = -3;
export const isDayAt = (date, place) => sunAltitude(date, place.lat, place.lon) > DAY_ALT;

// when the sky next flips between day and night (searched minute by minute, so it also works near the poles)
export function nextFlip(from, place, limitHours = 30) {
  const day = isDayAt(from, place);
  let lo = from.valueOf(), step = 10 * 60e3;
  for (let t = lo + step; t < lo + limitHours * 3600e3; t += step) {
    if (isDayAt(new Date(t), place) !== day) {
      let a = t - step, b = t;
      while (b - a > 30e3) { const m = (a + b) / 2; if (isDayAt(new Date(m), place) !== day) b = m; else a = m; }
      return new Date(b);
    }
  }
  return null;
}
