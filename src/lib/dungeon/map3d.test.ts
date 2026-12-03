import { describe, expect, it } from "vitest";
import { generateFloor, cellKey, isOpen, visibleFrom, type FloorMap } from "./map";
import {
  CELL,
  battleSpots,
  cellToScene,
  dungeonLayout,
  facingToScreen,
  findPath,
  genDungeonVox,
  isCutaway,
  pathDirs,
  sceneToCell,
  screenToFacing,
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

describe("isCutaway", () => {
  it("手前の近くの壁だけ低くする（奥と横は低くしない）", () => {
    expect(isCutaway(0, CELL, 0)).toBe(true);
    expect(isCutaway(0, -CELL, 0)).toBe(false);
    expect(isCutaway(CELL * 2, 0, 0)).toBe(false);
    expect(isCutaway(0, CELL * 4, 0)).toBe(false);
  });
  it("回すと手前の向きも回る", () => {
    // 90° 回すと、さっきの横が手前になる
    const hits = [0, 2, 4, 6].map((d) => isCutaway(CELL, 0, d));
    expect(hits.filter(Boolean)).toHaveLength(1);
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
  it("カットアウェイの壁は高い壁か低い壁のどちらか一方だけ出す", () => {
    for (const w of L.items.filter((i) => i.id.startsWith("w"))) {
      const low = L.items.find((i) => i.id === `l${w.id.slice(1)}`)!;
      if (!w.hidden || !low.hidden) expect(!!w.hidden).not.toBe(!!low.hidden);
    }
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
      "gen:dgn:floor:1",
      "gen:dgn:wall:18",
      "gen:dgn:wall:4",
      "gen:dgn:stairs",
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
