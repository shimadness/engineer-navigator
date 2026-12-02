// ざぶとん: 正方形でふっくら（上の面をひとまわり小さく）、ふちの線、まん中の綴じ（＋）とそこから四隅へのしわ、四隅の房。
// 2D の絵（赤に橙の点）と同じ色。押し出しでは床の赤い小さなかたまりにしか見えなかった
import { paint, SHOP_HEX, type Built, type Dims } from "./lib";

export default function zabuton(dims: Dims): Built {
  const { w: W, h: H } = dims;
  const N = W - 2, // 房を除いた本体（奇数: まん中のボクセルがある）
    O = 1,
    c0 = O + (N - 1) / 2;
  const { v, c, pal } = paint(dims, { top: SHOP_HEX.r, side: "#b82f3c", pipe: "#8a2232", tassel: SHOP_HEX.o, crease: "#c93a44" });
  // 角を 1 つ落とす（n × n の中の x, y）
  const cut = (x: number, y: number, n: number) => Math.min(x, n - 1 - x) + Math.min(y, n - 1 - y) < 1;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (cut(x, y, N)) continue;
      const edge = x === 0 || y === 0 || x === N - 1 || y === N - 1;
      for (let z = 0; z < H - 2; z++) v.set(x + O, y + O, z, c.side);
      v.set(x + O, y + O, H - 2, edge ? c.pipe : c.top);
      if (x >= 1 && y >= 1 && x <= N - 2 && y <= N - 2 && !cut(x - 1, y - 1, N - 2)) v.set(x + O, y + O, H - 1, c.top);
    }
  // 綴じ（2×2 以下だと描くときの角の丸めで消えるので ＋ の形）
  for (const [dx, dy] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    v.set(c0 + dx, c0 + dy, H - 1, c.tassel);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const r of [2, 3]) v.set(c0 + sx * r, c0 + sy * r, H - 1, c.crease);
  for (const [x, y, ox, oy] of [
    [O, O, -1, -1],
    [O + N - 1, O, 1, -1],
    [O, O + N - 1, -1, 1],
    [O + N - 1, O + N - 1, 1, 1],
  ]) {
    v.set(x, y, H - 2, c.tassel);
    v.set(x + ox, y + oy, 0, c.tassel);
  }
  return [v, pal];
}
