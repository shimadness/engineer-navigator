// ダンジョンの見下ろし 3D。迷路（サーバーが渡す DiveView.map）を StageScene の並べ方に起こす純ロジック。
// 方針: docs/design/dungeon-3d-plan.md。描画は StageScene（src/components/stage-scene.tsx）、画面は src/app/dungeon/dungeon-stage.tsx。
//
// 2026-12-03 オーナー決定: 見た目は案 A「箱庭」（高い石の壁＋床のタイル、主役の手前の壁だけ低くするカットアウェイ）、
// 90° ずつ回す、迷路は 11×11 のまま（部屋は足さない）、見えるマスは「まっすぐ壁まで」（map.ts の visibleFrom）。
//
// - 1 マス = CELL ボクセル四方。床のタイルと壁のブロックを「物」として 1 マスずつ置く（StageScene が奥から並べる）。
//   1 枚の大きな地面にしないのは、(1) 壁の陰に主役が入ったときの前後を正しくするため、(2) まだ見ていないマスを
//   item.hidden で消すだけで済ませるため（地面を焼き直すと古いスマホで 1 歩ごとに引っかかる）。
// - 物の顔ぶれ（id と src）は 1 つの階の間は変えない。変わると StageScene が絵を読み直して描き始め直す。
//   出来事（宝箱・影・たき火・階段・空箱）は種類ごとに決まった数の枠を置き、見えた所に枠を割り当てて、余った枠は hidden にする。
// - 出来事はサーバーが見せるもの（objects。罠は含まない）だけ置く。
//
// src の書き方（StageScene の gen で起こす。.vox のファイルは持たない）:
//   gen:dgn:void             地面（場面の芯。描いても見えない 1 ボクセル）
//   gen:dgn:floor:<0|1>      床のタイル（市松）
//   gen:dgn:wall:<高さ>       壁のブロック
//   gen:dgn:stairs           下り階段（床に敷く）
//   gen:dgn:chest:<0|1>      宝箱（0 = 閉じ、1 = 開いた）
//   gen:dgn:shade:<0|1>      何かいる（踏むまで正体は見せない影。1 = ボス）
//   gen:dgn:fire             休憩所のたき火
//   gen:dgn:mark             行き先の印（タップした所）

import { Vox, type Palette } from "@/lib/stack/vox";
import type { StageItem, StageLayout } from "@/lib/home/stage";
import { DIRS, cellKey, isOpen, type FloorMap, type Facing, type ViewObjectKind } from "./map";
import { faceOf } from "@/lib/stack/scene";
import { STACK_STYLE } from "@/lib/stack/style";

/** 1 マスの大きさ（ボクセル）。主役（幅 20）がちょうど収まる。16 だと主役がマスからはみ出して通路が窮屈に見えた */
export const CELL = 24;
/** 床のタイルの厚み。床の上に立つ物はこの高さに置く */
export const FLOOR_H = 2;
/** 壁の高さ（案 A 箱庭）と、カットアウェイで低くした壁の高さ */
export const WALL_H = 18;
export const CUT_WALL_H = 4;
/** 回す段数（8 方向のうち 2 段 = 90° ずつ）。十字ボタンの向きがぶれない */
export const TURN_STEP = 2;

/** 枠の数（種類ごと）。1 つの階に置かれる数より多めに。足りなければ溢れた分は描かない */
const SLOTS: Record<ViewObjectKind, number> = {
  ENCOUNTER: 4,
  BOSS: 1,
  TREASURE: 3,
  REST: 2,
  STAIRS: 1,
  OPENED: 4,
  TRAP: 0,
};

/**
 * カットアウェイ: 主役の手前（画面の下側）の近くにある壁か。dir はカメラの向き（0〜7）。
 * 場面の座標の差（壁 − 主役）で見る。手前に 2 マス・左右に 1.5 マスの範囲
 */
export function isCutaway(dx: number, dy: number, dir: number, dirs = STACK_STYLE.dirs) {
  const a = (dir * Math.PI * 2) / dirs,
    c = Math.cos(a),
    s = Math.sin(a);
  const rx = dx * c - dy * s,
    depth = dx * s + dy * c;
  return depth > CELL * 0.3 && depth <= CELL * 2.2 && Math.abs(rx) <= CELL * 1.6;
}

/** マス → 場面の座標（迷路のまん中が 0）。x は右、y は手前 */
export function cellToScene(n: number, cx: number, cy: number) {
  const o = (n - 1) / 2;
  return { x: (cx - o) * CELL, y: (cy - o) * CELL };
}
/** 場面の座標 → マス */
export function sceneToCell(n: number, x: number, y: number): [number, number] {
  const o = (n - 1) / 2;
  return [Math.round(x / CELL + o), Math.round(y / CELL + o)];
}

/** 迷路の向き（0 = 北）→ StageScene の向き（face） */
export const faceOfFacing = (f: Facing) => faceOf(DIRS[f][0], DIRS[f][1]);

/**
 * タップした所までの道（今いるマスは含まない）。通れるのは「見たことのある通路」だけ。
 * stopAt のマス（出来事）は通り抜けない（そこが行き先のときだけ入る）。行けなければ null
 */
export function findPath(
  map: Pick<FloorMap, "n" | "cells">,
  from: [number, number],
  to: [number, number],
  seen: Set<string>,
  stopAt: Set<string> = new Set(),
): [number, number][] | null {
  if (!isOpen(map, to[0], to[1]) || !seen.has(cellKey(to[0], to[1]))) return null;
  if (from[0] === to[0] && from[1] === to[1]) return [];
  const prev = new Map<string, string>();
  const q: [number, number][] = [from];
  prev.set(cellKey(...from), "");
  while (q.length) {
    const [x, y] = q.shift()!;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx,
        ny = y + dy,
        k = cellKey(nx, ny);
      if (prev.has(k) || !isOpen(map, nx, ny) || !seen.has(k)) continue;
      const goal = nx === to[0] && ny === to[1];
      if (!goal && stopAt.has(k)) continue;
      prev.set(k, cellKey(x, y));
      if (goal) {
        const path: [number, number][] = [];
        for (let c = k; c && c !== cellKey(...from); c = prev.get(c)!)
          path.unshift(c.split(",").map(Number) as [number, number]);
        return path;
      }
      q.push([nx, ny]);
    }
  }
  return null;
}

/** 道（マスの列）→ 1 歩ごとの向き */
export function pathDirs(from: [number, number], path: [number, number][]): Facing[] {
  const out: Facing[] = [];
  let [x, y] = from;
  for (const [nx, ny] of path) {
    const f = DIRS.findIndex(([dx, dy]) => x + dx === nx && y + dy === ny);
    if (f < 0) break;
    out.push(f as Facing);
    [x, y] = [nx, ny];
  }
  return out;
}

/**
 * 画面の上・右・下・左（十字ボタン）→ 迷路の向き。カメラを回した向き（0〜7）で変わる。
 * 斜め（45°）のときは時計回り側に寄せる（ダンジョンは 90° ずつしか回さないので、ふつうは起きない）
 */
export function screenToFacing(screen: 0 | 1 | 2 | 3, dir: number, dirs = STACK_STYLE.dirs): Facing {
  const steps = (dir * 4) / dirs; // 回したぶん（0〜4 の小数）
  return ((((screen - Math.floor(steps + 0.5 + 1e-9)) % 4) + 4) % 4) as Facing;
}
/** 迷路の向き → 画面の上・右・下・左（screenToFacing の逆。オートマップの向きの印などに） */
export function facingToScreen(f: Facing, dir: number, dirs = STACK_STYLE.dirs): 0 | 1 | 2 | 3 {
  const steps = Math.floor((dir * 4) / dirs + 0.5 + 1e-9);
  return ((((f + steps) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
}

/**
 * 戦闘の立ち位置: 出会ったマスの上で、画面の左に主役・右に敵が向かい合う（カメラの向き dir で決める）。
 * 迷路の向きのまま前後に並べると、手前の主役が奥の敵を隠してしまう。真横を向くと薄い敵が板に見えるので、斜め前（3/4）で向き合う
 */
export function battleSpots(n: number, cell: [number, number], dir: number, dirs = STACK_STYLE.dirs) {
  const a = (dir * Math.PI * 2) / dirs;
  // 画面の右 = 場面の (cos a, −sin a)、画面の手前 = 場面の (sin a, cos a)
  const rx = Math.cos(a),
    ry = -Math.sin(a);
  const dx = Math.sin(a),
    dy = Math.cos(a);
  const c = cellToScene(n, cell[0], cell[1]);
  const gap = CELL * 0.42;
  return {
    center: c,
    hero: { x: c.x - rx * gap, y: c.y - ry * gap, face: faceOf(rx + dx, ry + dy) },
    foe: { x: c.x + rx * gap, y: c.y + ry * gap, face: faceOf(-rx + dx, -ry + dy) },
  };
}

/**
 * 見えていなかった出来事（罠）を踏んだか。歩いて別のマスに移り、出来事が起きたのに、そのマスに見えている物が無かった
 */
export function steppedOnHidden(
  prev: { x: number; y: number; objects: { x: number; y: number }[] } | null | undefined,
  next: { x: number; y: number } | null | undefined,
  phase: string,
) {
  if (!prev || !next || phase !== "EVENT") return false;
  if (prev.x === next.x && prev.y === next.y) return false;
  return !prev.objects.some((o) => o.x === next.x && o.y === next.y);
}

// ---------------------------------------------------------------------------
// 並べ方
// ---------------------------------------------------------------------------

export type DungeonScene = {
  map: { n: number; cells: string[]; objects: { x: number; y: number; kind: ViewObjectKind }[] };
  /** 見たことのあるマス */
  seen: Set<string>;
  /** 主役（並べ方での場所。歩いている間は StageControl.place で動かす） */
  hero: { x: number; y: number; face: number; src: string; palette?: Record<number, string> };
  /**
   * 戦闘中の敵（踏んだ所に正体を出す）。x・y・face は battleSpots で決める。
   * veil を渡すと、敵の代わりにその影（0 = ふつう、1 = ボス）を出す（正体に変わる前の一瞬。敵の絵はその間に読む）
   */
  foe?: { src: string; x: number; y: number; face: number; veil?: 0 | 1 };
  /** 宝箱を開けている間の箱（主役の横。x・y・face は battleSpots の foe の所） */
  chest?: { x: number; y: number; face: number; open: boolean };
  /** カメラが見る点（戦闘中は出会ったマスのまん中）。省略時は主役を追う */
  focus?: { x: number; y: number };
  /** 行き先の印 */
  mark?: [number, number];
  /** カメラの向き（0〜7。カットアウェイに使う） */
  dir: number;
  /** 主役が立っているマスのぶんの出来事を隠す（宝箱の開封演出を上に重ねている間） */
  hideAt?: [number, number];
};

export function dungeonLayout(s: DungeonScene): StageLayout {
  const { map, seen } = s;
  const n = map.n;
  const floors: StageItem[] = [];
  const walls: StageItem[] = [];
  const open = (x: number, y: number) => isOpen(map, x, y);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const p = cellToScene(n, x, y);
      const k = cellKey(x, y);
      const hidden = !seen.has(k);
      if (open(x, y)) {
        floors.push({ id: `f${k}`, src: `gen:dgn:floor:${(x + y) % 2}`, ...p, layer: "floor", hidden });
        continue;
      }
      // 外から見えない壁（まわり 8 マスが全部壁）は置かない（数を減らす）
      let exposed = false;
      for (let dy = -1; dy <= 1 && !exposed; dy++) for (let dx = -1; dx <= 1; dx++) if (open(x + dx, y + dy)) exposed = true;
      if (!exposed) continue;
      // カットアウェイの壁は、高い壁と低い壁を両方置いて hidden で切り替える（絵の読み直しをしない）
      const cut = isCutaway(p.x - s.hero.x, p.y - s.hero.y, s.dir);
      walls.push({ id: `w${k}`, src: `gen:dgn:wall:${WALL_H}`, ...p, hidden: hidden || cut });
      walls.push({ id: `l${k}`, src: `gen:dgn:wall:${CUT_WALL_H}`, ...p, hidden: hidden || !cut });
    }

  // 出来事は種類ごとの枠に割り当てる（見えている物から）
  const byKind = new Map<ViewObjectKind, [number, number][]>();
  for (const o of map.objects) {
    if (!seen.has(cellKey(o.x, o.y))) continue;
    if (s.hideAt && o.x === s.hideAt[0] && o.y === s.hideAt[1] && o.kind !== "STAIRS") continue;
    byKind.set(o.kind, [...(byKind.get(o.kind) ?? []), [o.x, o.y]]);
  }
  const events: StageItem[] = [];
  const slot = (kind: ViewObjectKind, base: Omit<StageItem, "id" | "x" | "y">) => {
    const at = byKind.get(kind) ?? [];
    for (let i = 0; i < SLOTS[kind]; i++) {
      const c = at[i];
      const p = c ? cellToScene(n, c[0], c[1]) : { x: 0, y: 0 };
      events.push({ ...base, id: `${kind}${i}`, ...p, hidden: !c });
    }
  };
  slot("STAIRS", { src: "gen:dgn:stairs", layer: "floor", z: 0 });
  slot("TREASURE", { src: "gen:dgn:chest:0", z: FLOOR_H, shadow: 6, tap: true });
  slot("OPENED", { src: "gen:dgn:chest:1", z: FLOOR_H, shadow: 6 });
  slot("ENCOUNTER", { src: "gen:dgn:shade:0", z: FLOOR_H, faceCamera: true, tap: true });
  slot("BOSS", { src: "gen:dgn:shade:1", z: FLOOR_H, faceCamera: true, tap: true });
  slot("REST", { src: "gen:dgn:fire", z: FLOOR_H, tap: true });

  // 行き先の印・カメラの見る点はいつも置いて、hidden で出し消しする
  const mk = s.mark ?? [0, 0];
  const items: StageItem[] = [
    ...floors,
    ...walls,
    ...events,
    { id: "mark", src: "gen:dgn:mark", ...cellToScene(n, mk[0], mk[1]), layer: "floor", z: FLOOR_H - 1, hidden: !s.mark },
    { id: "focus", src: "gen:dgn:void", ...(s.focus ?? { x: s.hero.x, y: s.hero.y }), hidden: true },
  ];
  // 演出の物（開ける宝箱・正体を隠した影）も顔ぶれを変えないよう、いつも置いて hidden で出し消しする
  const spot = s.chest ?? s.foe ?? { x: 0, y: 0, face: 0 };
  const at = { x: spot.x, y: spot.y, face: spot.face, z: FLOOR_H, shadow: 6 };
  for (const open of [0, 1]) items.push({ id: `box${open}`, src: `gen:dgn:chest:${open}`, ...at, hidden: !s.chest || +s.chest.open !== open });
  for (const boss of [0, 1])
    items.push({ id: `veil${boss}`, src: `gen:dgn:shade:${boss}`, ...at, faceCamera: true, hidden: s.foe?.veil !== boss });
  if (s.foe)
    items.push({
      id: "foe",
      src: s.foe.src,
      x: s.foe.x,
      y: s.foe.y,
      face: s.foe.face,
      z: FLOOR_H,
      actor: true,
      shadow: 6,
      hidden: s.foe.veil !== undefined,
    });
  items.push({
    id: "hero",
    src: s.hero.src,
    x: s.hero.x,
    y: s.hero.y,
    z: FLOOR_H,
    face: s.hero.face,
    actor: true,
    shadow: 7,
    palette: s.hero.palette,
  });
  return {
    ground: "gen:dgn:void",
    groundZ: 0,
    pitch: 0.62,
    portraitPitch: 0.7,
    centerY: 0.56,
    fitWidth: 200,
    minScale: 2,
    zoomable: true,
    followZoom: true,
    follow: s.focus ? "focus" : "hero",
    turnStep: TURN_STEP,
    prewarm: true,
    occlusion: "silhouette",
    sky: "radial-gradient(circle at 50% 45%, #1a2152, #070a1f 75%)",
    items,
  };
}

// ---------------------------------------------------------------------------
// 形（gen:dgn:...）
// ---------------------------------------------------------------------------

/** 色。今の 1 人称の壁（#2e448c）と、縁の水色の線を引き継ぐ */
const C = {
  void: "#0b1130",
  floorA: "#39467a",
  floorB: "#34406f",
  grout: "#262f57",
  speck: "#4a5890",
  wallTop: "#6077c4",
  wallRim: "#8fc4f0",
  wall: "#2e448c",
  wall2: "#34509c",
  mortar: "#1f2f66",
  chest: "#9a6234",
  chestLid: "#b57a42",
  gold: "#f2c84b",
  dark: "#2a1a10",
  shade: "#241a46",
  shadeHi: "#352a63",
  eye: "#ffd84d",
  eyeBoss: "#f24e9c",
  log: "#7a4a26",
  flame: "#ff8a3d",
  flame2: "#ffd84d",
  stone: "#5c648a",
};

/** 色の表（使った順に番号を振る） */
function pal(): [Palette, (hex: string) => number] {
  const p: Palette = [null];
  const idx = (hex: string) => {
    let i = p.indexOf(hex);
    if (i < 0) {
      p.push(hex);
      i = p.length - 1;
    }
    return i;
  };
  return [p, idx];
}

function floorVox(kind: number): [Vox, Palette] {
  const v = new Vox(CELL, CELL, FLOOR_H);
  const [p, c] = pal();
  v.box(0, 0, 0, CELL - 1, CELL - 1, FLOOR_H - 1, c(kind ? C.floorB : C.floorA));
  // 上の面: 4 枚の敷石（目地）と、ところどころの粒
  const top = FLOOR_H - 1;
  for (let i = 0; i < CELL; i++)
    for (let j = 0; j < CELL; j++) {
      if (i === 0 || j === 0 || i === CELL / 2 || j === CELL / 2) v.set(i, j, top, c(C.grout));
      else if ((i * 7 + j * 13) % 11 === 0) v.set(i, j, top, c(C.speck));
    }
  return [v, p];
}

function wallVox(h: number): [Vox, Palette] {
  const v = new Vox(CELL, CELL, h);
  const [p, c] = pal();
  for (let z = 0; z < h; z++)
    for (let y = 0; y < CELL; y++)
      for (let x = 0; x < CELL; x++) {
        const edge = x === 0 || y === 0 || x === CELL - 1 || y === CELL - 1;
        if (z === h - 1) {
          v.set(x, y, z, c(edge ? C.wallRim : C.wallTop));
          continue;
        }
        // 側面はレンガ（横 8・縦 3。段ごとに半分ずらす）
        const row = Math.floor(z / 3);
        const along = x === 0 || x === CELL - 1 ? y : x;
        const mortar = z % 3 === 2 || (along + (row % 2) * 4) % 8 === 0;
        v.set(x, y, z, c(!edge ? C.wall : mortar ? C.mortar : row % 2 ? C.wall2 : C.wall));
      }
  return [v, p];
}

function stairsVox(): [Vox, Palette] {
  // 床の高さに、奥へ向かってだんだん暗くなる段（下へ続いて見える）
  const v = new Vox(CELL, CELL, FLOOR_H);
  const [p, c] = pal();
  const steps = ["#56649e", "#3f4b82", "#2d3666", "#1d2449", "#10142e"];
  v.box(0, 0, 0, CELL - 1, CELL - 1, FLOOR_H - 1, c(C.stone));
  for (let y = 1; y < CELL - 1; y++) {
    const s = Math.min(steps.length - 1, Math.floor(((CELL - 2 - y) / (CELL - 2)) * steps.length));
    for (let x = 2; x < CELL - 2; x++) {
      v.set(x, y, FLOOR_H - 1, c(steps[s]), 1);
      if (s >= 2) v.set(x, y, 0, c(steps[s]), 1);
    }
  }
  return [v, p];
}

function chestVox(open: boolean): [Vox, Palette] {
  const W = 12,
    D = 9,
    H = open ? 12 : 9;
  const v = new Vox(W, D, H);
  const [p, c] = pal();
  v.box(0, 0, 0, W - 1, D - 1, 5, c(C.chest));
  if (open) {
    v.box(1, 1, 3, W - 2, D - 2, 5, c(C.dark)); // 中は空
    v.box(0, 0, 6, W - 1, 1, 11, c(C.chestLid)); // フタは奥に立てる
    v.box(5, 0, 8, 6, 0, 9, c(C.gold));
  } else {
    v.box(0, 0, 6, W - 1, D - 1, 8, c(C.chestLid));
    for (let y = 0; y < D; y++) v.set(0, y, 6, c(C.dark));
    v.box(5, D - 1, 3, 6, D - 1, 6, c(C.gold), 1); // 錠前
  }
  v.box(2, 0, 0, 2, D - 1, open ? 5 : 8, c(C.gold));
  v.box(W - 3, 0, 0, W - 3, D - 1, open ? 5 : 8, c(C.gold));
  return [v, p];
}

function shadeVox(boss: boolean): [Vox, Palette] {
  const s = boss ? 1.4 : 1;
  const W = Math.round(14 * s),
    D = Math.round(10 * s),
    H = Math.round(14 * s);
  const v = new Vox(W, D, H);
  const [p, c] = pal();
  v.blob(W / 2, D / 2, H * 0.45, W * 0.46, D * 0.46, H * 0.45, c(C.shade), 2.4);
  // 頭の上の小さなとげ（何かいる感じ）
  for (const ex of [Math.round(W * 0.3), Math.round(W * 0.7)])
    v.box(ex, Math.round(D / 2), H - 2, ex, Math.round(D / 2), H - 1, c(C.shadeHi));
  const eye = c(boss ? C.eyeBoss : C.eye);
  const ez = Math.round(H * 0.55);
  for (const ex of [Math.round(W * 0.33), Math.round(W * 0.67) - 1]) {
    v.paint(ex, ez, eye);
    v.paint(ex + 1, ez, eye);
    if (boss) v.paint(ex, ez + 1, eye);
  }
  return [v, p];
}

function fireVox(): [Vox, Palette] {
  const v = new Vox(12, 12, 12);
  const [p, c] = pal();
  // 石の輪・薪・炎
  for (let a = 0; a < 12; a++) {
    const t = (a / 12) * Math.PI * 2;
    const x = Math.round(5.5 + Math.cos(t) * 5),
      y = Math.round(5.5 + Math.sin(t) * 5);
    v.box(x, y, 0, x, y, 1, c(C.stone));
  }
  v.box(2, 5, 0, 9, 6, 1, c(C.log));
  v.box(5, 2, 1, 6, 9, 2, c(C.log));
  v.blob(6, 6, 5, 3, 3, 3.5, c(C.flame), 2);
  v.blob(6, 6, 6.5, 1.6, 1.6, 3, c(C.flame2), 2);
  return [v, p];
}

/** StageScene の gen。ダンジョンの "gen:dgn:..." を起こす（それ以外は null） */
export function genDungeonVox(src: string): [Vox, Palette] | null {
  const [g, ns, kind, arg] = src.split(":");
  if (g !== "gen" || ns !== "dgn") return null;
  switch (kind) {
    case "void": {
      const v = new Vox(1, 1, 1);
      v.set(0, 0, 0, 1);
      return [v, [null, C.void]];
    }
    case "floor":
      return floorVox(Number(arg) || 0);
    case "wall":
      return wallVox(Math.max(2, Number(arg) || WALL_H));
    case "stairs":
      return stairsVox();
    case "chest":
      return chestVox(arg === "1");
    case "shade":
      return shadeVox(arg === "1");
    case "fire":
      return fireVox();
    case "mark": {
      // 行き先の印: マスのふちに沿った黄色の四角
      const v = new Vox(CELL, CELL, 1);
      for (let i = 2; i < CELL - 2; i++)
        for (const j of [2, CELL - 3]) {
          v.set(i, j, 0, 1, 1);
          v.set(j, i, 0, 1, 1);
        }
      return [v, [null, "#ffd84d"]];
    }
  }
  return null;
}
