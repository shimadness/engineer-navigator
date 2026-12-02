// ソファ: 白い座面のクッション 2 つを、赤い背もたれ（上は丸く）とひじかけが囲む。紺の脚。
// 押し出しでは、斜めから赤い箱に白い三角が乗った形（再生ボタン）に見えた。座る高さ（spotPose の h × 0.42 = 5）は座面の上
import { paint, SHOP_HEX, type Built, type Dims } from "./lib";

export default function sofa(dims: Dims): Built {
  const { w: W, d: D, h: H } = dims;
  const { v, c, pal } = paint(dims, { r: SHOP_HEX.r, base: "#c23a44", w: "#fff4e6", seam: "#b8323c", k: SHOP_HEX.k });
  const mid = (W - 1) / 2;
  for (const [x, y] of [
    [1, 1],
    [W - 3, 1],
    [1, D - 3],
    [W - 3, D - 3],
  ])
    v.box(x, y, 0, x + 1, y + 1, 0, c.k);
  v.box(0, 0, 1, W - 1, D - 1, 3, c.base);
  v.box(0, 0, 4, W - 1, 2, H - 2, c.r);
  v.box(1, 0, H - 1, W - 2, 1, H - 1, c.r);
  for (const x0 of [0, W - 3]) {
    v.box(x0, 0, 4, x0 + 2, D - 1, 7, c.r);
    v.box(x0, 0, 8, x0 + 2, D - 2, 8, c.r);
  }
  v.box(3, 3, 4, W - 4, D - 1, 5, c.w);
  for (let y = 3; y < D; y++) v.box(mid, y, 4, mid, y, 5, c.seam);
  return [v, pal];
}
