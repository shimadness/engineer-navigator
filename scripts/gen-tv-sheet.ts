// テレビの番組の一覧（docs/design/tv-programs-sheet.png）を作る。
//   npx tsx scripts/gen-tv-sheet.ts [出力先.png]
// 1 行 = 1 番組。左から、ループのコマを間引いて 8 コマ、右端に 3D のテレビに貼った絵（正面・ななめ）。
// 番組の中身は src/lib/home/tv-programs.ts、テレビへの貼り方は src/lib/home/furniture-gimmick.ts。

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { encodePng } from "./lib/png";
import { bake, parseVox, renderStack, hexToRgb, packRgba, type Frame } from "../src/lib/stack";
import { TV_PROGRAMS, TV_COLORS, SCREEN_W, SCREEN_H } from "../src/lib/home/tv-programs";
import { TV_SCREENS, paintScreen } from "../src/lib/home/furniture-gimmick";

const ROOT = path.resolve(__dirname, "..");
const out = process.argv[2] ?? path.join(ROOT, "docs/design/tv-programs-sheet.png");

const S = 6; // 番組のコマの拡大率
const T = 4; // 3D のテレビの拡大率
const GAP = 6;
const PER_ROW = 8;
const BG = packRgba(hexToRgb("#f4f1e8"));
const INK = packRgba(hexToRgb("#12235f"));
const PACK = Object.fromEntries(Object.entries(TV_COLORS).map(([k, v]) => [k, packRgba(hexToRgb(v))]));

const { vox, palette } = parseVox(readFileSync(path.join(ROOT, "public/stack/furniture/tv.vox")));
const tv = bake(vox, palette);
const spec = TV_SCREENS.tv;

const cellW = SCREEN_W * S,
  cellH = SCREEN_H * S;
const tvFrames = TV_PROGRAMS.map((p) => {
  const rows = p.draw(Math.floor(p.frames / 2));
  const px = new Uint32Array(spec.w * spec.h);
  for (let j = 0; j < spec.h; j++) for (let i = 0; i < spec.w; i++) px[i + j * spec.w] = PACK[rows[j][i]];
  const st = paintScreen(tv, spec, px)!;
  return [0, 1].map((dir) => renderStack(st, { dir, pitch: 0.55 }));
});
const tvW = Math.max(...tvFrames.flat().map((f) => f.w)) * T,
  tvH = Math.max(...tvFrames.flat().map((f) => f.h)) * T;
const rowH = Math.max(cellH, tvH) + GAP;
const W = GAP + PER_ROW * (cellW + GAP) + 2 * (tvW + GAP),
  H = GAP + TV_PROGRAMS.length * rowH;
const img = new Uint32Array(W * H).fill(BG);

const put = (x: number, y: number, c: number) => {
  if (x >= 0 && y >= 0 && x < W && y < H) img[x + y * W] = c;
};
const blitFrame = (f: Frame, x0: number, y0: number, k: number) => {
  for (let y = 0; y < f.h; y++)
    for (let x = 0; x < f.w; x++) {
      const c = f.px[x + y * f.w];
      if (!(c >>> 24)) continue;
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) put(x0 + x * k + dx, y0 + y * k + dy, c);
    }
};

TV_PROGRAMS.forEach((p, r) => {
  const y0 = GAP + r * rowH;
  for (let c = 0; c < PER_ROW; c++) {
    const f = Math.floor((c * p.frames) / PER_ROW);
    const rows = p.draw(f);
    const x0 = GAP + c * (cellW + GAP);
    for (let j = -1; j <= cellH; j++) for (let i = -1; i <= cellW; i++) put(x0 + i, y0 + j, INK);
    for (let j = 0; j < SCREEN_H; j++)
      for (let i = 0; i < SCREEN_W; i++)
        for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) put(x0 + i * S + dx, y0 + j * S + dy, PACK[rows[j][i]]);
  }
  tvFrames[r].forEach((f, k) => blitFrame(f, GAP + PER_ROW * (cellW + GAP) + k * (tvW + GAP), y0 + Math.round((rowH - GAP - f.h * T) / 2), T));
});

writeFileSync(out, encodePng(img, W, H));
console.log(`tv programs: ${TV_PROGRAMS.map((p) => p.id).join(", ")} → ${out}`);
