// 4 方向の絵から .vox を削り出す。絵は scripts/four-view/pets.ts、削り方は src/lib/stack/carve.ts。
//   npx tsx scripts/gen-four-view-vox.ts --out <dir>   → 見比べ用（public/ の .vox は変えない）
//   npx tsx scripts/gen-four-view-vox.ts --apply       → pets.ts の use の版を public/pets/<id>/model.vox に書く
// --out でできるもの:
//   <dir>/carve/<id>.vox  … 4 枚の絵が覆う所だけ残したもの
//   <dir>/round/<id>.vox  … さらに段ごとに楕円で丸く削ったもの（丸いキャラだけ）
//   <dir>/views/<id>.png  … 描いた 4 枚（正面・横・うしろ・上）。views.png は全員分
// 8 方向で比べる: npx tsx scripts/gen-8dir-sheet.ts pets --only <id,…> --with 削り出し=<dir>/carve --with 丸く=<dir>/round --out <dir>/sheet

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { decodePng, encodePng } from "./lib/png";
import { carveFourViews, packRgba, pixelsToCharMap, writeVox, type RGB } from "../src/lib/stack";
import { PET_VIEWS } from "./four-view/pets";
import { petVoxSrc } from "../src/lib/stack/assets";

const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const OUT = path.resolve(
  args[args.indexOf("--out") + 1] && args.includes("--out") ? args[args.indexOf("--out") + 1] : path.join(tmpdir(), "four-view"),
);
for (const d of ["carve", "round", "views"]) mkdirSync(path.join(OUT, d), { recursive: true });

/** 絵を並べた PNG（1 ドット = S px、絵のあいだは 2 ドット空ける） */
function viewsPng(list: string[][], colors: Record<string, RGB>, S = 12) {
  const gap = 2,
    W = list.reduce((a, r) => a + r[0].length + gap, gap),
    H = Math.max(...list.map((r) => r.length)) + gap * 2;
  const px = new Uint32Array(W * S * H * S).fill(packRgba([236, 234, 227]));
  let ox = gap;
  for (const rows of list) {
    rows.forEach((s, r) =>
      [...s].forEach((ch, c) => {
        if (ch === ".") return;
        const col = packRgba(colors[ch] ?? [255, 0, 255]);
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px[((gap + r) * S + y) * W * S + (ox + c) * S + x] = col;
      }),
    );
    ox += rows[0].length + gap;
  }
  return { png: encodePng(px, W * S, H * S), px, w: W * S, h: H * S };
}

const all: { px: Uint32Array; w: number; h: number }[] = [];
for (const p of PET_VIEWS) {
  const { px, w, h } = decodePng(readFileSync(path.join(ROOT, "public/pets", p.id, "normal.png")));
  const img = pixelsToCharMap(px, w, h);
  const colors = { ...img.colors, ...p.extra };
  const views = { front: img.rows, back: p.back, side: p.side, sideL: p.sideL, top: p.top };
  for (const round of p.round ? [false, true] : [false]) {
    const { vox, palette } = carveFourViews(views, {
      colors,
      round,
      eyeLight: p.eyeLight,
      texture: process.env.TEXTURE === "1",
    });
    const f = path.join(OUT, round ? "round" : "carve", `${p.id}.vox`);
    writeFileSync(f, writeVox(vox, palette));
    console.log(`${path.relative(OUT, f)}  ${vox.w}×${vox.d}×${vox.h}・${vox.count()} ボクセル`);
    if (APPLY && p.use === (round ? "round" : "carve")) {
      writeFileSync(path.join(ROOT, "public", petVoxSrc(p.id)), writeVox(vox, palette));
      console.log(`  → public${petVoxSrc(p.id)}`);
    }
  }
  const sheet = viewsPng([img.rows, p.side, ...(p.sideL ? [p.sideL] : []), p.back, p.top], colors);
  writeFileSync(path.join(OUT, "views", `${p.id}.png`), sheet.png);
  all.push(sheet);
}
// 全員分を縦に
const W = Math.max(...all.map((a) => a.w)),
  H = all.reduce((a, b) => a + b.h, 0);
const px = new Uint32Array(W * H).fill(packRgba([236, 234, 227]));
let oy = 0;
for (const a of all) {
  for (let y = 0; y < a.h; y++) px.set(a.px.subarray(y * a.w, (y + 1) * a.w), (oy + y) * W);
  oy += a.h;
}
writeFileSync(path.join(OUT, "views.png"), encodePng(px, W, H));
console.log(`views → ${path.join(OUT, "views.png")}`);
