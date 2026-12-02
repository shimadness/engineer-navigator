// マイホームのデスクの部屋（DESKTOP.sav）を 3D の箱庭で見せるときの並べ方（純ロジック）。描画は StageScene、画面は desktop-scene.tsx。
//
// データ（DB）は 2D と共通。ガジェットの位置は今までどおり「横 x%・縦 y%」（縦で 壁 / デスクの上 / 床 の段が決まる。scene.ts の ZONES）。
// 3D ではそれを部屋の座標に読み替える（toDeskRoom）。指で動かした位置は % に戻して保存する（fromDeskRoom）。
//   壁の段      → 奥の壁（左右と高さ）
//   デスクの上  → 机の天板の上（x% は 2D の天板の手前の辺の幅を、3D の天板の幅に当てる。y% は天板の奥〜手前）
//   床の段      → 机の手前の床（左右と奥〜手前）
// 机は奥の壁ぎわの真ん中。机の形は段階（deskTier）ごとにプログラムで起こす（room3d.ts の gen:desk）。
// ガジェットの 3D は scripts/gen-gadget-vox.ts が PNG から起こした .vox（public/stack/gadget/）。
// きょうの来客（ペット）は机の手前の床を歩く。でかいディスプレイがあれば、ときどきその上で休む（2D と同じ）。

import type { StageItem, StageLayout } from "./stage";
import { ROOM_FLOOR_H } from "./room3d";
import { DESK_GEOM, X_MAX, X_MIN, ZONES, clampToZones, type DeskTier } from "./scene";
import { gadgetSprite, type Gadget } from "@/lib/dungeon/content";
import { petVoxSrc } from "@/lib/stack/assets";
import { speciesById } from "@/lib/pets/species";

/** デスクの部屋の床（ボクセル）。リビングの「拡張なし」と同じ広さ */
export const DESK_ROOM = { w: 96, d: 64 } as const;
/** ガジェットの大きさ: 2D の表示幅（シーン幅の %）× これ = ボクセル。家具と同じ倍率（ペット 10% ≒ 16 ボクセルの 8 割） */
export const GADGET_VOX_SCALE = 1.6 * 0.8;
/** 机の天板の上面の高さ・奥行き */
export const DESK_H = 14;
// 部屋の中で机が主張しすぎないよう、ひとまわり小さめ（2026-11-29 すっきり案 B。もとは 24・40〜58）
export const DESK_D = 18;
/** 机の幅（段階ごと。2D でも段階で天板が広がる） */
export const DESK_W: Record<DeskTier["tier"], number> = { 0: 34, 1: 38, 2: 42, 3: 46 };
/** 2D の天板の手前の辺の幅（%）。段階で広がる分は desktop-scene.tsx の deskGrow と同じ */
const DESK_GROW: Record<DeskTier["tier"], number> = { 0: -6, 1: -3, 2: 0, 3: 3 };
const desk2dHalf = (tier: DeskTier["tier"]) => (DESK_GEOM.bottomWidth + DESK_GROW[tier]) / 2;

export const gadgetVoxSrc = (sprite: string) => `/stack/gadget/${sprite}.vox`;

const hw = DESK_ROOM.w / 2,
  hd = DESK_ROOM.d / 2;
/** 机の奥・手前の端（y） */
export const DESK_Y0 = -hd + 3,
  DESK_Y1 = DESK_Y0 + DESK_D;
const deskCY = (DESK_Y0 + DESK_Y1) / 2;
// 床の段・壁の段の範囲（壁ぎわに少し余白）
const FX: [number, number] = [-hw + 8, hw - 8];
const FY: [number, number] = [DESK_Y1 + 5, hd - 6];
/** 壁の高さ。壁に飾るガジェット（ネオンサイン・ブラウン管など）を机より上に掛けるので、リビング（26）より高い */
export const DESK_WALL_H = 36;
/** 壁のガジェットの高さ（足元の z）: 壁の段の上ほど高い。机の天板（DESK_H）より上 */
const WALL_Z: [number, number] = [23, 18];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const unlerp = (a: number, b: number, v: number) => (v - a) / (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export type DeskZone = keyof typeof ZONES;
export const zoneOfY = (y: number): DeskZone => (y <= ZONES.wall.y[1] + 2 ? "wall" : y <= ZONES.desk.y[1] + 2 ? "desk" : "floor");

/** % の位置 → 部屋の座標（足元の中心）。z は床からの高さ */
export function toDeskRoom(x: number, y: number, tier: DeskTier["tier"]) {
  const zone = zoneOfY(y);
  const tx = unlerp(X_MIN, X_MAX, x);
  if (zone === "wall") {
    const [lo, hi] = ZONES.wall.y;
    return { zone, x: Math.round(lerp(FX[0], FX[1], tx)), y: -hd + 0.5, z: Math.round(lerp(WALL_Z[0], WALL_Z[1], unlerp(lo, hi, y))) };
  }
  if (zone === "desk") {
    const [lo, hi] = ZONES.desk.y;
    const half = DESK_W[tier] / 2 - 4;
    return {
      zone,
      x: Math.round(clamp((x - DESK_GEOM.centerX) / desk2dHalf(tier), -1, 1) * half),
      y: Math.round(lerp(DESK_Y0 + 4, DESK_Y1 - 3, unlerp(lo, hi, y))),
      z: DESK_H,
    };
  }
  const [lo, hi] = ZONES.floor.y;
  return { zone, x: Math.round(lerp(FX[0], FX[1], tx)), y: Math.round(lerp(FY[0], FY[1], unlerp(lo, hi, y))), z: 0 };
}

/**
 * 指の下の点 → % の位置（保存用。そのカテゴリの置ける段にクランプ）。
 * at(z) は「指の下の、高さ z の面の上の点」（StageDrag.at）。天板の上 → 奥の壁 → 床の順に当てる
 */
export function fromDeskRoom(
  g: Pick<Gadget, "category">,
  at: (z: number) => { x: number; y: number },
  tier: DeskTier["tier"],
) {
  const half = DESK_W[tier] / 2;
  const top = at(DESK_H);
  if (Math.abs(top.x) <= half && top.y >= DESK_Y0 && top.y <= DESK_Y1) {
    const [lo, hi] = ZONES.desk.y;
    return clampToZones(
      g.category,
      DESK_GEOM.centerX + (clamp(top.x / (half - 4), -1, 1) * desk2dHalf(tier)),
      lerp(lo, hi, clamp(unlerp(DESK_Y0 + 4, DESK_Y1 - 3, top.y), 0, 1)),
    );
  }
  const floor = at(0);
  const x = lerp(X_MIN, X_MAX, unlerp(FX[0], FX[1], floor.x));
  if (floor.y < -hd) {
    // 指が奥の壁の上: 壁の面（y = -hd）に当たる高さを、2 つの高さの面の点から求める
    const a = at(0),
      b = at(10);
    const z = a.y === b.y ? WALL_Z[0] : (10 * (-hd - a.y)) / (b.y - a.y);
    const [lo, hi] = ZONES.wall.y;
    // 左右も、壁の面の上の点で（斜めの向きでは床の点とずれる）
    const wx = lerp(X_MIN, X_MAX, unlerp(FX[0], FX[1], at(z).x));
    return clampToZones(g.category, wx, lerp(lo, hi, clamp(unlerp(WALL_Z[0], WALL_Z[1], z), 0, 1)));
  }
  const [lo, hi] = ZONES.floor.y;
  return clampToZones(g.category, x, lerp(lo, hi, clamp(unlerp(FY[0], FY[1], floor.y), 0, 1)));
}

/** 床の段・壁の段の範囲（部屋の座標）。おすすめ配置（autolayout.ts）で使う */
export const DESK_FLOOR = { x: FX, y: FY } as const;
export const DESK_WALL_Z = WALL_Z;

/** 部屋の座標 → % の位置（toDeskRoom の逆。段は呼ぶ側が決める）。おすすめ配置で使う */
export function deskPercent(zone: DeskZone, x: number, y: number, z: number, tier: DeskTier["tier"]) {
  if (zone === "wall") {
    const [lo, hi] = ZONES.wall.y;
    return { x: lerp(X_MIN, X_MAX, unlerp(FX[0], FX[1], x)), y: lerp(lo, hi, clamp(unlerp(WALL_Z[0], WALL_Z[1], z), 0, 1)) };
  }
  if (zone === "desk") {
    const [lo, hi] = ZONES.desk.y;
    return {
      x: DESK_GEOM.centerX + clamp(x / (DESK_W[tier] / 2 - 4), -1, 1) * desk2dHalf(tier),
      y: lerp(lo, hi, clamp(unlerp(DESK_Y0 + 4, DESK_Y1 - 3, y), 0, 1)),
    };
  }
  const [lo, hi] = ZONES.floor.y;
  return { x: lerp(X_MIN, X_MAX, unlerp(FX[0], FX[1], x)), y: lerp(lo, hi, clamp(unlerp(FY[0], FY[1], y), 0, 1)) };
}

export type DeskInput = {
  tier: DeskTier["tier"];
  wallpaperId: string;
  floorId: string;
  gadgets: (Pick<Gadget, "id" | "category" | "size" | "sprite"> & { x: number; y: number })[];
  visitor: { id: string; speciesId: string } | null;
};

export const gadgetId = (id: string) => `gad:${id}`;
export const visitorId = (id: string) => `pet:${id}`;
export const DESK_ITEM = "desk";

/** デスクの部屋の箱庭の並べ方 */
export function deskLayout(input: DeskInput): StageLayout {
  const wall = (id: string, len: number, x: number, y: number, face: number): StageItem => ({
    id,
    src: `gen:wall:${input.wallpaperId}:${len}:${DESK_WALL_H}`,
    x,
    y,
    face,
    layer: "wall",
  });
  const items: StageItem[] = [
    wall("wall-back", DESK_ROOM.w, 0, -hd - 1, 0),
    wall("wall-front", DESK_ROOM.w, 0, hd + 1, 4),
    wall("wall-left", DESK_ROOM.d, -hw - 1, 0, 2),
    wall("wall-right", DESK_ROOM.d, hw + 1, 0, 6),
    { id: DESK_ITEM, src: `gen:desk:${input.tier}:${DESK_W[input.tier]}x${DESK_D}`, x: 0, y: deskCY },
  ];
  // 来客は床だけを歩く（3D ではモニターに乗らない。机・モニター・ペットが 1 か所に重なって見づらいため。
  // 2D の「でかいディスプレイの上でくつろぐ」はそのまま）
  for (const g of input.gadgets) {
    const p = toDeskRoom(g.x, g.y, input.tier);
    items.push({
      id: gadgetId(g.id),
      src: gadgetVoxSrc(gadgetSprite(g)),
      x: p.x,
      y: p.y,
      z: p.z || undefined,
      // 壁より上に出ない（上のボタンにかからない）。42U ラック・机の上のラック・壁の高い所の縦置きモニタなど
      maxH: DESK_WALL_H - p.z,
      attach: p.zone === "wall" ? "wall-back" : undefined,
      on: p.zone === "desk" ? DESK_ITEM : undefined,
      movable: true,
    });
  }
  if (input.visitor)
    items.push({
      id: visitorId(input.visitor.id),
      src: petVoxSrc(input.visitor.speciesId),
      x: -hw + 18,
      y: FY[1] - 4,
      shadow: 6,
      actor: true,
      wander: true,
      temper: speciesById(input.visitor.speciesId)?.personality,
    });
  return {
    ground: `gen:floor:${input.floorId}:${DESK_ROOM.w}x${DESK_ROOM.d}`,
    groundZ: ROOM_FLOOR_H,
    pitch: 0.55,
    // 最初は斜め見下ろし（机のある奥の壁が左）。画面の幅にかかわらず
    startDir: 7,
    portraitPitch: 0.7,
    // 壁が高い分、床の中心を少し下げる（PC 幅の正面で壁の上が切れないように）
    centerY: 0.66,
    minScale: 2,
    zoomable: true,
    occlusion: "outline",
    room: { w: DESK_ROOM.w, d: DESK_ROOM.d, h: DESK_WALL_H },
    // 来客は机の手前の床を歩く（机の裏には入らない）
    walk: { x0: -hw + 7, x1: hw - 7, y0: DESK_Y1 + 4, y1: hd - 5 },
    items,
  };
}
