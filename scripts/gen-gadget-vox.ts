// デスクのガジェット（public/dungeon/gad-*.png・16 ドットの正面の絵）から、デスクの箱庭の 3D（.vox）を起こす。
//   npx tsx scripts/gen-gadget-vox.ts          → まだ .vox が無いガジェットだけ起こし、一覧 docs/design/gadgets-3d-sheet.png を作り直す
//   npx tsx scripts/gen-gadget-vox.ts --force  → 全部起こし直す（MagicaVoxel の手直しが上書きされるので注意）
// 置き場所: public/stack/gadget/<sprite>.vox（src/lib/home/desk3d.ts の gadgetVoxSrc）。一度作ったあとは .vox が原本。
// 机そのものは .vox を持たず、src/lib/home/room3d.ts がその場で起こす（gen:desk）。方針: docs/design/myhome-3d-plan.md
//
// 起こし方（ガジェットの形ごと）:
// - 大きさ: DESKTOP.sav の表示幅（gadgetWidth・シーン幅の %）に、家具と同じ倍率（× 1.6 × 0.8）をかけたボクセル数
// - FLAT（キーボード・パンチカード）: 絵を机に寝かせる（上から見た絵なので）
// - MAT（デスクマット）: 薄い板
// - THIN（モニタ・ネオンサイン・モニターアーム）: 奥行きの薄い板
// - ROUND（マウス・ヘッドホン・マイク・バランスボール・多肉植物）: まくらのようにふっくら押し出す
// - ほか（PC・ラック・レトロ機・工具など）: 幅の半分くらいの奥行きでまっすぐ押し出す（昇降デスクは脚の間を空ける）

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { contactSheet, decodePng } from "./lib/png";
import { boxExtrude, flatLay, scaleRows, trim, type ProfileAt } from "./lib/extrude";
import { Vox, bake, charMapToVox, parseVox, pixelsToCharMap, renderStack, rgbToHex, writeVox, type Frame, type Palette } from "../src/lib/stack";
import { GADGETS, gadgetSprite, type Gadget } from "../src/lib/dungeon/content";
import { gadgetWidth } from "../src/lib/home/scene";
import { GADGET_VOX_SCALE, gadgetVoxSrc } from "../src/lib/home/desk3d";

const ROOT = path.resolve(__dirname, "..");
const PUB = path.join(ROOT, "public");
const force = process.argv.includes("--force");

const FLAT = new Set(["gad-cha-kb", "gad-split-kb", "gad-jisaku-kb-kit", "gad-capacitive-board", "gad-forty-kb", "gad-punch-card"]);
const MAT = new Set(["gad-desk-mat"]);
const THIN: Record<string, number> = { "gad-tate-monitor": 3, "gad-ultrawide": 3, "gad-curved49": 4, "gad-neon-deploy": 2, "gad-monitor-arm": 2 };
const ROUND = new Set(["gad-ergo-mouse", "gad-trackball", "gad-nc-headphone", "gad-condenser-mic", "gad-balance-ball", "gad-succulent"]);
const DEPTH: Record<string, number> = { "gad-rack42u": 0.7, "gad-rack-server": 0.8, "gad-crt": 0.8, "gad-retro-pc": 0.7, "gad-elec-desk": 0.6 };
const LEGS: [number, number][] = [
  [0, 0.15],
  [0.85, 1],
];
// 昇降デスク: 天板は全部、脚は前と後ろ
const PROFILE: Record<string, ProfileAt> = { "gad-elec-desk": (_fx, fi) => (fi > 0.35 ? LEGS : [[0, 1]]) };

function gadget(g: Gadget): [Vox, Palette] {
  const sprite = gadgetSprite(g);
  const { px, w, h } = decodePng(readFileSync(path.join(PUB, "dungeon", `${sprite}.png`)));
  const img = pixelsToCharMap(px, w, h);
  const base = trim(img.rows);
  const rows = scaleRows(base, (gadgetWidth(g) * GADGET_VOX_SCALE) / base[0].length);
  // 色: 4〜7 は顔の塗り（陰影をかけない）の番号なので、8 から
  const pal: Palette = [null, null, null, null, null, null, null, null];
  const colors: Record<string, number> = {};
  for (const ch of new Set(rows.join("").replace(/\./g, ""))) {
    colors[ch] = pal.length;
    pal.push(img.colors[ch] ? rgbToHex(img.colors[ch]) : "#1a1a24");
  }
  const W = rows[0].length;
  if (FLAT.has(sprite)) return [flatLay(rows, colors, 2), pal];
  if (MAT.has(sprite)) {
    // 一番多い色の、薄い板（幅 × 幅の半分）
    const count = new Map<string, number>();
    for (const ch of rows.join("")) if (ch !== "." && ch !== "k") count.set(ch, (count.get(ch) ?? 0) + 1);
    const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "k";
    const v = new Vox(W, Math.round(W * 0.5), 1);
    v.box(0, 0, 0, W - 1, v.d - 1, 0, colors[main]);
    return [v, pal];
  }
  if (ROUND.has(sprite)) return [charMapToVox(rows, { colors, outline: "\u0000", maxHalf: Math.max(2, Math.round(W / 4)) }), pal];
  const D = THIN[sprite] ?? Math.max(3, Math.round(W * (DEPTH[sprite] ?? 0.5)));
  return [boxExtrude(rows, colors, D, PROFILE[sprite]), pal];
}

const sprites = new Map<string, Gadget>();
for (const g of GADGETS) if (!sprites.has(gadgetSprite(g))) sprites.set(gadgetSprite(g), g);
const frames: Frame[][] = [];
let made = 0;
for (const [sprite, g] of sprites) {
  const file = path.join(PUB, gadgetVoxSrc(sprite));
  if (force || !existsSync(file)) {
    const [v, pal] = gadget(g);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, writeVox(v, pal));
    made++;
  }
  const { vox, palette } = parseVox(readFileSync(file));
  frames.push([0, 1, 2, 4].map((dir) => renderStack(bake(vox, palette), { dir })));
}
const cell = Math.max(26, ...frames.flat().map((f) => Math.max(f.w, f.h)));
writeFileSync(path.join(ROOT, "docs/design/gadgets-3d-sheet.png"), contactSheet(frames, { cols: 4, cellW: cell, cellH: cell, scale: 2 }));
console.log(`gadget: ${frames.length}（新しく起こした ${made}）→ docs/design/gadgets-3d-sheet.png`);
