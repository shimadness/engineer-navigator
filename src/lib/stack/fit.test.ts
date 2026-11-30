import { describe, expect, it } from "vitest";
import { Vox, bake, outlineOver, shrinkStack } from "./index";

const tower = () => {
  const v = new Vox(10, 6, 38);
  v.box(0, 0, 0, 9, 5, 37, 1);
  return bake(v, [null, "#556677"]);
};

describe("shrinkStack（背の高い物を壁の高さまで縮める）", () => {
  it("上限より高ければ、幅・奥行き・高さを同じ割合で縮める", () => {
    const s = shrinkStack(tower(), 19);
    expect(s.h).toBe(19);
    expect(s.w).toBe(5);
    expect(s.d).toBe(3);
    expect(s.layers).toHaveLength(19);
    expect(s.layers.every((l) => l && l.some((c) => c))).toBe(true);
  });
  it("上限以下ならそのまま", () => {
    const t = tower();
    expect(shrinkStack(t, 38)).toBe(t);
    expect(shrinkStack(t, 50)).toBe(t);
  });
});

describe("outlineOver（隠れたキャラのふちの線の色）", () => {
  const NAVY = "#12235f";
  it("濃い家具（濃い青・黒っぽい灰）の上では白", () => {
    expect(outlineOver(Array(10).fill(0.05), NAVY)).toBe("#ffffff");
    expect(outlineOver(Array(10).fill(0.12), NAVY)).toBe("#ffffff");
  });
  it("明るい木・壁の上では線の色のまま", () => {
    expect(outlineOver(Array(10).fill(0.4), NAVY)).toBe(NAVY);
    expect(outlineOver(Array(10).fill(0.8), NAVY)).toBe(NAVY);
  });
  it("半分以上が明るければ線の色（家具のふちの紺に少しかかっただけでは白にしない）", () => {
    expect(outlineOver([...Array(7).fill(0.5), ...Array(3).fill(0.02)], NAVY)).toBe(NAVY);
  });
  it("下に何も無ければ線の色", () => {
    expect(outlineOver([], NAVY)).toBe(NAVY);
  });
});
