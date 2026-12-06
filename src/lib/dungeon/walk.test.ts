import { describe, expect, it } from "vitest";
import { createDiveState, enterFloor, doMove, type DiveState } from "./session";
import { cellKey, isOpen, type Facing, type FloorMap } from "./map";
import { findPath, pathDirs } from "./map3d";
import { walkPath, MAX_PATH, isFacing } from "./walk";

function seeded(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function exploring(seed = 1): DiveState {
  const s = createDiveState({
    baseDepth: 5,
    stats: { maxHp: 80, maxSp: 5, atk: 12, def: 5 },
    hasReportShield: false,
    firstDive: false,
    items: [],
  });
  return { ...enterFloor(s, seeded(seed)), phase: "EXPLORE" } as DiveState;
}
const allCells = (m: FloorMap) => new Set(m.cells.flatMap((r, y) => [...r].map((_, x) => cellKey(x, y))));

describe("walkPath", () => {
  it("1 歩ずつ doMove と同じ結果になる（何も無い道なら最後まで歩く）", () => {
    const st = exploring(1);
    const m = st.map!;
    // 出来事を全部よけて行ける、入口からいちばん遠い通路
    const stop = new Set(Object.keys(m.events));
    let best: [number, number][] = [];
    for (let y = 0; y < m.n; y++)
      for (let x = 0; x < m.n; x++) {
        if (!isOpen(m, x, y) || stop.has(cellKey(x, y))) continue;
        const p = findPath(m, [m.x, m.y], [x, y], allCells(m), stop);
        if (p && p.length > best.length) best = p;
      }
    expect(best.length).toBeGreaterThan(2);
    const dirs = pathDirs([m.x, m.y], best);
    const { state, walked } = walkPath(st, dirs, seeded(2));
    expect(walked).toEqual(best);
    expect([state.map!.x, state.map!.y]).toEqual(best.at(-1));
    expect(state.phase).toBe("EXPLORE");
    let one = st;
    const r = seeded(2);
    for (const d of dirs) one = doMove(one, { dir: d, facing: d }, r);
    expect(state.map!.seen.sort()).toEqual(one.map!.seen.sort());
  });

  it("出来事のマスで止まる（その先は歩かない）", () => {
    const st = exploring(3);
    const m = st.map!;
    // ほかの出来事を通らずに行ける出来事
    const reach = Object.keys(m.events)
      .filter((k) => m.events[k] !== "STAIRS")
      .map((k) => {
        const [x, y] = k.split(",").map(Number);
        const others = new Set(Object.keys(m.events).filter((o) => o !== k));
        return { x, y, p: findPath(m, [m.x, m.y], [x, y], allCells(m), others) };
      })
      .find((e) => e.p)!;
    const { x: ex, y: ey, p } = { ...reach, p: reach.p! };
    // 出来事のマスの先にもう 1 歩足しても、そこで止まる
    const dirs = [...pathDirs([m.x, m.y], p), 0, 1, 2, 3] as Facing[];
    const { state, walked } = walkPath(st, dirs, seeded(5));
    expect(walked.at(-1)).toEqual([ex, ey]);
    expect(state.phase).not.toBe("EXPLORE");
  });

  it("数マスずつ区切って送っても、まとめて歩いたときと同じ（歩いている途中のタップで区切る）", () => {
    for (const seed of [1, 3, 7, 11]) {
      const st = exploring(seed);
      const m = st.map!;
      // 出来事をよけずに、入口からいちばん遠いマスへ（途中の出来事で止まることもある）
      let best: [number, number][] = [];
      for (let y = 0; y < m.n; y++)
        for (let x = 0; x < m.n; x++) {
          const p = isOpen(m, x, y) ? findPath(m, [m.x, m.y], [x, y], allCells(m)) : null;
          if (p && p.length > best.length) best = p;
        }
      const dirs = pathDirs([m.x, m.y], best);
      const whole = walkPath(st, dirs, seeded(seed));
      let cur = st;
      const walked: [number, number][] = [];
      const r = seeded(seed);
      for (let i = 0; i < dirs.length && cur.phase === "EXPLORE"; i += 2) {
        const part = walkPath(cur, dirs.slice(i, i + 2), r);
        cur = part.state;
        walked.push(...part.walked);
        if (part.walked.length < dirs.slice(i, i + 2).length) break;
      }
      expect(walked).toEqual(whole.walked);
      expect(cur.phase).toBe(whole.state.phase);
      expect([cur.map!.x, cur.map!.y]).toEqual([whole.state.map!.x, whole.state.map!.y]);
      expect(cur.hp).toBe(whole.state.hp);
      expect(cur.map!.events).toEqual(whole.state.map!.events);
    }
  });

  it("壁に当たったら止まる", () => {
    const st = exploring(1);
    const m = st.map!;
    const wall = ([0, 1, 2, 3] as Facing[]).find((d) => !isOpen(m, m.x + [0, 1, 0, -1][d], m.y + [-1, 0, 1, 0][d]))!;
    const { state, walked } = walkPath(st, [wall, wall], seeded(1));
    expect(walked).toEqual([]);
    expect([state.map!.x, state.map!.y]).toEqual([m.x, m.y]);
  });

  it("探索中でなければ歩かない・歩数には上限がある", () => {
    const st = { ...exploring(1), phase: "EVENT" as const };
    expect(walkPath(st, [1], seeded(1)).walked).toEqual([]);
    expect(MAX_PATH).toBeGreaterThanOrEqual(11 * 2);
  });

  it("isFacing は 0〜3 の整数だけ", () => {
    expect([0, 1, 2, 3].every(isFacing)).toBe(true);
    expect([4, -1, 1.5, "1", null].some(isFacing)).toBe(false);
  });
});
