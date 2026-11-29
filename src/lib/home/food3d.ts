// 箱庭（3D）のごはん: もりつけたお皿をボクセルで起こす（純ロジック）。.vox のファイルは持たず、
// 描画部品（StageScene）が "gen:food:..." の src を見て、room3d.ts の genVox 経由でここを呼ぶ。
//
//   gen:food:<ごはんのid>:<食べた量 0〜3>:<おぜん 0|1>
//
// - ごはん: 2D と同じ絵（src/lib/pets/food-art.ts）を、キャラと同じ「ふっくら押し出し」で起こす（線は描画側が引く）
// - お皿: 白い楕円の板と、ピンクのふち。ごはんは 1 段沈めて「お皿の中に入っている」ように
// - 食べた量: 2D と同じく右から 3 分の 1 ずつ削る
// - おぜん（いっしょに いただきます）: お皿の下に低い台

import { charMapToVox } from "@/lib/stack/charmap";
import { Vox, type Palette } from "@/lib/stack/vox";
import { FOOD_ART, FOOD_HEX } from "@/lib/pets/food-art";

// 色の番号: 1 お皿・2 ふち・3 おぜん・4 線（4〜7 は顔の塗りの番号なので、ごはんの色は 8 から）
const PLATE = 1,
  RIM = 2,
  TABLE = 3;

export const foodSrc = (foodId: string, eaten: number, table: boolean) =>
  `gen:food:${foodId}:${Math.max(0, Math.min(3, Math.round(eaten * 3)))}:${table ? 1 : 0}`;

export function foodVox(foodId: string, bites: number, table: boolean): [Vox, Palette] {
  const pal: Palette = [null, "#ffffff", "#f24e9c", "#b98a5a", "#12235f", null, null, null];
  const colors: Record<string, number> = {};
  for (const [ch, hex] of Object.entries(FOOD_HEX)) {
    colors[ch] = pal.length;
    pal.push(hex);
  }
  const rows = FOOD_ART[foodId];
  const food = rows ? charMapToVox(rows, { colors, outline: "k", maxHalf: 3 }) : null;

  const PW = 17,
    PD = 13;
  const base = table ? 3 : 0;
  const W = table ? 23 : PW,
    D = table ? 17 : PD;
  const H = base + 2 + (food?.h ?? 0);
  const v = new Vox(W, D, H);
  const cx = (W - 1) / 2,
    cy = (D - 1) / 2;
  if (table) v.box(0, 0, 0, W - 1, D - 1, base - 1, TABLE);
  // お皿（楕円の板 + ふち）
  for (let y = 0; y < D; y++)
    for (let x = 0; x < W; x++) {
      const e = ((x - cx) / (PW / 2)) ** 2 + ((y - cy) / (PD / 2)) ** 2;
      if (e > 1) continue;
      v.set(x, y, base, PLATE);
      if (e > 0.62) v.set(x, y, base + 1, e > 0.8 ? PLATE : RIM);
    }
  if (food) {
    // 食べた分は右から削る（2D の clipPath と同じ向き）
    const keepW = Math.round(food.w * (1 - Math.max(0, Math.min(3, bites)) / 3));
    const ox = Math.round(cx - (food.w - 1) / 2),
      oy = Math.round(cy - (food.d - 1) / 2);
    for (let z = 0; z < food.h; z++)
      for (let y = 0; y < food.d; y++)
        for (let x = 0; x < keepW; x++) {
          const c = food.get(x, y, z);
          if (c) v.set(ox + x, oy + y, base + 1 + z, c, food.f[food.idx(x, y, z)]);
        }
  }
  return [v, pal];
}
