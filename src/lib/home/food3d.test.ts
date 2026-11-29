import { describe, expect, it } from "vitest";
import { foodSrc, foodVox } from "./food3d";
import { genVox } from "./room3d";
import { FOOD_ART } from "@/lib/pets/food-art";
import { FOODS } from "@/lib/pets/foods";

const foodVoxels = (id: string, bites: number) => {
  const [v] = foodVox(id, bites, false);
  let n = 0;
  for (const c of v.c) if (c >= 8) n++;
  return n;
};

describe("箱庭のごはん（3D）", () => {
  it("どのごはんにも絵があり、お皿の上に起きる", () => {
    for (const f of FOODS) {
      expect(FOOD_ART[f.id], f.id).toBeTruthy();
      expect(foodVoxels(f.id, 0), f.id).toBeGreaterThan(20);
    }
  });
  it("食べた量で右から減り、完食でお皿だけになる", () => {
    const n = [0, 1, 2, 3].map((b) => foodVoxels("onigiri", b));
    expect(n[1]).toBeLessThan(n[0]);
    expect(n[2]).toBeLessThan(n[1]);
    expect(n[3]).toBe(0);
    expect(foodVox("onigiri", 3, false)[0].count()).toBeGreaterThan(0);
  });
  it("src から起こせる（おぜんつきは広い）", () => {
    expect(foodSrc("onigiri", 0.34, true)).toBe("gen:food:onigiri:1:1");
    const plain = genVox(foodSrc("melonpan", 0, false));
    const table = genVox(foodSrc("melonpan", 0, true));
    expect(plain && table).toBeTruthy();
    expect(table![0].w).toBeGreaterThan(plain![0].w);
  });
});
