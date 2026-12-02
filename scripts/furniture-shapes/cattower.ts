// キャットタワー: 土台・中の台・いちばん上の台（角を落とした板）を、縄を巻いた柱（2 色のしま）で支える。上の台からボールがぶら下がる。
// いちばん上の台はまん中（ペットは spotPose の "top" で家具のまん中のてっぺんに乗る）。押し出しでは茶色のこぶの山に見えた
import { paint, SHOP_HEX, type Built, type Dims } from "./lib";

export default function cattower(dims: Dims): Built {
  const { w: W, d: D, h: H } = dims;
  const { v, c, pal } = paint(dims, { n: SHOP_HEX.n, top: "#c99566", rope: "#e2c48c", rope2: "#c9a568", k: SHOP_HEX.k, ball: SHOP_HEX.p });
  const plate = (x0: number, y0: number, x1: number, y1: number, z: number) => {
    v.box(x0, y0, z, x1, y1, z, c.n);
    v.box(x0, y0, z + 1, x1, y1, z + 1, c.top);
    for (const [x, y] of [
      [x0, y0],
      [x1, y0],
      [x0, y1],
      [x1, y1],
    ])
      v.box(x, y, z, x, y, z + 1, 0);
  };
  const post = (x0: number, y0: number, z0: number, z1: number) => {
    for (let z = z0; z <= z1; z++) v.box(x0, y0, z, x0 + 1, y0 + 1, z, z % 2 ? c.rope : c.rope2);
  };
  plate(0, 0, W - 1, D - 1, 0);
  post(5, 4, 2, H - 3);
  post(1, 6, 2, 7);
  plate(0, 4, 5, D - 1, 8);
  plate(2, 1, W - 3, D - 3, H - 2);
  for (let z = 12; z <= H - 3; z++) v.set(10, 5, z, c.k);
  v.box(9, 5, 10, 10, 5, 11, c.ball);
  return [v, pal];
}
