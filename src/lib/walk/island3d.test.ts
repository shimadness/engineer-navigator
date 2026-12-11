import { describe, expect, it } from "vitest";
import {
  AFTER_EVENT,
  ISLAND_3D,
  ISLE,
  genWalkVox,
  islandLayout,
  islandRoute,
  PASSER,
  passerAt,
  pathR,
  routeAt,
  routeLength,
} from "./island3d";
import { PROP_MAPS } from "./prop-maps";
import type { BiomeId, PropInstance } from "./world";

const ev = (id: string, item?: string) => ({ id, lines: [`${id}だ`], item });
const SEG = 1280;
const segProps = (biome: BiomeId): PropInstance[] => [
  { worldX: 24, sprite: "signpost", footY: 0, event: ev("signpost") },
  { worldX: 200, sprite: "flowerP", footY: 0 },
  { worldX: 640, sprite: biome === "tou" ? "chest" : "cat", footY: 0, event: ev("x", biome === "tou" ? "rocket-key" : undefined) },
];
const built = Object.keys(ISLAND_3D) as BiomeId[];

describe("おさんぽの島（3D）", () => {
  it("一周の道は閉じていて、島の中に収まる", () => {
    const r = islandRoute();
    const L = routeLength(r);
    expect(L).toBeGreaterThan(250);
    expect(L).toBeLessThan(330);
    for (const p of r) expect(Math.hypot(p.x, p.y)).toBeLessThan(ISLE.R - 6);
    // 一周すると出発点に戻る
    const a = routeAt(r, 0),
      b = routeAt(r, L);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.01);
  });

  it.each(built)("%s: 地面と小物がすべて起こせる", (b) => {
    const lay = islandLayout(b, segProps(b), 0, SEG)!;
    expect(lay).not.toBeNull();
    expect(genWalkVox(lay.ground)).not.toBeNull();
    for (const it of lay.items) expect(genWalkVox(it.src), it.src).not.toBeNull();
    for (const src of Object.values(AFTER_EVENT)) expect(genWalkVox(src)).not.toBeNull();
  });

  it.each(built)("%s: 小物は道をふさがない（道のまん中から離れている）", (b) => {
    const lay = islandLayout(b, segProps(b), 0, SEG)!;
    for (const it of lay.items) {
      const a = Math.atan2(it.y, it.x);
      expect(Math.abs(Math.hypot(it.x, it.y) - pathR(a)), it.id).toBeGreaterThan(ISLE.pathW / 2 + 2);
    }
  });

  it("出会いは 2D と同じ区間の小物から、区間の中の位置の順に道の上に並ぶ。拾い物も引き継ぐ", () => {
    const lay = islandLayout("tou", segProps("tou"), 0, SEG)!;
    const ids = lay.events.map((e) => e.event.id);
    expect(ids).toEqual(["x", "signpost"]); // 道しるべは一周の終わり（出発点の手前）
    expect(lay.events[0].s).toBeCloseTo(0.5 * lay.lapLen, 0);
    expect(lay.events[0].event.item).toBe("rocket-key");
    // 飾りの花（イベントなし）は島の飾りで置くので、2D の小物としては置かない
    expect(lay.items.some((i) => i.src.includes("flower"))).toBe(false);
  });

  it("同じビオームの島はいつも同じ形（場所として覚えられる）", () => {
    const a = islandLayout("kusahara", segProps("kusahara"), 0, SEG)!;
    const b = islandLayout("kusahara", segProps("kusahara"), SEG * 9, SEG)!;
    expect(a.items.filter((i) => i.id.startsWith("p")).map((i) => [i.x, i.y])).toEqual(
      b.items.filter((i) => i.id.startsWith("p")).map((i) => [i.x, i.y]),
    );
  });

  it("3D の島がまだ無いビオームは null（2D で見せる）", () => {
    expect(islandLayout("yama", [], 0, SEG)).toBeNull();
    expect(genWalkVox("gen:isle:yama")).toBeNull();
  });

  it("2D の小物はどれも立体に起こせる（残りのビオームで使う）", () => {
    for (const name of Object.keys(PROP_MAPS)) expect(genWalkVox(`gen:sprite:${name}:2`), name).not.toBeNull();
  });

  it("通りすがりの犬: 道の上を向こうから歩いてきて、ペットの横をすれ違い、うしろへ去る", () => {
    const r = islandRoute();
    const from = 100;
    expect(genWalkVox("gen:wp:dog")).not.toBeNull();
    const a = passerAt(r, from, 0);
    expect(a.s).toBeGreaterThan(from); // 前から来る
    expect(a.gone).toBe(false);
    // 途中はずっと道の上（道のまん中から外へ PASSER.off だけ）
    for (let t = 0; t < (PASSER.ahead * 2) / PASSER.speed; t += 0.25) {
      const q = passerAt(r, from, t);
      const p = routeAt(r, q.s);
      expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeCloseTo(PASSER.off, 3);
      expect(Math.hypot(q.x, q.y)).toBeLessThan(ISLE.R - 6);
      // 進む向きは道の向きの逆
      expect(q.dx * p.dx + q.dy * p.dy).toBeLessThan(0);
    }
    expect(passerAt(r, from, (PASSER.ahead * 2) / PASSER.speed + 0.1).gone).toBe(true);
  });
});
