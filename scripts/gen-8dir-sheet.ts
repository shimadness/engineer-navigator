// 全キャラの 8 方向一覧（PNG）。1 キャラ 1 行で、正面から時計回りに 45° ずつ並べる。直す前後の見比べに使う。
//   npx tsx scripts/gen-8dir-sheet.ts --out <dir>                    → <dir>/<群>.png（10 行ずつ分ける）と <dir>/strips/（--out 省略時は OS の一時フォルダ）
//   npx tsx scripts/gen-8dir-sheet.ts pets npc --out <dir>           → その群だけ（pets / enemies / avatar / npc / aliens）
//   npx tsx scripts/gen-8dir-sheet.ts --out <after> --compare <before> → 変わったキャラだけ、前（上）と後（下）を並べた <群>-compare.png も作る
//   npx tsx scripts/gen-8dir-sheet.ts pets --only a,b --with 削り出し=<dir> → 各キャラの下に <dir>/<id>.vox の行を足す（--with は何度でも。試作の見比べ用）
// 今の .vox を、アプリと同じ描き方（足なし・ふつうの顔）で描く。--scale で拡大（既定 6）。--expr b|s で表情違い。
// 文字は Playwright（E2E と同じ）で HTML を撮って入れる。<dir>/strips/<群>/<id>.png は 1 行分の絵で、--compare の前の絵になる。

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { encodePng } from "./lib/png";
import { modelStack, parseVox, prepareModel, renderStack, type Expr, type Frame } from "../src/lib/stack";
import { petVoxSrc, enemyVoxSrc } from "../src/lib/stack/assets";
import { PET_SPECIES } from "../src/lib/pets/species";
import { MONSTERS } from "../src/lib/dungeon/content";
import { STAGES } from "../src/lib/exp";
import { NPCS } from "../src/lib/genba/content";

const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const opt = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const OUT = path.resolve(opt("--out") ?? path.join(tmpdir(), "8dir-sheet"));
const BEFORE = opt("--compare") ? path.resolve(opt("--compare") as string) : null;
const SCALE = Number(opt("--scale") ?? 6);
const EXPR = (opt("--expr") ?? "n") as Expr;
const valued = new Set(["--out", "--compare", "--scale", "--expr", "--only", "--with"]);
const ONLY = opt("--only")?.split(",");
/** 見比べる別の .vox の置き場所（ラベル=フォルダ） */
const WITH = args
  .flatMap((a, i) => (a === "--with" ? [args[i + 1]] : []))
  .map((s) => {
    const [label, dir] = s.split("=");
    return { label, dir: path.resolve(dir) };
  });
const picked = args.filter((a, i) => !a.startsWith("--") && !valued.has(args[i - 1]));

type Char = { id: string; name: string; src: string };
const GROUPS: Record<string, { title: string; chars: () => Char[] }> = {
  pets: {
    title: "ペット",
    chars: () =>
      PET_SPECIES.filter((s) => s.sprites.normal.startsWith("/pets/")).map((s) => ({ id: s.id, name: s.name, src: petVoxSrc(s.id) })),
  },
  enemies: { title: "ダンジョンの敵", chars: () => MONSTERS.map((m) => ({ id: m.sprite, name: m.name, src: enemyVoxSrc(m.sprite) })) },
  avatar: { title: "アバター", chars: () => STAGES.map((s) => ({ id: s.sprite, name: s.name, src: `/stack/avatar/${s.sprite}.vox` })) },
  npc: { title: "げんば NPC", chars: () => NPCS.map((n) => ({ id: n.id, name: n.name, src: `/stack/npc/${n.id}.vox` })) },
  aliens: {
    title: "宇宙人",
    chars: () => {
      const json = JSON.parse(execFileSync("python3", [path.join(ROOT, "scripts/dump-aliens-json.py")]).toString()) as {
        chars: { id: string; name: string }[];
      };
      return json.chars.map((c) => ({ id: `alien-${c.id}`, name: c.name, src: `/aliens/vox/alien-${c.id}.vox` }));
    },
  },
};
const DIRS = ["0° 正面", "45°", "90° 横", "135°", "180° うしろ", "225°", "270° 横", "315°"];

/** 8 方向を、足もとをそろえて共通の枠で切り抜き、横 1 列の PNG にする */
function strip(src: string): Buffer {
  const { vox, palette } = parseVox(readFileSync(path.isAbsolute(src) && existsSync(src) ? src : path.join(ROOT, "public", src)));
  const m = prepareModel(vox, palette, { legs: false });
  const fs: Frame[] = [0, 1, 2, 3, 4, 5, 6, 7].map((dir) => renderStack(modelStack(m, -1, EXPR), { dir }));
  let x0 = 1e9,
    y0 = 1e9,
    x1 = -1,
    y1 = -1;
  for (const f of fs)
    for (let y = 0; y < f.h; y++)
      for (let x = 0; x < f.w; x++)
        if (f.px[y * f.w + x] >>> 24) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
  const cw = x1 - x0 + 3,
    ch = y1 - y0 + 3,
    W = cw * 8;
  const px = new Uint32Array(W * ch);
  fs.forEach((f, i) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px[(y - y0 + 1) * W + i * cw + (x - x0 + 1)] = f.px[y * f.w + x];
  });
  return encodePng(px, W, ch);
}
const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

type Row = { c: Char; png: Buffer; tag?: string };
function html(title: string, rows: Row[]) {
  const tr = rows
    .map(({ c, png, tag }) => {
      const { w, h } = pngSize(png),
        cw = w / 8;
      const url = `data:image/png;base64,${png.toString("base64")}`;
      const cells = DIRS.map(
        (_, i) =>
          `<td><div style="width:${cw * SCALE}px;height:${h * SCALE}px;background:url(${url}) ${-i * cw * SCALE}px 0/${w * SCALE}px ${h * SCALE}px"></div></td>`,
      ).join("");
      return `<tr class="${tag && tag !== "前" && tag !== "今" ? "after" : ""}"><th>${c.name}<small>${c.id}</small>${tag ? `<em>${tag}</em>` : ""}</th>${cells}</tr>`;
    })
    .join("\n");
  return `<!doctype html><meta charset=utf-8><style>
body{margin:0;padding:20px;background:#eceae3;font-family:"Hiragino Sans","Noto Sans JP",sans-serif;color:#12235f}
h1{font-size:22px;margin:0 0 12px}h1 span{font-weight:400;font-size:14px;margin-left:12px}
table{border-collapse:separate;border-spacing:6px}
thead th{font-size:15px;font-weight:600;text-align:center}
tbody th{text-align:left;font-size:17px;padding:0 10px;width:190px;white-space:nowrap;background:#fff8;border-radius:8px}
th small{display:block;font-size:12px;font-weight:400;opacity:.65;font-family:Menlo,monospace}
th em{display:inline-block;margin-top:4px;font-size:11px;font-style:normal;padding:1px 8px;border-radius:6px;background:#12235f;color:#fff}
tr.after th em{background:#d9622b}tr.after td{background:#fff3ea}
td{background:#fff;border-radius:8px;padding:8px;vertical-align:bottom}
td div{image-rendering:pixelated;margin:0 auto}
</style><h1>${title}<span>${SCALE}倍・左から時計回りに45°ずつ${EXPR === "n" ? "" : `・表情 ${EXPR}`}</span></h1>
<table><thead><tr><th></th>${DIRS.map((d) => `<th>${d}</th>`).join("")}</tr></thead><tbody>${tr}</tbody></table>`;
}

async function main() {
  const tmp = mkdtempSync(path.join(tmpdir(), "8dir-"));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 300 } });
  const shoot = async (file: string, title: string, rows: Row[]) => {
    const h = path.join(tmp, path.basename(file, ".png") + ".html");
    writeFileSync(h, html(title, rows));
    await page.goto(`file://${h}`);
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    await page.setViewportSize({ width: w, height: 300 });
    await page.screenshot({ path: file, fullPage: true });
    console.log(path.relative(ROOT, file).startsWith("..") ? file : path.relative(ROOT, file));
  };
  const PER = WITH.length ? (WITH.length + 1) * 4 : 10;
  for (const [g, def] of Object.entries(GROUPS)) {
    if (picked.length && !picked.includes(g)) continue;
    const dir = path.join(OUT, "strips", g);
    mkdirSync(dir, { recursive: true });
    const rows: Row[] = def
      .chars()
      .filter((c) => !ONLY || ONLY.includes(c.id))
      .flatMap((c) => {
        const png = strip(c.src);
        writeFileSync(path.join(dir, `${c.id}.png`), png);
        const extra = WITH.filter((w) => existsSync(path.join(w.dir, `${c.id}.vox`))).map((w) => ({
          c,
          png: strip(path.join(w.dir, `${c.id}.vox`)),
          tag: w.label,
        }));
        return [{ c, png, tag: WITH.length ? "今" : undefined }, ...extra];
      });
    const parts = Math.ceil(rows.length / PER);
    for (let i = 0; i < parts; i++) {
      const sub = rows.slice(Math.ceil((rows.length / parts) * i), Math.ceil((rows.length / parts) * (i + 1)));
      await shoot(path.join(OUT, parts > 1 ? `${g}-${i + 1}.png` : `${g}.png`), parts > 1 ? `${def.title} ${i + 1}/${parts}` : def.title, sub);
    }
    if (!BEFORE) continue;
    const changed: Row[] = [];
    for (const r of rows.filter((x) => !WITH.length || x.tag === "今")) {
      const f = path.join(BEFORE, "strips", g, `${r.c.id}.png`);
      if (!existsSync(f)) continue;
      const before = readFileSync(f);
      if (!before.equals(r.png)) changed.push({ c: r.c, png: before, tag: "前" }, { ...r, tag: "後" });
    }
    const cp = Math.ceil(changed.length / (PER * 2)) || 0;
    for (let i = 0; i < cp; i++) {
      const sub = changed.slice(i * PER * 2, (i + 1) * PER * 2);
      await shoot(
        path.join(OUT, cp > 1 ? `${g}-compare-${i + 1}.png` : `${g}-compare.png`),
        `${def.title} 前と後${cp > 1 ? ` ${i + 1}/${cp}` : ""}（変わったキャラだけ）`,
        sub,
      );
    }
  }
  await browser.close();
}
main();
