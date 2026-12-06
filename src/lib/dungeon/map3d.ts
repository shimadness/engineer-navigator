// ダンジョンの見下ろし 3D。迷路（サーバーが渡す DiveView.map）を StageScene の並べ方に起こす純ロジック。
// 方針: docs/design/dungeon-3d-plan.md。描画は StageScene（src/components/stage-scene.tsx）、画面は src/app/dungeon/dungeon-stage.tsx。
//
// 2026-12-03 オーナー決定: 見た目は案 A「箱庭」（高い石の壁＋床のタイル）、90° ずつ回す、
// 迷路は 11×11 のまま（部屋は足さない）、見えるマスは「まっすぐ壁まで」（map.ts の visibleFrom）。
// 2026-12-06: 主役の手前の壁を低くするカットアウェイはやめた（1 歩ごとに壁が出し消しされ、迷路の形が変わったように見えた）。
// 壁はどこも WALL_H。手前の壁に隠れた主役は StageScene の影の形（occlusion: "silhouette"）で見せる。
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
//   gen:dgn:floor:<0|1>:<階>  床のタイル（市松）。<階> は色の組（THEMES の番号）
//   gen:dgn:wall:<高さ>:<階>  壁のブロック
//   gen:dgn:stairs:<階>       下り階段（床に敷く）
//   gen:dgn:torch            壁のたいまつ / gen:dgn:glow:<階> その明かり（床に敷く）
//   gen:dgn:pot:<階> 壺 / gen:dgn:rubble:<階> がれき / gen:dgn:crystal:<階> 結晶（飾り。置き場所は decorOf）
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
/**
 * 壁の高さ（案 A 箱庭）。どの壁も同じ高さ。
 * 18 だと 1 マスの奥行き（傾き 0.62 で 15）より高く、東西の通路の床が手前の壁の上面に丸ごと隠れていた（12/4 に 10 へ）。
 * 10 なら東西の通路にも床が 1/3 ほど見え、主役（高さ 20）は壁から頭が出る
 */
export const WALL_H = 10;
/** 回す段数（8 方向のうち 2 段 = 90° ずつ）。十字ボタンの向きがぶれない */
export const TURN_STEP = 2;
/** たいまつを壁に付ける高さ（床から。炎の先が壁の上面より少しだけ出る） */
export const TORCH_Z = 3;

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

/**
 * to までの歩く道。出来事を通らない道があればそれを、無ければ近い道で最初の出来事のマスまで（サーバーもそこで止まる）。
 * 行けなければ null、今いるマスなら []
 */
export function routeTo(
  map: Pick<FloorMap, "n" | "cells">,
  from: [number, number],
  to: [number, number],
  seen: Set<string>,
  stopAt: Set<string>,
): [number, number][] | null {
  const path = findPath(map, from, to, seen, stopAt) ?? findPath(map, from, to, seen);
  if (!path) return null;
  const stop = path.findIndex(([x, y]) => stopAt.has(cellKey(x, y)));
  return stop >= 0 ? path.slice(0, stop + 1) : path;
}

/**
 * 床のタップ（場面の点）→ 行き先のマス。歩ける見えたマスならそこ。壁・見えていない所なら、まわり 1 マス（斜めも）の
 * 歩ける見えたマスのうち、押した点にいちばん近い所（壁の上を押しても、となりの通路へ行ける）。どれも無ければ null
 */
export function tapGoal(
  map: Pick<FloorMap, "n" | "cells">,
  seen: Set<string>,
  p: { x: number; y: number },
): [number, number] | null {
  const [cx, cy] = sceneToCell(map.n, p.x, p.y);
  const ok = (x: number, y: number) => isOpen(map, x, y) && seen.has(cellKey(x, y));
  if (ok(cx, cy)) return [cx, cy];
  let best: [number, number] | null = null,
    bd = Infinity;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const x = cx + dx,
        y = cy + dy;
      if (!ok(x, y)) continue;
      const c = cellToScene(map.n, x, y);
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < bd) [best, bd] = [[x, y], d];
    }
  return best;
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
// 飾り
// ---------------------------------------------------------------------------

export type DecorKind = "torch" | "pot" | "rubble" | "crystal";
export type Decor = {
  kind: DecorKind;
  /** 置く通路のマス（たいまつは、その前の通路） */
  cell: [number, number];
  /** たいまつを付ける壁のマス */
  wall?: [number, number];
  /** 場面の座標と向き */
  x: number;
  y: number;
  face: number;
};
/** 種類ごとの数の上限（1 つの階） */
const DECOR_MAX: Record<DecorKind, number> = { torch: 5, pot: 3, rubble: 4, crystal: 3 };

/** 迷路の形から決まる乱数（同じ階なら誰が開いても、何度読み直しても同じ所に置く） */
function seeded(cells: string[]) {
  let h = 2166136261;
  for (const row of cells) for (let i = 0; i < row.length; i++) h = Math.imul(h ^ row.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 飾りの置き場所（たいまつ・壺・がれき・結晶）。迷路の形だけから決める（出来事の場所は知らなくてよい。
 * 出来事が見えたマスの飾りは並べ方で隠す）。
 * - たいまつ: 通路に面した壁。1 本は入口のそば（「たいまつに火をつけた」で始まるので）。互いに 4 マス以上離す
 * - 壺・結晶: 行き止まりや曲がり角の隅（2 方向が壁）。主役が通るまん中を空ける
 * - がれき: まっすぐな通路の壁ぎわ（床に敷く。踏んで通れる低さ）
 */
export function decorOf(map: Pick<FloorMap, "n" | "cells">): Decor[] {
  const { n } = map;
  const rnd = seeded(map.cells);
  const open = (x: number, y: number) => isOpen(map, x, y);
  const shuffle = <T,>(a: T[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const cells: [number, number][] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (open(x, y)) cells.push([x, y]);
  const used = new Set<string>();
  const out: Decor[] = [];
  const far = (c: [number, number], kind: DecorKind, gap: number) =>
    out.every((d) => d.kind !== kind || Math.abs(d.cell[0] - c[0]) + Math.abs(d.cell[1] - c[1]) >= gap);

  // たいまつ（入口のそばを先に）
  const torches: { cell: [number, number]; f: number }[] = [];
  for (const c of cells)
    DIRS.forEach(([dx, dy], f) => {
      if (!open(c[0] + dx, c[1] + dy) && c[0] + dx >= 0 && c[1] + dy >= 0 && c[0] + dx < n && c[1] + dy < n) torches.push({ cell: c, f });
    });
  shuffle(torches).sort((a, b) => +(Math.max(a.cell[0], a.cell[1]) > 2) - +(Math.max(b.cell[0], b.cell[1]) > 2));
  for (const { cell, f } of torches) {
    if (out.filter((d) => d.kind === "torch").length >= DECOR_MAX.torch) break;
    if (!far(cell, "torch", 4)) continue;
    const [dx, dy] = DIRS[f];
    const p = cellToScene(n, cell[0], cell[1]);
    // 壁の面から少しだけ出す（通路の側）。向きは通路のほう
    const o = CELL / 2 - 2;
    out.push({ kind: "torch", cell, wall: [cell[0] + dx, cell[1] + dy], x: p.x + dx * o, y: p.y + dy * o, face: faceOf(-dx, -dy) });
  }

  // 隅（2 方向が壁で、その 2 つが直角）
  const corners: { cell: [number, number]; dx: number; dy: number }[] = [];
  const straight: { cell: [number, number]; dx: number; dy: number }[] = [];
  for (const c of cells) {
    if (c[0] === 1 && c[1] === 1) continue; // 入口は空ける
    const wall = DIRS.map(([dx, dy]) => !open(c[0] + dx, c[1] + dy));
    for (let f = 0; f < 4; f++) {
      const g = (f + 1) % 4;
      if (wall[f] && wall[g]) corners.push({ cell: c, dx: DIRS[f][0] + DIRS[g][0], dy: DIRS[f][1] + DIRS[g][1] });
    }
    if (wall.filter(Boolean).length === 2 && wall[0] === wall[2]) {
      const f = wall[0] ? (rnd() < 0.5 ? 0 : 2) : rnd() < 0.5 ? 1 : 3;
      straight.push({ cell: c, dx: DIRS[f][0], dy: DIRS[f][1] });
    }
  }
  const place = (kind: DecorKind, list: { cell: [number, number]; dx: number; dy: number }[], off: number, gap: number) => {
    for (const { cell, dx, dy } of shuffle(list)) {
      if (out.filter((d) => d.kind === kind).length >= DECOR_MAX[kind]) break;
      const k = cellKey(...cell);
      if (used.has(k) || !far(cell, kind, gap)) continue;
      used.add(k);
      const p = cellToScene(n, cell[0], cell[1]);
      out.push({ kind, cell, x: p.x + dx * off, y: p.y + dy * off, face: Math.floor(rnd() * STACK_STYLE.dirs) });
    }
  };
  place("pot", corners, 7, 4);
  place("crystal", corners, 7, 4);
  place("rubble", straight, 7, 4);
  return out;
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
  /** カメラの向き（0〜7。たいまつが壁の裏に回ったかに使う） */
  dir: number;
  /** 主役が立っているマスのぶんの出来事を隠す（宝箱の開封演出を上に重ねている間） */
  hideAt?: [number, number];
  /** 色の組（階ごと。themeOf で決める）。省略時は 0 */
  theme?: number;
};

export function dungeonLayout(s: DungeonScene): StageLayout {
  const { map, seen } = s;
  const n = map.n;
  const floors: StageItem[] = [];
  const walls: StageItem[] = [];
  const open = (x: number, y: number) => isOpen(map, x, y);
  const t = themeIndex(s.theme ?? 0);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const p = cellToScene(n, x, y);
      const k = cellKey(x, y);
      const hidden = !seen.has(k);
      if (open(x, y)) {
        floors.push({ id: `f${k}`, src: `gen:dgn:floor:${(x + y) % 2}:${t}`, ...p, layer: "floor", hidden, line: false });
        continue;
      }
      // 外から見えない壁（まわり 8 マスが全部壁）は置かない（数を減らす）
      let exposed = false;
      for (let dy = -1; dy <= 1 && !exposed; dy++) for (let dx = -1; dx <= 1; dx++) if (open(x + dx, y + dy)) exposed = true;
      if (!exposed) continue;
      // 壁は線を引かない（ブロックの境目に線が出ると、壁の上面がタイルに見える）。上面は暗く、ひと続きの塊に見せる
      walls.push({ id: `w${k}`, src: `gen:dgn:wall:${WALL_H}:${t}`, ...p, hidden, line: false });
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
  slot("STAIRS", { src: `gen:dgn:stairs:${t}`, layer: "floor", z: 0 });
  slot("TREASURE", { src: "gen:dgn:chest:0", z: FLOOR_H, shadow: 6, tap: true });
  slot("OPENED", { src: "gen:dgn:chest:1", z: FLOOR_H, shadow: 6 });
  slot("ENCOUNTER", { src: "gen:dgn:shade:0", z: FLOOR_H, faceCamera: true, tap: true });
  slot("BOSS", { src: "gen:dgn:shade:1", z: FLOOR_H, faceCamera: true, tap: true });
  slot("REST", { src: "gen:dgn:fire", z: FLOOR_H, tap: true });

  // 飾り（置き場所は迷路から決まる。1 つの階の間は顔ぶれが変わらない）。出来事が見えているマス・戦闘や宝箱のマスでは隠す
  const busy = new Set(map.objects.filter((o) => seen.has(cellKey(o.x, o.y))).map((o) => cellKey(o.x, o.y)));
  if (s.focus) busy.add(cellKey(...sceneToCell(n, s.focus.x, s.focus.y)));
  if (s.hideAt) busy.add(cellKey(...s.hideAt));
  const decor: StageItem[] = [];
  decorOf(map).forEach((d, i) => {
    const k = cellKey(...d.cell);
    if (d.kind === "torch") {
      const w = cellKey(...d.wall!);
      // 壁に付ける。壁の向こう側（カメラから見て裏）に回った間は消す。明かりは床に敷く
      const a = (s.dir * Math.PI * 2) / STACK_STYLE.dirs;
      const [wx, wy] = d.wall!;
      const back = (d.cell[0] - wx) * Math.sin(a) + (d.cell[1] - wy) * Math.cos(a) < -0.5;
      const hidden = !seen.has(w) || back;
      decor.push({ id: `dec${i}`, src: "gen:dgn:torch", x: d.x, y: d.y, z: TORCH_Z, face: d.face, hidden });
      decor.push({
        id: `glow${i}`,
        src: `gen:dgn:glow:${t}`,
        ...cellToScene(n, ...d.cell),
        face: d.face,
        layer: "floor",
        z: FLOOR_H - 1,
        hidden: hidden || !seen.has(k), // 火の見えない明かりは、床の汚れに見える
        line: false,
      });
      return;
    }
    const low = d.kind === "rubble";
    decor.push({
      id: `dec${i}`,
      src: `gen:dgn:${d.kind}:${t}`,
      x: d.x,
      y: d.y,
      face: d.face,
      z: low ? FLOOR_H - 1 : FLOOR_H,
      ...(low ? { layer: "floor" as const } : { shadow: 4 }),
      hidden: !seen.has(k) || busy.has(k),
    });
  });

  // 行き先の印・カメラの見る点はいつも置いて、hidden で出し消しする
  const mk = s.mark ?? [0, 0];
  const items: StageItem[] = [
    ...floors,
    ...decor.filter((d) => d.layer === "floor"),
    ...walls,
    ...decor.filter((d) => d.layer !== "floor"),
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
    sky: THEMES[t].sky,
    items,
  };
}

// ---------------------------------------------------------------------------
// 形（gen:dgn:...）
// ---------------------------------------------------------------------------

/**
 * 階ごとの色の組。決めごと: 床がいちばん明るく（迷路が読める）、壁の上面はいちばん暗く（塊に見える）、壁の側面はその間。
 * 1 回の潜行（最大 5 階）で順に替わる（themeOf）。形は同じで色だけ替える
 */
export const THEMES = [
  // 1 階: 青い石の回廊（今の一人称の壁の青を引き継ぐ）
  {
    floorA: "#8b94b8", floorB: "#838cb0", grout: "#666f96", speck: "#a3abcc",
    top: "#1b2250", topSpeck: "#252d63", side: "#34468c", side2: "#3b4f9a", mortar: "#222f66", lip: "#5a6fbf",
    accent: "#8fc4f0", sky: "radial-gradient(circle at 50% 45%, #1a2152, #070a1f 75%)",
  },
  // 2 階: 苔むした石
  {
    floorA: "#8d9f86", floorB: "#86987f", grout: "#677a63", speck: "#a9bf8e",
    top: "#172a20", topSpeck: "#22402e", side: "#38574a", side2: "#3f6152", mortar: "#233a30", lip: "#5e8a5a",
    accent: "#9be37a", sky: "radial-gradient(circle at 50% 45%, #163328, #050f0b 75%)",
  },
  // 3 階: 砂岩
  {
    floorA: "#b29d80", floorB: "#aa957a", grout: "#88755d", speck: "#c8b496",
    top: "#2a1c13", topSpeck: "#3a281b", side: "#6b4b36", side2: "#77553d", mortar: "#452f21", lip: "#9a7352",
    accent: "#ffc45a", sky: "radial-gradient(circle at 50% 45%, #3a2616, #110a05 75%)",
  },
  // 4 階: 紫の水晶の洞
  {
    floorA: "#968ab2", floorB: "#8e83aa", grout: "#706596", speck: "#b3a6d6",
    top: "#20163f", topSpeck: "#3a2670", side: "#47377a", side2: "#503f88", mortar: "#2d2252", lip: "#7a62c4",
    accent: "#d58cff", sky: "radial-gradient(circle at 50% 45%, #2a1a4f, #0b0619 75%)",
  },
  // 5 階: 熾火の底（壁の上面にひび割れの赤）
  {
    floorA: "#9e8884", floorB: "#96807c", grout: "#76605c", speck: "#b89a92",
    top: "#241010", topSpeck: "#c2421f", side: "#5a2c2a", side2: "#653230", mortar: "#3a1816", lip: "#8c4a3c",
    accent: "#ff7a3d", sky: "radial-gradient(circle at 50% 45%, #3d1410, #120403 75%)",
  },
] as const;
export const themeIndex = (t: number) => ((Math.floor(t) % THEMES.length) + THEMES.length) % THEMES.length;
/** 潜行の何階目（1 始まり）→ 色の組 */
export const themeOf = (floor: number) => themeIndex(Math.max(1, floor) - 1);

/** 出来事などの色（階で変えない） */
const C = {
  void: "#0b1130",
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
  iron: "#3a3f55",
  clay: "#b0643c",
  clay2: "#8c4a2a",
  bone: "#e6dcc4",
};

/** 2 色を混ぜる（a に b を k だけ） */
function mix(a: string, b: string, k: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i] - v) * k).toString(16).padStart(2, "0")).join("")}`;
}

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

function floorVox(kind: number, t: number): [Vox, Palette] {
  const T = THEMES[t];
  const v = new Vox(CELL, CELL, FLOOR_H);
  const [p, c] = pal();
  // 陰影は付けない（flat）。ブロックごとに縁が明るく・暗くなると、並べたときに格子が浮く
  v.box(0, 0, 0, CELL - 1, CELL - 1, FLOOR_H - 1, c(kind ? T.floorB : T.floorA), 1);
  // 上の面: 4 枚の敷石（目地）と、ところどころの粒
  const top = FLOOR_H - 1;
  for (let i = 0; i < CELL; i++)
    for (let j = 0; j < CELL; j++) {
      if (i === 0 || j === 0 || i === CELL / 2 || j === CELL / 2) v.set(i, j, top, c(T.grout), 1);
      else if ((i * 7 + j * 13) % 11 === 0) v.set(i, j, top, c(T.speck), 1);
    }
  return [v, p];
}

function wallVox(h: number, t: number): [Vox, Palette] {
  const T = THEMES[t];
  const v = new Vox(CELL, CELL, h);
  const [p, c] = pal();
  // 色は全部そのまま（flat）。陰影を付けると 1 ブロックごとに縁が明るく・暗くなり、並べたときに格子に見える
  for (let z = 0; z < h; z++)
    for (let y = 0; y < CELL; y++)
      for (let x = 0; x < CELL; x++) {
        const edge = x === 0 || y === 0 || x === CELL - 1 || y === CELL - 1;
        // 上面: 暗い石。縁取りも付けない（並べたブロックがひと続きの塊に見える）。ところどころに粒
        if (z === h - 1) {
          const sp = (x * 5 + y * 11 + ((x * y) % 7)) % (t === 4 ? 41 : 23) === 0;
          v.set(x, y, z, c(sp ? T.topSpeck : T.top), 1);
          continue;
        }
        if (!edge) {
          v.set(x, y, z, c(T.side), 1);
          continue;
        }
        // 側面のいちばん上の段は明るい笠石（上面と側面の境目がはっきりする）
        if (z === h - 2) {
          v.set(x, y, z, c(T.lip), 1);
          continue;
        }
        // 側面はレンガ（横 8・縦 3。段ごとに半分ずらす）。下ほど少し暗く（床に沈んで見える）
        const fromTop = h - 3 - z;
        const row = Math.floor(fromTop / 3);
        const along = x === 0 || x === CELL - 1 ? y : x;
        const mortar = fromTop % 3 === 2 || (along + (row % 2) * 4) % 8 === 0;
        const col = mortar ? T.mortar : row % 2 ? T.side2 : T.side;
        v.set(x, y, z, c(z < 2 ? mix(col, T.top, 0.35) : col), 1);
      }
  return [v, p];
}

function stairsVox(t: number): [Vox, Palette] {
  // 床の高さに、奥へ向かってだんだん暗くなる段（下へ続いて見える）
  const T = THEMES[t];
  const v = new Vox(CELL, CELL, FLOOR_H);
  const [p, c] = pal();
  const steps = [0.15, 0.35, 0.55, 0.75, 0.9].map((k) => mix(T.floorA, "#05060f", k));
  v.box(0, 0, 0, CELL - 1, CELL - 1, FLOOR_H - 1, c(T.grout));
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

function torchVox(): [Vox, Palette] {
  // 壁の留め金（奥 = y 0）から手前へ斜めに出た柄と、その先の炎。手前 = +y（face で通路のほうへ向ける）
  const v = new Vox(5, 5, 9);
  const [p, c] = pal();
  v.box(1, 0, 1, 3, 0, 2, c(C.iron));
  v.box(2, 1, 2, 2, 1, 3, c(C.log));
  v.box(2, 2, 3, 2, 2, 4, c(C.log));
  v.blob(2.5, 2.5, 6, 1.6, 1.6, 2.2, c(C.flame), 2);
  v.box(2, 2, 6, 2, 2, 8, c(C.flame2), 1);
  return [v, p];
}

function glowVox(t: number): [Vox, Palette] {
  // たいまつの明かり: 床の上に、壁ぎわ（奥 = y 0）のまん中を中心にした暖色の輪。内側は塗りつぶし、外側は点を散らしてぼかす
  const T = THEMES[t];
  const v = new Vox(CELL, CELL, 1);
  const [p, c] = pal();
  // 床を少し明るく・あたたかくするだけ（橙を濃く塗ると、床の汚れや砂だまりに見えた）
  const tone = (base: string, k: number) => c(mix(base, "#fff0c4", k));
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL; x++) {
      const d = Math.hypot(x + 0.5 - CELL / 2, (y + 0.5) * 1.2) / CELL; // 留め金の真下からの近さ
      if (d >= 0.5) continue;
      const k = d < 0.3 ? 0.22 : 0.11;
      const grout = x === 0 || y === 0 || x === CELL / 2 || y === CELL / 2;
      const speck = !grout && (x * 7 + y * 13) % 11 === 0;
      v.set(x, y, 0, tone(grout ? T.grout : speck ? T.speck : T.floorA, k), 1);
    }
  return [v, p];
}

function potVox(t: number): [Vox, Palette] {
  const v = new Vox(8, 8, 9);
  const [p, c] = pal();
  const body = c(C.clay),
    dark = c(C.clay2),
    band = c(mix(C.clay, THEMES[t].accent, 0.35));
  v.blob(4, 4, 3.6, 3.6, 3.6, 3.7, body, 2);
  v.box(2, 2, 7, 5, 5, 8, body);
  v.box(3, 3, 8, 4, 4, 8, c("#2a160c")); // 口
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) if (v.get(x, y, 4)) v.set(x, y, 4, band);
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) if (v.get(x, y, 0)) v.set(x, y, 0, dark);
  return [v, p];
}

function rubbleVox(t: number): [Vox, Palette] {
  // 崩れた石と、小さな骨（床に敷く低さ）
  const T = THEMES[t];
  const v = new Vox(10, 8, 3);
  const [p, c] = pal();
  const st = c(T.side2),
    st2 = c(T.lip);
  v.blob(2.5, 2.5, 0.8, 2.2, 1.8, 1.4, st, 2.5);
  v.blob(6.5, 5, 0.6, 1.6, 1.4, 1.1, st2, 2.5);
  v.box(8, 1, 0, 9, 1, 0, st);
  const bone = c(C.bone);
  v.box(4, 6, 0, 8, 6, 0, bone);
  v.set(4, 7, 0, bone);
  v.set(8, 5, 0, bone);
  return [v, p];
}

function crystalVox(t: number): [Vox, Palette] {
  // 隅から生えた結晶（階の差し色）。3 本の柱を斜めに
  const T = THEMES[t];
  const v = new Vox(8, 8, 12);
  const [p, c] = pal();
  const a = c(T.accent),
    hi = c(mix(T.accent, "#ffffff", 0.55)),
    lo = c(mix(T.accent, "#000000", 0.35));
  const spike = (x: number, y: number, h: number, lean: number) => {
    for (let z = 0; z < h; z++) {
      const r = z < h - 2 ? 1 : 0;
      const ox = Math.round(x + (z * lean) / h);
      v.box(ox - r, y - r, z, ox + r - (r ? 1 : 0), y + r - (r ? 1 : 0), z, z === h - 1 ? hi : z < 2 ? lo : a);
    }
  };
  spike(3, 4, 11, 0);
  spike(5, 3, 8, 2);
  spike(2, 6, 6, -1);
  return [v, p];
}

/** StageScene の gen。ダンジョンの "gen:dgn:..." を起こす（それ以外は null） */
export function genDungeonVox(src: string): [Vox, Palette] | null {
  const [g, ns, kind, arg, arg2] = src.split(":");
  if (g !== "gen" || ns !== "dgn") return null;
  const t = themeIndex(Number((kind === "floor" || kind === "wall" ? arg2 : arg) ?? 0) || 0);
  switch (kind) {
    case "void": {
      const v = new Vox(1, 1, 1);
      v.set(0, 0, 0, 1);
      return [v, [null, C.void]];
    }
    case "floor":
      return floorVox(Number(arg) || 0, t);
    case "wall":
      return wallVox(Math.max(3, Number(arg) || WALL_H), t);
    case "stairs":
      return stairsVox(t);
    case "torch":
      return torchVox();
    case "glow":
      return glowVox(t);
    case "pot":
      return potVox(t);
    case "rubble":
      return rubbleVox(t);
    case "crystal":
      return crystalVox(t);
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
