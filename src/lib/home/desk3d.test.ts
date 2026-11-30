import { describe, expect, it } from "vitest";
import { DESK_D, DESK_H, DESK_WALL_H, DESK_ROOM, DESK_W, DESK_ITEM, deskLayout, fromDeskRoom, gadgetId, toDeskRoom, zoneOfY } from "./desk3d";
import { genVox } from "./room3d";
import { ZONES, clampToZones } from "./scene";
import { project, unproject } from "@/lib/stack/scene";
import { GADGETS } from "@/lib/dungeon/content";

// 画面の 1 点を、指の下の点として返す（StageDrag.at と同じ: その点の、高さ z の面の上の点）
const fingerOver = (p: { x: number; y: number; z: number }, dir = 0, pitch = 0.55) => {
  const s = project(p, dir, { pitch });
  return (z: number) => unproject(s.x, s.y, dir, { pitch, z });
};

describe("3D の箱庭（デスクの部屋）", () => {
  it("縦の % で段（壁・デスクの上・床）が決まる", () => {
    expect(zoneOfY(ZONES.wall.y[0])).toBe("wall");
    expect(zoneOfY(ZONES.desk.y[1])).toBe("desk");
    expect(zoneOfY(ZONES.floor.y[0])).toBe("floor");
  });

  it("机の形は段階ごとに起き、天板の上面が DESK_H", () => {
    for (const tier of [0, 1, 2, 3] as const) {
      const g = genVox(`gen:desk:${tier}:${DESK_W[tier]}x${DESK_D}`);
      expect(g).toBeTruthy();
      expect(g![0].h).toBe(DESK_H);
      expect(g![0].w).toBe(DESK_W[tier]);
    }
  });

  it("% → 部屋 → 指の下の点 → % で元に戻る（3D で動かして保存しても 2D と同じ場所）", () => {
    for (const tier of [0, 2, 3] as const)
      for (const [cat, x, y] of [
        ["kb", 46, 50],
        ["dp", 50, 39],
        ["pt", 63, 51],
        ["pc", 20, 78],
        ["dk", 76, 74],
        ["rt", 36, 15],
        ["au", 30, 20],
      ] as const) {
        const want = clampToZones(cat, x, y);
        const p = toDeskRoom(want.x, want.y, tier);
        expect(Math.abs(p.x)).toBeLessThan(DESK_ROOM.w / 2);
        for (const dir of [0, 1, 7]) {
          const back = fromDeskRoom({ category: cat }, fingerOver(p, dir), tier);
          expect(zoneOfY(back.y), `${cat} tier${tier} dir${dir}`).toBe(zoneOfY(want.y));
          // 机の上は 2D の台形に当てるので、左右は数 % ずれてよい
          expect(Math.abs(back.x - want.x), `${cat} tier${tier} dir${dir} x`).toBeLessThanOrEqual(p.zone === "desk" ? 4 : 2);
          // 壁の高さは整数のボクセル（壁の段 21% を 3 段で持つ）なので、縦は数 % ずれてよい
          expect(Math.abs(back.y - want.y), `${cat} tier${tier} dir${dir} y`).toBeLessThanOrEqual(p.zone === "wall" ? 4 : 2);
        }
      }
  });

  it("並べ方: 壁 4 面・机・ガジェット（机の上の物は机に載る）・来客", () => {
    const L = deskLayout({
      tier: 2,
      wallpaperId: "cream",
      floorId: "wood",
      gadgets: [
        { ...GADGETS.find((g) => g.id === "ultrawide")!, x: 50, y: 39 },
        { ...GADGETS.find((g) => g.id === "neon-deploy")!, x: 30, y: 15 },
        { ...GADGETS.find((g) => g.id === "rack42u")!, x: 20, y: 80 },
      ],
      visitor: { id: "p1", speciesId: "choco-slime" },
    });
    const by = new Map(L.items.map((i) => [i.id, i]));
    expect(L.items.filter((i) => i.layer === "wall")).toHaveLength(4);
    expect(by.get(DESK_ITEM)).toBeTruthy();
    expect(by.get(gadgetId("ultrawide"))).toMatchObject({ on: DESK_ITEM, z: DESK_H, movable: true });
    expect(by.get(gadgetId("neon-deploy"))).toMatchObject({ attach: "wall-back" });
    expect(by.get(gadgetId("rack42u"))?.on).toBeUndefined();
    // 壁より上に出ない（床の物は壁の高さまで・壁の物は掛けた高さの分だけ低く）
    expect(by.get(gadgetId("rack42u"))?.maxH).toBe(DESK_WALL_H);
    expect(by.get(gadgetId("ultrawide"))?.maxH).toBe(DESK_WALL_H - DESK_H);
    expect(by.get(gadgetId("neon-deploy"))?.maxH).toBe(DESK_WALL_H - (by.get(gadgetId("neon-deploy"))?.z ?? 0));
    // 来客は床だけ（でかいディスプレイがあっても乗らない。3D だけ）
    expect(by.get("pet:p1")).toMatchObject({ actor: true, wander: true });
    expect(by.get("pet:p1")?.home).toBeUndefined();
    expect(L.items.some((i) => i.spot)).toBe(false);
    // 来客は机の手前を歩く
    expect(L.walk!.y0).toBeGreaterThan(by.get(DESK_ITEM)!.y);
  });
});
