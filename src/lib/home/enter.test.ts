import { describe, expect, it } from "vitest";
import {
  LIVING_START_DIR,
  arrivalFrom,
  backToIslandHref,
  enterHomeHref,
  islandDirFromRoom,
  parseDir,
  roomDirFromIsland,
} from "./enter";

describe("島の家 ⇔ リビングの向き", () => {
  it("島を回していなければ、部屋は最初の斜めの向き", () => {
    expect(roomDirFromIsland(0)).toBe(LIVING_START_DIR);
  });
  it("島で回した分だけ部屋も回っていて、戻ると同じ向きの島", () => {
    for (let d = 0; d < 8; d++) {
      const r = roomDirFromIsland(d);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(8);
      expect(islandDirFromRoom(r)).toBe(d);
    }
    expect(roomDirFromIsland(7)).toBe((7 + LIVING_START_DIR) % 8);
  });
  it("行き先の URL", () => {
    expect(enterHomeHref(3)).toBe("/home?from=island&dir=3#living");
    expect(backToIslandHref(LIVING_START_DIR)).toBe("/?from=home&dir=0");
  });
});

describe("URL の読み取り", () => {
  it("dir は 0〜7 の整数だけ", () => {
    expect(parseDir("0")).toBe(0);
    expect(parseDir("7")).toBe(7);
    for (const v of ["8", "-1", "1.5", "", "a", undefined, ["1"]]) expect(parseDir(v)).toBeNull();
  });
  it("from が合うときだけ着いた扱い（dir が変なら 0）", () => {
    expect(arrivalFrom({ from: "island", dir: "2" }, "island")).toEqual({ dir: 2 });
    expect(arrivalFrom({ from: "island", dir: "x" }, "island")).toEqual({ dir: 0 });
    expect(arrivalFrom({ from: "home", dir: "2" }, "island")).toBeNull();
    expect(arrivalFrom({}, "home")).toBeNull();
  });
});
