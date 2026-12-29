// The cat looks out of the window, away from us, but the art gave it a tall dark eye slit on the side of
// its face, which reads as a smudge at screen size. Paint it over with the fur on either side of it.
import { makeCanvas } from './util.js';

const AREA = { x: 1290, y: 426, w: 18, h: 24 };          // around the slit in every version of the room

export function patchEye(img) {
  const c = makeCanvas(img.naturalWidth || img.width, img.naturalHeight || img.height), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(AREA.x, AREA.y, AREA.w, AREA.h), px = d.data;
  const at = (x, y) => (y * AREA.w + x) * 4;
  const lum = (x, y) => { const i = at(x, y); return 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; };
  // the slit: per row, a short run of dark pixels (wider runs are the window behind the head)
  let rows = 0;
  for (let y = 0; y < AREA.h; y++) {
    let x0 = -1, x1 = -1;
    for (let x = 3; x < AREA.w - 3; x++) if (lum(x, y) < 90) { if (x0 < 0) x0 = x; x1 = x; }
    if (x0 < 0 || x1 - x0 > 4) continue;
    rows++;
    // each row blends from the fur left of the slit to the fur right of it, a pixel wider each side
    const a = at(x0 - 2, y), b = at(x1 + 2, y), n = x1 - x0 + 4;
    for (let x = x0 - 1; x <= x1 + 1; x++) {
      const u = (x - (x0 - 2)) / n, i = at(x, y);
      for (let k = 0; k < 3; k++) px[i + k] = px[a + k] * (1 - u) + px[b + k] * u;
    }
  }
  if (rows) g.putImageData(d, AREA.x, AREA.y);
  return c;
}
