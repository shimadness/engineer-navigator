// かけじく: つり紐（三角）と上の棒、くすんだ緑の表装に生成りの本紙、絵は赤い日と青い山。下の軸は両はしが出る。
// 押し出しでは紺のふちの細い板（鏡や扉）に見えた
import { paint, SHOP_HEX, type Built, type Dims } from "./lib";

export default function kakejiku(dims: Dims): Built {
  const { w: W, h: H } = dims;
  const { v, c, pal } = paint(dims, { n: SHOP_HEX.n, d: SHOP_HEX.d, e: "#f6eed8", frame: "#7f9468", k: SHOP_HEX.k, r: SHOP_HEX.r, b: SHOP_HEX.b });
  const mid = (W - 1) / 2;
  v.set(mid, 0, H - 1, c.k);
  v.set(mid - 1, 0, H - 2, c.k);
  v.set(mid + 1, 0, H - 2, c.k);
  v.box(1, 0, H - 3, W - 2, 0, H - 3, c.n);
  v.box(1, 0, 2, W - 2, 0, H - 4, c.frame);
  v.box(2, 0, 3, W - 3, 0, H - 5, c.e);
  for (const [dx, dz] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    v.set(mid + dx, 0, 9 + dz, c.r);
  for (let i = 0; i < 3; i++) v.box(2 + i, 0, 4 + i, W - 3 - i, 0, 4 + i, c.b);
  v.box(0, 0, 0, W - 1, 0, 1, c.d);
  v.box(1, 0, 0, W - 2, 0, 1, c.n);
  return [v, pal];
}
