// ハンモック: 木の台（床の梁・両はしの足と柱）に、白と緑のしまの布をつり紐でかけ、まん中へたるませる。
// 布のいちばん低い所は z = 7（ペットは spotPose の "sleep" で h × 0.6 ≒ 8 に寝る）。押し出しでは柱 2 本と白い何かに見えた
import { paint, SHOP_HEX, type Built, type Dims } from "./lib";

export default function hammock(dims: Dims): Built {
  const { w: W, d: D, h: H } = dims;
  const { v, c, pal } = paint(dims, { n: SHOP_HEX.n, d: SHOP_HEX.d, w: SHOP_HEX.w, g: SHOP_HEX.g, k: SHOP_HEX.k });
  const cy = (D - 1) / 2;
  v.box(1, cy, 0, W - 2, cy, 0, c.d);
  for (const x of [1, W - 2]) {
    v.box(x, 0, 0, x, D - 1, 0, c.d);
    v.box(x, cy, 1, x, cy, H - 1, c.n);
  }
  const x0 = 4,
    x1 = W - 5,
    top = 11,
    low = 7;
  for (let x = x0; x <= x1; x++) {
    const t = (x - (W - 1) / 2) / ((x1 - x0) / 2);
    const z = Math.round(low + (top - low) * t * t);
    const half = Math.abs(t) > 0.85 ? 1 : 3;
    for (let y = cy - half; y <= cy + half; y++) {
      const off = Math.abs(y - cy);
      v.set(x, y, z + (off === half && half > 1 ? 1 : 0), off === 2 ? c.g : c.w);
    }
  }
  for (const [xa, xb] of [
    [2, x0 - 1],
    [W - 3, x1 + 1],
  ]) {
    const n = Math.abs(xb - xa);
    for (let i = 0; i <= n; i++) v.set(xa + Math.sign(xb - xa) * i, cy, H - 2 - Math.round(i / n), c.k);
  }
  return [v, pal];
}
