// ラグ: 楕円（2D の絵は斜めから見た形なので、奥行きを足す）。ふちは濃いピンク、白い輪とまん中の白、両はしに房。
// 押し出しでは 20×9 の細いピンクの葉っぱ・くちびるに見えた
import { paint, SHOP_HEX, type Built, type Dims } from "./lib";

export default function rug(dims: Dims): Built {
  const { w: W, d: D } = dims;
  const { v, c, pal } = paint(dims, { p: SHOP_HEX.p, edge: "#c93a7e", w: SHOP_HEX.w, fringe: "#fff4dc" });
  const cx = (W - 1) / 2,
    cy = (D - 1) / 2,
    rx = (W - 5) / 2,
    ry = (D - 1) / 2;
  for (let y = 0; y < D; y++)
    for (let x = 0; x < W; x++) {
      const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (e > 1) continue;
      v.set(x, y, 0, c[e > 0.78 ? "edge" : (e > 0.42 && e < 0.62) || e < 0.1 ? "w" : "p"]);
    }
  for (const x of [0, 1, W - 2, W - 1]) for (let y = cy - 3; y <= cy + 3; y += 2) v.set(x, y, 0, c.fringe);
  return [v, pal];
}
