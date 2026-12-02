// 絵から押し出さず、形をじかに組む家具（scripts/gen-furniture-vox.ts が使う）の共通の部品。
// 1 家具 1 ファイル（scripts/furniture-shapes/<家具の id>.ts）。default で形を返す関数を出す。
// 外寸は家具の定義（src/lib/shop/content.ts の vox3d）に書く。おすすめ配置の見積もりも同じ値を使う。
// ファイルを消せば、その家具は今までどおり絵から押し出す形に戻る（家具ごとに外せる）。

import { Vox, type Palette } from "../../src/lib/stack";

/** 色（shop-sprite.tsx の色表。CSS 変数は既定の色で焼く） */
export const SHOP_HEX: Record<string, string> = {
  k: "#12235f",
  w: "#ffffff",
  y: "#ffd84d",
  g: "#2e9e4f",
  n: "#b08050",
  r: "#e5484d",
  b: "#004aad",
  s: "#bfe0f8",
  p: "#f24e9c",
  o: "#e8a013",
  d: "#7d5a33",
  e: "#efe8d4",
  m: "#8a8a99",
  t: "#b8d489",
};

export type Dims = { w: number; d: number; h: number };
export type Built = [Vox, Palette];
export type Shape = (dims: Dims) => Built;

/** 下ごしらえ: 外寸の空の箱と、色の名前 → パレットの番号 */
export function paint({ w, d, h }: Dims, hex: Record<string, string>) {
  const pal: Palette = [null];
  const c: Record<string, number> = {};
  for (const [k, v] of Object.entries(hex)) {
    c[k] = pal.length;
    pal.push(v);
  }
  return { v: new Vox(w, d, h), c, pal };
}
