import { describe, expect, it } from "vitest";
import { GADGETS } from "@/lib/dungeon/content";
import { shopItemById } from "@/lib/shop/content";
import { autoDesk, autoLiving, furnitureDims, moved, rngOf, type DeskPiece, type LivingPiece } from "./autolayout";
import { GADGET_VOX_SCALE, toDeskRoom, zoneOfY } from "./desk3d";
import { allowedZones, clampToZones, gadgetWidth } from "./scene";
import { LIVING_ZONES, SHELF_SEGMENTS, clampFurniture } from "./living";
import { livingRoomSize, toRoom } from "./living3d";

const desk = (list: [string, number, number][]): DeskPiece[] =>
  list.map(([id, x, y]) => ({ ...GADGETS.find((g) => g.id === id)!, x, y }));
// オーナーの持ち物に近い並び（電動昇降デスク）
const OWNER = desk([
  ["ultrawide", 50, 39],
  ["tate-monitor", 72, 40],
  ["desk-mat", 48, 49],
  ["jisaku-kb-kit", 46, 50],
  ["ergo-mouse", 60, 51],
  ["arcade-stick", 30, 48],
  ["condenser-mic", 22, 16],
  ["ups", 20, 80],
  ["balance-ball", 74, 74],
  ["elec-desk", 82, 84],
]);

const living = (list: [string, number, number][]): LivingPiece[] =>
  list.map(([id, x, y]) => ({ ...shopItemById(id)!, x, y }));
const ROOM = living([
  ["rug", 50, 70],
  ["sofa", 30, 60],
  ["chabudai", 52, 72],
  ["cattower", 80, 62],
  ["fridge", 15, 55],
  ["bookshelf", 70, 55],
  ["tv", 60, 58],
  ["plant", 88, 80],
  ["lamp", 10, 80],
  ["poster", 30, 12],
  ["kakejiku", 70, 12],
  ["trophy", 20, 24],
  ["bonsai", 75, 24],
  ["zabuton", 40, 80],
]);

type Rect = { x0: number; x1: number; y0: number; y1: number };
const overlap = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

describe("rngOf", () => {
  it("同じ seed なら同じ列", () => {
    const a = rngOf(42),
      b = rngOf(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("autoDesk（おすすめ配置・デスク）", () => {
  const seeds = Array.from({ length: 40 }, (_, i) => i * 1013 + 7);

  it("全部の物に、そのカテゴリが置ける段の % を返す（保存時のクランプで変わらない）", () => {
    for (const seed of seeds) {
      const out = autoDesk(OWNER, 2, seed);
      expect(Object.keys(out).sort()).toEqual(OWNER.map((g) => g.id).sort());
      for (const g of OWNER) {
        const p = out[g.id];
        expect(clampToZones(g.category, p.x, p.y)).toEqual(p);
        expect(allowedZones(g.category)).toContain(zoneOfY(p.y));
      }
    }
  });

  it("モニタは机の上、キーボードは机の上でモニタより手前", () => {
    for (const seed of seeds) {
      const out = autoDesk(OWNER, 2, seed);
      const uw = out["ultrawide"],
        kb = out["jisaku-kb-kit"];
      expect(zoneOfY(uw.y)).toBe("desk");
      expect(zoneOfY(kb.y)).toBe("desk");
      expect(kb.y).toBeGreaterThan(uw.y);
      // 机の幅に入る 2 台は、どちらも机の上（壁に回さない）
      expect(zoneOfY(out["tate-monitor"].y)).toBe("desk");
    }
  });

  it("床の物どうしは重ならない（部屋の座標の足元で）", () => {
    for (const seed of seeds) {
      const out = autoDesk(OWNER, 2, seed);
      const floor = OWNER.filter((g) => zoneOfY(out[g.id].y) === "floor").map((g) => {
        const p = toDeskRoom(out[g.id].x, out[g.id].y, 2);
        const w = gadgetWidth(g) * GADGET_VOX_SCALE;
        // % の丸めの分だけ縮めて見る
        return { x0: p.x - w / 2 + 1.5, x1: p.x + w / 2 - 1.5, y0: p.y - 1, y1: p.y + 1 };
      });
      for (let i = 0; i < floor.length; i++) for (let j = i + 1; j < floor.length; j++) expect(overlap(floor[i], floor[j])).toBe(false);
    }
  });

  it("押すたびに、今の並びと十分ちがう並びになる", () => {
    let cur = OWNER;
    for (const seed of seeds.slice(0, 10)) {
      const out = autoDesk(cur, 2, seed);
      const before = Object.fromEntries(cur.map((g) => [g.id, { x: g.x, y: g.y }]));
      expect(moved(out, before)).toBeGreaterThanOrEqual(6);
      cur = cur.map((g) => ({ ...g, ...out[g.id] }));
    }
  });

  it("物が無ければ空", () => {
    expect(autoDesk([], 0, 1)).toEqual({});
  });
});

describe("autoLiving（おすすめ配置・リビング）", () => {
  const seeds = Array.from({ length: 40 }, (_, i) => i * 7919 + 3);

  it("段（壁・棚・床）は変えず、置ける範囲の % を返す", () => {
    for (const level of [0, 1, 2])
      for (const seed of seeds) {
        const out = autoLiving(ROOM, level, seed);
        for (const it of ROOM) {
          const p = out[it.id];
          expect(clampFurniture(it, p.x, p.y)).toEqual(p);
          const [lo, hi] = LIVING_ZONES[it.zone].y;
          expect(p.y).toBeGreaterThanOrEqual(lo);
          expect(p.y).toBeLessThanOrEqual(hi);
          if (it.zone === "shelf") expect(SHELF_SEGMENTS.some(([a, b]) => p.x >= a && p.x <= b)).toBe(true);
        }
      }
  });

  it("床の家具（敷く物以外）は重ならない", () => {
    for (const level of [0, 1, 2])
      for (const seed of seeds) {
        const out = autoLiving(ROOM, level, seed);
        const s = livingRoomSize(level);
        const boxes = ROOM.filter((it) => it.zone === "floor" && !it.flat).map((it) => {
          const p = toRoom("floor", out[it.id].x, out[it.id].y, s);
          const d = furnitureDims(it);
          return { id: it.id, x0: p.x - d.w / 2 + 1.5, x1: p.x + d.w / 2 - 1.5, y0: p.y - d.d / 2 + 1.5, y1: p.y + d.d / 2 - 1.5 };
        });
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i], boxes[j]), `${boxes[i].id} × ${boxes[j].id} (seed ${seed})`).toBe(false);
      }
  });

  it("背の高い家具は部屋の奥半分に置く", () => {
    for (const seed of seeds) {
      const out = autoLiving(ROOM, 0, seed);
      const s = livingRoomSize(0);
      for (const it of ROOM.filter((i) => i.zone === "floor" && furnitureDims(i).h >= 14)) {
        const p = toRoom("floor", out[it.id].x, out[it.id].y, s);
        expect(p.y, it.id).toBeLessThanOrEqual(2);
      }
    }
  });

  it("押すたびに、今の並びと十分ちがう並びになる", () => {
    let cur = ROOM;
    for (const seed of seeds.slice(0, 10)) {
      const out = autoLiving(cur, 0, seed);
      const before = Object.fromEntries(cur.map((g) => [g.id, { x: g.x, y: g.y }]));
      expect(moved(out, before)).toBeGreaterThanOrEqual(6);
      cur = cur.map((g) => ({ ...g, ...out[g.id] }));
    }
  });
});
