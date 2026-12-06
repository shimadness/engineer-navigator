import { describe, expect, it } from "vitest";
import { generateFloor, cellKey, isOpen, visibleFrom, type FloorMap } from "./map";
import {
  CELL,
  WALL_H,
  battleSpots,
  THEMES,
  cellToScene,
  decorOf,
  dungeonLayout,
  facingToScreen,
  findPath,
  genDungeonVox,
  pathDirs,
  routeTo,
  sceneToCell,
  screenToFacing,
  steppedOnHidden,
  tapGoal,
  themeOf,
} from "./map3d";
import { project } from "@/lib/stack/scene";

const rng = (seed: number) => {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
};

// 手で書いた小さな迷路（# 壁 / . 通路）
const tiny: FloorMap = {
  n: 7,
  cells: ["#######", "#.....#", "#.###.#", "#.#...#", "#.#.###", "#...#.#", "#######"],
  x: 1,
  y: 1,
  facing: 1,
  seen: [],
  events: { "5,1": "TREASURE", "3,5": "STAIRS" },
  stairs: [3, 5],
};
const all = (m: Pick<FloorMap, "cells">) => new Set(m.cells.flatMap((r, y) => [...r].map((_, x) => cellKey(x, y))));

describe("cellToScene / sceneToCell", () => {
  it("行き来すると元のマスに戻る", () => {
    for (const [x, y] of [
      [0, 0],
      [5, 3],
      [10, 10],
    ]) {
      const p = cellToScene(11, x, y);
      expect(sceneToCell(11, p.x, p.y)).toEqual([x, y]);
    }
  });
  it("迷路のまん中が場面の原点", () => {
    expect(cellToScene(11, 5, 5)).toEqual({ x: 0, y: 0 });
    expect(cellToScene(11, 6, 5).x).toBe(CELL);
  });
});

describe("findPath", () => {
  it("見たことのある通路を通って行き先まで（今いるマスは含まない）", () => {
    const p = findPath(tiny, [1, 1], [3, 5], all(tiny))!;
    expect(p.at(-1)).toEqual([3, 5]);
    expect(p[0]).not.toEqual([1, 1]);
    for (const [x, y] of p) expect(isOpen(tiny, x, y)).toBe(true);
  });
  it("見ていないマスは通らない", () => {
    expect(findPath(tiny, [1, 1], [3, 5], new Set(visibleFrom(tiny, 1, 1)))).toBeNull();
  });
  it("出来事のマスは通り抜けない（そこが行き先なら入る）", () => {
    const stop = new Set(["5,1", "3,4"]);
    expect(findPath(tiny, [1, 1], [5, 2], all(tiny), stop)).toBeNull();
    expect(findPath(tiny, [1, 1], [5, 2], all(tiny), new Set(["5,1"]))).not.toBeNull(); // 回り道があれば行く
    expect(findPath(tiny, [1, 1], [5, 1], all(tiny), stop)!.at(-1)).toEqual([5, 1]);
  });
  it("壁はタップしても行けない", () => {
    expect(findPath(tiny, [1, 1], [2, 2], all(tiny))).toBeNull();
  });
});

describe("routeTo", () => {
  it("出来事を通らない道があれば、それで行き先まで", () => {
    const p = routeTo(tiny, [1, 1], [5, 3], all(tiny), new Set(["5,1"]))!;
    expect(p.at(-1)).toEqual([5, 3]);
    expect(p.some(([x, y]) => x === 5 && y === 1)).toBe(false);
  });
  it("通らずに行けなければ、近い道の最初の出来事のマスまで（そこで止まる）", () => {
    expect(routeTo(tiny, [1, 1], [5, 3], all(tiny), new Set(["5,1", "3,5"]))).toEqual([
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 1],
    ]);
  });
  it("今いるマスなら []・行けなければ null", () => {
    expect(routeTo(tiny, [1, 1], [1, 1], all(tiny), new Set())).toEqual([]);
    expect(routeTo(tiny, [1, 1], [2, 2], all(tiny), new Set())).toBeNull();
  });
});

describe("tapGoal", () => {
  const at = (x: number, y: number, dx = 0, dy = 0) => {
    const c = cellToScene(tiny.n, x, y);
    return { x: c.x + dx * CELL, y: c.y + dy * CELL };
  };
  it("歩ける見えたマスはそのまま", () => {
    expect(tapGoal(tiny, all(tiny), at(3, 3, 0.2, -0.2))).toEqual([3, 3]);
  });
  it("壁を押したら、押した点にいちばん近いとなりの通路", () => {
    expect(tapGoal(tiny, all(tiny), at(2, 2, -0.3, 0))).toEqual([1, 2]);
    expect(tapGoal(tiny, all(tiny), at(2, 2, 0, -0.3))).toEqual([2, 1]);
    expect(tapGoal(tiny, all(tiny), at(2, 2, 0.3, 0.3))).toEqual([3, 3]);
  });
  it("見えていないマスは行き先にしない（まわりにも見えたマスが無ければ null）", () => {
    const seen = new Set(["1,1", "2,1"]);
    expect(tapGoal(tiny, seen, at(1, 5))).toBeNull();
    expect(tapGoal(tiny, seen, at(1, 3))).toBeNull();
    // 見えたマスのとなりなら、見えたマスまで
    expect(tapGoal(tiny, seen, at(1, 2, 0, 0.2))).toEqual([1, 1]);
  });
});

describe("pathDirs", () => {
  it("道を 1 歩ごとの向き（0 = 北）にする", () => {
    expect(pathDirs([1, 1], [
      [2, 1],
      [2, 2],
      [1, 2],
      [1, 1],
    ])).toEqual([1, 2, 3, 0]);
  });
  it("つながっていない所で切る", () => {
    expect(pathDirs([1, 1], [
      [2, 1],
      [4, 1],
    ])).toEqual([1]);
  });
});

describe("screenToFacing / facingToScreen", () => {
  it("回していなければ画面の上 = 北", () => {
    expect([0, 1, 2, 3].map((s) => screenToFacing(s as 0, 0))).toEqual([0, 1, 2, 3]);
  });
  it("90° 回すと画面の上 = 西", () => {
    expect(screenToFacing(0, 2)).toBe(3);
    expect(screenToFacing(0, 4)).toBe(2);
    expect(screenToFacing(0, 6)).toBe(1);
  });
  it("行って戻ると元の向き", () => {
    for (const dir of [0, 2, 4, 6])
      for (const s of [0, 1, 2, 3] as const) expect(facingToScreen(screenToFacing(s, dir), dir)).toBe(s);
  });
});

describe("battleSpots", () => {
  it("どの向きでも、画面で主役が左・敵が右", () => {
    for (let dir = 0; dir < 8; dir++) {
      const s = battleSpots(11, [5, 5], dir);
      expect(project(s.hero, dir).x).toBeLessThan(project(s.foe, dir).x);
    }
  });
});

describe("dungeonLayout", () => {
  const map = generateFloor({ rng: rng(3), boss: true, firstDive: true });
  const seen = new Set(map.seen);
  const objects = Object.entries(map.events)
    .filter(([, k]) => k !== "TRAP")
    .map(([k, kind]) => {
      const [x, y] = k.split(",").map(Number);
      return { x, y, kind };
    });
  const scene = {
    map: { ...map, objects },
    seen,
    hero: { ...cellToScene(map.n, map.x, map.y), face: 0, src: "/stack/avatar/egg.vox" },
    dir: 0,
  };
  const L = dungeonLayout(scene);
  it("通路のマスには床が 1 枚ずつ。見ていないマスは隠す", () => {
    const floors = L.items.filter((i) => /^f\d/.test(i.id));
    const open = map.cells.join("").split("").filter((c) => c === ".").length;
    expect(floors).toHaveLength(open);
    expect(floors.filter((f) => !f.hidden).length).toBeLessThan(open);
  });
  it("見えていない出来事の枠は隠す。見えている物だけ出す", () => {
    const shown = L.items.filter((i) => /^(ENCOUNTER|BOSS|TREASURE|REST|STAIRS|OPENED)/.test(i.id) && !i.hidden);
    for (const it of shown) expect(seen.has(cellKey(...sceneToCell(map.n, it.x, it.y)))).toBe(true);
  });
  it("見えるマスが増えても、物の顔ぶれ（id と src）は変わらない（絵を読み直さない）", () => {
    const L2 = dungeonLayout({ ...scene, seen: all(map) });
    const key = (l: typeof L) => l.items.map((i) => `${i.id}:${i.src}`).join("|");
    expect(key(L2)).toBe(key(L));
    expect(L2.items.filter((i) => /^(ENCOUNTER|BOSS|TREASURE|STAIRS)/.test(i.id) && !i.hidden).length).toBeGreaterThan(0);
  });
  it("罠は置かない（見えないまま）", () => {
    expect(L.items.some((i) => i.id.startsWith("TRAP"))).toBe(false);
  });
  it("壁はどこも同じ高さ。主役が歩いても壁の出し消しは変わらない（12/6 にカットアウェイをやめた）", () => {
    const walls = (l: typeof L) => l.items.filter((i) => i.src.startsWith("gen:dgn:wall:"));
    expect(walls(L).every((w) => w.src === `gen:dgn:wall:${WALL_H}:0`)).toBe(true);
    const sees = all(map);
    const at = (x: number, y: number, dir: number) =>
      walls(dungeonLayout({ ...scene, seen: sees, dir, hero: { ...scene.hero, ...cellToScene(map.n, x, y) } }))
        .map((w) => `${w.id}:${!!w.hidden}`)
        .join("|");
    const base = at(map.x, map.y, 0);
    for (let y = 0; y < map.n; y++)
      for (let x = 0; x < map.n; x++) if (isOpen(map, x, y)) for (const d of [0, 2, 4, 6]) expect(at(x, y, d)).toBe(base);
  });
  it("開ける宝箱・正体を隠した影は、いつも置いて出し消しする（顔ぶれは変わらない）", () => {
    const ids = (l: typeof L) => l.items.filter((i) => /^(box|veil)\d$/.test(i.id));
    expect(ids(L).map((i) => i.id)).toEqual(["box0", "box1", "veil0", "veil1"]);
    expect(ids(L).every((i) => i.hidden)).toBe(true);
    const spot = { x: 30, y: 6, face: 2 };
    const shown = (l: typeof L) => ids(l).filter((i) => !i.hidden).map((i) => i.id);
    expect(shown(dungeonLayout({ ...scene, chest: { ...spot, open: false } }))).toEqual(["box0"]);
    const opened = dungeonLayout({ ...scene, chest: { ...spot, open: true } });
    expect(shown(opened)).toEqual(["box1"]);
    expect(opened.items.find((i) => i.id === "box1")).toMatchObject({ x: 30, y: 6 });
    const foe = { src: "/dungeon/vox/x.vox", ...spot };
    const veiled = dungeonLayout({ ...scene, foe: { ...foe, veil: 1 } });
    expect(shown(veiled)).toEqual(["veil1"]);
    expect(veiled.items.find((i) => i.id === "foe")!.hidden).toBe(true);
    const unveiled = dungeonLayout({ ...scene, foe });
    expect(shown(unveiled)).toEqual([]);
    expect(unveiled.items.find((i) => i.id === "foe")!.hidden).toBeFalsy();
  });
  it("戦闘中は出会ったマスのまん中を見る", () => {
    const b = dungeonLayout({ ...scene, focus: { x: 10, y: 20 }, foe: { src: "/dungeon/vox/x.vox", x: 0, y: 0, face: 0 } });
    expect(b.follow).toBe("focus");
    expect(b.items.find((i) => i.id === "focus")).toMatchObject({ x: 10, y: 20, hidden: true });
    expect(b.items.some((i) => i.id === "foe")).toBe(true);
  });
});

describe("genDungeonVox", () => {
  it("ダンジョンの形を全部起こせる", () => {
    for (const src of [
      "gen:dgn:void",
      "gen:dgn:floor:0",
      "gen:dgn:floor:1:4",
      "gen:dgn:wall:10",
      "gen:dgn:wall:4:2",
      "gen:dgn:stairs",
      "gen:dgn:stairs:3",
      "gen:dgn:torch",
      "gen:dgn:glow:1",
      "gen:dgn:pot:2",
      "gen:dgn:rubble:3",
      "gen:dgn:crystal:4",
      "gen:dgn:chest:0",
      "gen:dgn:chest:1",
      "gen:dgn:shade:0",
      "gen:dgn:shade:1",
      "gen:dgn:fire",
      "gen:dgn:mark",
    ]) {
      const g = genDungeonVox(src);
      expect(g, src).not.toBeNull();
      expect(g![0].count(), src).toBeGreaterThan(0);
    }
  });
  it("ほかの場面の src は起こさない", () => {
    expect(genDungeonVox("gen:floor:wood:10x10")).toBeNull();
  });
});

describe("階ごとの色", () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  it("どの階も、床がいちばん明るく、壁の上面がいちばん暗い（壁の上が床に見えない）", () => {
    for (const T of THEMES) {
      expect(lum(T.floorA)).toBeGreaterThan(lum(T.side) + 40);
      expect(lum(T.floorB)).toBeGreaterThan(lum(T.lip));
      expect(lum(T.side)).toBeGreaterThan(lum(T.top));
    }
  });
  it("潜行の 1〜5 階で 5 つの色を順に使い、6 階目からは繰り返す", () => {
    expect([1, 2, 3, 4, 5].map(themeOf)).toEqual([0, 1, 2, 3, 4]);
    expect(themeOf(6)).toBe(0);
    expect(themeOf(0)).toBe(0);
  });
  it("色の組は床・壁の src に入る（階が変われば絵も変わる）", () => {
    const map = generateFloor({ rng: rng(5), boss: false, firstDive: false });
    const objects: { x: number; y: number; kind: "STAIRS" }[] = [];
    const base = { map: { ...map, objects }, seen: new Set(map.seen), hero: { x: 0, y: 0, face: 0, src: "/x.vox" }, dir: 0 };
    const srcs = (t: number) => new Set(dungeonLayout({ ...base, theme: t }).items.map((i) => i.src));
    expect(srcs(0).has("gen:dgn:floor:0:0")).toBe(true);
    expect(srcs(3).has("gen:dgn:wall:10:3")).toBe(true);
    // 壁と床は線を引かない（ブロックの境目に格子が出ない）
    const L = dungeonLayout(base);
    expect(L.items.filter((i) => /^[fwl]\d/.test(i.id)).every((i) => i.line === false)).toBe(true);
  });
});

describe("decorOf（飾り）", () => {
  const maps = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => generateFloor({ rng: rng(seed), boss: false, firstDive: seed === 1 }));
  it("同じ迷路なら同じ所に置く（読み直しても動かない）", () => {
    for (const m of maps) expect(decorOf(m)).toEqual(decorOf({ n: m.n, cells: [...m.cells] }));
  });
  it("たいまつは通路に面した壁に付け、1 本は入口のそば。互いに離す", () => {
    for (const m of maps) {
      const torches = decorOf(m).filter((d) => d.kind === "torch");
      expect(torches.length).toBeGreaterThan(1);
      for (const t of torches) {
        expect(isOpen(m, ...t.cell)).toBe(true);
        expect(isOpen(m, ...t.wall!)).toBe(false);
        expect(Math.abs(t.cell[0] - t.wall![0]) + Math.abs(t.cell[1] - t.wall![1])).toBe(1);
      }
      expect(torches.some((t) => Math.max(...t.cell) <= 2)).toBe(true);
      for (const a of torches)
        for (const b of torches)
          if (a !== b) expect(Math.abs(a.cell[0] - b.cell[0]) + Math.abs(a.cell[1] - b.cell[1])).toBeGreaterThanOrEqual(4);
    }
  });
  it("壺・結晶・がれきは通路のマスの隅に置く。入口と、同じマスの重なりは避ける", () => {
    for (const m of maps) {
      const ds = decorOf(m).filter((d) => d.kind !== "torch");
      expect(new Set(ds.map((d) => d.kind)).size).toBe(3);
      const cells = ds.map((d) => cellKey(...d.cell));
      expect(new Set(cells).size).toBe(cells.length);
      for (const d of ds) {
        expect(isOpen(m, ...d.cell)).toBe(true);
        expect(d.cell).not.toEqual([1, 1]);
        const c = cellToScene(m.n, ...d.cell);
        // まん中（主役が通る所）から外し、マスの外には出さない
        expect(Math.hypot(d.x - c.x, d.y - c.y)).toBeGreaterThan(4);
        expect(Math.max(Math.abs(d.x - c.x), Math.abs(d.y - c.y))).toBeLessThan(CELL / 2);
      }
    }
  });
  it("並べ方: 見ていないマス・出来事が見えているマスの飾りは隠す。顔ぶれは変わらない", () => {
    const m = maps[0];
    const objects = Object.entries(m.events)
      .filter(([, k]) => k !== "TRAP")
      .map(([k, kind]) => {
        const [x, y] = k.split(",").map(Number);
        return { x, y, kind };
      });
    const hero = { ...cellToScene(m.n, m.x, m.y), face: 0, src: "/x.vox" };
    const allSeen = new Set<string>();
    for (let y = 0; y < m.n; y++) for (let x = 0; x < m.n; x++) allSeen.add(cellKey(x, y));
    const a = dungeonLayout({ map: { ...m, objects }, seen: new Set(m.seen), hero, dir: 0 });
    const b = dungeonLayout({ map: { ...m, objects }, seen: allSeen, hero, dir: 0 });
    const ids = (l: typeof a) => l.items.filter((i) => /^(dec|glow)/.test(i.id)).map((i) => `${i.id}:${i.src}`);
    expect(ids(b)).toEqual(ids(a));
    const busy = new Set(objects.map((o) => cellKey(o.x, o.y)));
    for (const it of b.items.filter((i) => i.id.startsWith("dec") && i.src !== "gen:dgn:torch")) {
      const d = decorOf(m)[Number(it.id.slice(3))];
      expect(!!it.hidden).toBe(busy.has(cellKey(...d.cell)));
    }
    expect(a.items.filter((i) => i.id.startsWith("dec")).some((i) => i.hidden)).toBe(true);
  });
  it("たいまつは、壁の裏側（カメラから見て向こう）に回ったら隠す", () => {
    const m = maps[2];
    const allSeen = new Set<string>();
    for (let y = 0; y < m.n; y++) for (let x = 0; x < m.n; x++) allSeen.add(cellKey(x, y));
    const far = { ...cellToScene(m.n, 0, 0), face: 0, src: "/x.vox" };
    const ds = decorOf(m);
    const north = ds.findIndex((d) => d.kind === "torch" && d.wall![1] === d.cell[1] - 1); // 通路の北の壁（南を向く）
    if (north < 0) return;
    const at = (dir: number) =>
      dungeonLayout({ map: { ...m, objects: [] }, seen: allSeen, hero: far, dir }).items.find((i) => i.id === `dec${north}`)!;
    expect(at(0).hidden).toBeFalsy(); // 手前を向いている
    expect(at(4).hidden).toBe(true); // 180° 回すと壁の向こう
  });
});

describe("steppedOnHidden", () => {
  const prev = { x: 1, y: 1, objects: [{ x: 3, y: 1 }] };
  it("見えていない所で出来事が起きたら罠", () => {
    expect(steppedOnHidden(prev, { x: 2, y: 1 }, "EVENT")).toBe(true);
  });
  it("見えている宝箱・休憩所や、出来事が起きないときは違う", () => {
    expect(steppedOnHidden(prev, { x: 3, y: 1 }, "EVENT")).toBe(false);
    expect(steppedOnHidden(prev, { x: 2, y: 1 }, "EXPLORE")).toBe(false);
    expect(steppedOnHidden(prev, { x: 1, y: 1 }, "EVENT")).toBe(false);
    expect(steppedOnHidden(null, { x: 2, y: 1 }, "EVENT")).toBe(false);
  });
});
