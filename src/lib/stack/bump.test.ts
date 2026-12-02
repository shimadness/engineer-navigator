import { describe, expect, it } from "vitest";
import { BUMP, awayFrom, bumpPose, gapOf, nudgeAway, pairKey, project, wouldTouch, SQUASH_LEVELS } from "./index";

const frames = (side: 1 | -1 = 1, look: "each" | "camera" = "each") =>
  Array.from({ length: 201 }, (_, i) => ({ ms: (BUMP.ms * i) / 200, ...bumpPose((BUMP.ms * i) / 200, side, look) }));

describe("bumpPose", () => {
  it("1 回の長さは 1.5〜2.5 秒", () => {
    expect(BUMP.ms).toBeGreaterThanOrEqual(1500);
    expect(BUMP.ms).toBeLessThanOrEqual(2500);
  });

  it("ぼよーん: はじめは ぎゅっとつぶれて目をつぶり、少し跳ね返る", () => {
    const p0 = bumpPose(0, 1, "each");
    expect(p0.sq).toBeLessThan(1);
    expect(p0.expr).toBe("b");
    const ups = frames().filter((f) => f.ms < 500).map((f) => f.up);
    expect(Math.max(...ups)).toBeGreaterThan(0);
    expect(Math.max(...ups)).toBeLessThanOrEqual(2);
  });

  it("押し戻しは 0 から 1 へ、戻らずに進む", () => {
    const f = frames();
    expect(f[0].push).toBe(0);
    expect(f[f.length - 1].push).toBe(1);
    for (let i = 1; i < f.length; i++) expect(f[i].push).toBeGreaterThanOrEqual(f[i - 1].push);
  });

  it("おっとっと: 左右に揺れて向きが小刻みに変わる。2 体で揺れが逆", () => {
    const a = frames(1).filter((f) => f.ms > 500 && f.ms < 1100);
    const b = frames(-1).filter((f) => f.ms > 500 && f.ms < 1100);
    expect(new Set(a.map((f) => f.wobble))).toEqual(new Set([1, -1]));
    // 向きが何度も変わる
    let changes = 0;
    for (let i = 1; i < a.length; i++) if (a[i].wobble !== a[i - 1].wobble) changes++;
    expect(changes).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < a.length; i++) expect(b[i].wobble).toBe(-a[i].wobble);
  });

  it("にこっ: 顔を見合わせるか、こっちを向いて笑う", () => {
    const each = bumpPose(1400, 1, "each"),
      cam = bumpPose(1400, 1, "camera");
    expect(each).toMatchObject({ expr: "s", camera: false, wobble: 0 });
    expect(cam).toMatchObject({ expr: "s", camera: true });
  });

  it("伸び縮みは決まった段だけ。終わりは元の大きさで地面にいる", () => {
    for (const f of frames()) expect(SQUASH_LEVELS as readonly number[]).toContain(f.sq);
    expect(bumpPose(BUMP.ms, 1, "each")).toMatchObject({ sq: 1, up: 0, push: 1, expr: "n" });
  });
});

describe("ぶつかる判定", () => {
  it("画面の奥行きの向きは、横より遠くで触れる（見下ろしで前後に重なって見えないように）", () => {
    for (const dir of [0, 1, 2, 5]) {
      // 画面の横に reach 離れた所・奥行きに reachDepth 離れた所が、ちょうど 1
      const at = (side: number, depth: number) => {
        // project の逆: 画面の (横, 奥行き) → 床の (x, y)
        const a = (dir * Math.PI * 2) / 8,
          c = Math.cos(a),
          s = Math.sin(a);
        return { x: side * c + depth * s, y: -side * s + depth * c };
      };
      const p = at(BUMP.reach, 0),
        q = at(0, BUMP.reachDepth);
      expect(gapOf(p.x, p.y, dir)).toBeCloseTo(1);
      expect(gapOf(q.x, q.y, dir)).toBeCloseTo(1);
      // 逆の変換が project と合っている
      expect(project({ x: q.x, y: q.y, z: 0 }, dir).depth).toBeCloseTo(BUMP.reachDepth);
    }
  });

  it("近づいて触れるほどになる動きだけ止める（離れる動きは止めない）", () => {
    expect(wouldTouch(20, 0, 10, 0, 0, 0)).toBe(true);
    expect(wouldTouch(20, 0, 15, 0, 0, 0)).toBe(false);
    // もう近い所から離れる
    expect(wouldTouch(5, 0, 6, 0, 0, 0)).toBe(false);
    // もう近い所で、さらに近づく
    expect(wouldTouch(5, 0, 4, 0, 0, 0)).toBe(true);
  });

  it("組の名前はどちらから見ても同じ", () => {
    expect(pairKey("pet:a", "pet:b")).toBe(pairKey("pet:b", "pet:a"));
  });

  it("反対の向きは長さ 1。同じ点なら決めた向き", () => {
    const a = awayFrom(3, 4, 0, 0);
    expect(Math.hypot(a.x, a.y)).toBeCloseTo(1);
    expect(a.x).toBeCloseTo(0.6);
    const s = awayFrom(1, 1, 1, 1, 0);
    expect(s).toEqual({ x: 1, y: 0 });
  });

  it("重なっていたら、少しずつ離れる", () => {
    let p = { x: 1, y: 0 };
    for (let i = 0; i < 20; i++) p = nudgeAway(p.x, p.y, 0, 0, 0.7);
    expect(Math.hypot(p.x, p.y)).toBeGreaterThan(BUMP.reach);
  });
});
