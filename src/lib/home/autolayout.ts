// おすすめ配置（マイホームの 🪄 ボタン）。飾っている家具・ガジェットを、見栄えのよい並びのどれかに並べ替える（純ロジック）。
// 押すたびに乱数で並びの「型」と細部を変え、今の並びとほぼ同じなら引き直す（同じ配置が続かない）。
// 結果は 2D と共通の % の位置（保存する形）。収納BOX の物は出さない（飾る物を選ぶのは本人）。
//
// 見栄えの決まり（共通）:
// - 物どうしを重ねない（足元の長方形 + すき間）
// - ペットの通り道を空ける（床の物は壁ぎわに寄せ、まん中を空ける。デスクは机の前のいす・通り道を空ける）
// - 背の高い物は奥、低い物ほど手前（手前の物でうしろが隠れない）
// - 置ける段は今までどおり（壁の物は壁、棚の物は棚。デスクは scene.ts の allowedZones の中で選ぶ）
// デスク:
// - モニタは机の奥にならべる（いちばん大きいのが主役。ほかは左右に）。はみ出す分は壁へ
// - キーボードは主役のモニタの前、マウスはその横（右手 / 左手を引く）、デスクマットはキーボードの下
// - 小物は机の空いた所。入らなければ床（壁に掛けられる物は壁も）
// リビング:
// - ラグ・ざぶとん（床に敷く物）はまん中寄りに
// - ほかの床の家具は、奥の壁ぞい → 左右の壁ぞいの順に、背の高い物から（「型」で並べる向きと寄せ方を変える）
// - 壁の物は壁に間をあけて、棚の物は左右の棚に分けて

import type { Gadget } from "@/lib/dungeon/content";
import type { ShopItem } from "@/lib/shop/content";
import { allowedZones, clampToZones, gadgetWidth, type DeskTier, type ZoneId } from "./scene";
import { DESK_FLOOR, DESK_W, DESK_WALL_Z, DESK_Y0, DESK_Y1, GADGET_VOX_SCALE, deskPercent } from "./desk3d";
import { LIVING_X_MAX, LIVING_X_MIN, LIVING_ZONES, SHELF_SEGMENTS, clampFurniture } from "./living";
import { floorX, floorY, fromRoom, livingRoomSize } from "./living3d";

export type Pos = { x: number; y: number };
export type Rng = () => number;

/** 小さな乱数（seed から決まる。テストで同じ結果を出すため） */
export function rngOf(seed: number): Rng {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Box = { x0: number; y0: number; x1: number; y1: number };
const boxAt = (x: number, y: number, w: number, d: number): Box => ({ x0: x - w / 2, x1: x + w / 2, y0: y - d / 2, y1: y + d / 2 });
const hit = (a: Box, b: Box, m = 0) => a.x0 < b.x1 + m && b.x0 < a.x1 + m && a.y0 < b.y1 + m && b.y0 < a.y1 + m;
const inside = (a: Box, area: Box) => a.x0 >= area.x0 && a.x1 <= area.x1 && a.y0 >= area.y0 && a.y1 <= area.y1;
const shuffle = <T>(xs: T[], rnd: Rng) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const pick = <T>(xs: readonly T[], rnd: Rng): T => xs[Math.floor(rnd() * xs.length)];
const range = (a: number, b: number, step: number) => {
  const out: number[] = [];
  if (a <= b) for (let v = a; v <= b + 1e-6; v += step) out.push(v);
  else for (let v = a; v >= b - 1e-6; v -= step) out.push(v);
  return out;
};

/** 長方形の場所（area）に、ほかと重ならない最初の候補を探す */
function firstFree(cands: Pos[], w: number, d: number, area: Box, taken: Box[], gap: number, avoid: Box[] = []) {
  for (const c of cands) {
    const b = boxAt(c.x, c.y, w, d);
    if (!inside(b, area)) continue;
    if (taken.some((t) => hit(b, t, gap)) || avoid.some((t) => hit(b, t, 0))) continue;
    return { pos: c, box: b };
  }
  return null;
}

/** 今の並びと、どれだけ動いたか（% の平均の距離） */
export function moved(a: Record<string, Pos>, b: Record<string, Pos>) {
  const ids = Object.keys(a).filter((k) => b[k]);
  if (!ids.length) return 0;
  return ids.reduce((s, k) => s + Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y), 0) / ids.length;
}

/** 今の並びと十分ちがう並びが出るまで引き直す（最大 12 回。物が 1 つ以下などで変えようがなければ最後の結果） */
function different(make: (rnd: Rng) => Record<string, Pos>, current: Record<string, Pos>, seed: number) {
  let out: Record<string, Pos> = {};
  for (let i = 0; i < 12; i++) {
    out = make(rngOf(seed + i * 7919));
    if (moved(out, current) >= 6) return out;
  }
  return out;
}

// ---------------------------------------------------------------------------
// デスク（DESKTOP.sav）
// ---------------------------------------------------------------------------

export type DeskPiece = Pick<Gadget, "id" | "category" | "size" | "sprite"> & Pos;
type DeskPlace = "monitor" | "keyboard" | "pointer" | "mat" | "top" | "wall" | "floor";

/** 置き場所の候補（先頭ほど選ばれやすい）。カテゴリの既定 + 個別の上書き */
const PLACE_BY_CAT: Record<Gadget["category"], DeskPlace[]> = {
  dp: ["monitor"],
  kb: ["keyboard"],
  pt: ["pointer"],
  au: ["top", "wall"],
  dk: ["top"],
  pc: ["floor"],
  tl: ["top", "floor"],
  rt: ["top", "floor", "wall"],
};
const PLACE_BY_ID: Record<string, DeskPlace[]> = {
  "desk-mat": ["mat"],
  "wrist-rest": ["mat"],
  "balance-ball": ["floor"],
  "elec-desk": ["floor"],
  "raspi-cluster": ["top", "floor"],
  pedal: ["floor"],
  "cable-tray": ["floor"],
  printer3d: ["floor", "top"],
  "arcade-stick": ["top", "floor"],
  "neon-deploy": ["wall"],
  "punch-card": ["wall", "top"],
  crt: ["top", "floor"],
  "retro-pc": ["floor", "top"],
  "acoustic-coupler": ["top"],
  "legend-enter": ["top"],
  "monitor-arm": ["top"],
};
/** 床で奥に置く、背の高い物 */
const DESK_TALL = new Set(["rack42u", "rack-server", "ups", "retro-pc", "printer3d", "crt", "raspi-cluster"]);

const voxW = (g: Pick<Gadget, "category" | "size">) => gadgetWidth(g) * GADGET_VOX_SCALE;
/** 足元の奥行き（おおよそ。scripts/gen-gadget-vox.ts の起こし方に合わせる） */
function voxD(g: Pick<Gadget, "id" | "category" | "size">, place: DeskPlace) {
  const w = voxW(g);
  if (place === "monitor") return 4;
  if (place === "keyboard") return Math.max(3, w * 0.4);
  if (place === "mat") return w * 0.5;
  if (place === "pointer") return Math.max(3, w * 0.8);
  return Math.max(3, w * 0.6);
}

export function autoDesk(pieces: DeskPiece[], tier: DeskTier["tier"], seed: number): Record<string, Pos> {
  const current = Object.fromEntries(pieces.map((p) => [p.id, { x: p.x, y: p.y }]));
  return different((rnd) => deskOnce(pieces, tier, rnd), current, seed);
}

function deskOnce(pieces: DeskPiece[], tier: DeskTier["tier"], rnd: Rng): Record<string, Pos> {
  const W = DESK_W[tier];
  const top: Box = { x0: -W / 2 + 1, x1: W / 2 - 1, y0: DESK_Y0 + 2, y1: DESK_Y1 - 1 };
  const [fx0, fx1] = DESK_FLOOR.x;
  const [fy0, fy1] = DESK_FLOOR.y;
  const floor: Box = { x0: fx0 - 4, x1: fx1 + 4, y0: fy0 - 3, y1: fy1 + 4 };
  const right = rnd() < 0.7; // マウスは右手が多め
  const tallLeft = rnd() < 0.5; // 床の背の高い物を寄せる側
  const out: Record<string, Pos> = {};
  const put = (g: DeskPiece, zone: ZoneId, x: number, y: number, z = 0) => {
    const p = deskPercent(zone, x, y, z, tier);
    out[g.id] = clampToZones(g.category, p.x, p.y);
  };

  // 置き場所を決める（候補の先頭を 6 割で、ほかを残りで）
  const placeOf = new Map<string, DeskPlace>();
  for (const g of pieces) {
    const opts = (PLACE_BY_ID[g.id] ?? PLACE_BY_CAT[g.category]).filter(
      (p) => p !== "wall" || allowedZones(g.category).includes("wall"),
    );
    placeOf.set(g.id, opts.length > 1 && rnd() > 0.6 ? pick(opts.slice(1), rnd) : opts[0]);
  }
  const of = (pl: DeskPlace) => pieces.filter((g) => placeOf.get(g.id) === pl);
  const takenTop: Box[] = [];
  const toWall: DeskPiece[] = [];
  const toFloor: DeskPiece[] = [];

  // モニタ: 大きい順に、机の幅に入るだけ並べる（入らない分は壁へ）。主役を真ん中に、ほかは交互に横へ。
  // 主役は真ん中か少し左右に寄せ、列ごと机の中に収める。画面は台より広いので、列の両端は机から 2 ずつはみ出してよい
  const OVER = 2;
  const monitors = of("monitor").sort((a, b) => voxW(b) - voxW(a));
  const row: DeskPiece[] = [];
  let rowW = 0;
  for (const g of monitors) {
    const w = voxW(g) + (row.length ? 1 : 0);
    if (rowW + w <= W + OVER * 2) {
      row.push(g);
      rowW += w;
    } else toWall.push(g);
  }
  const ordered: DeskPiece[] = [];
  row.forEach((g, i) => (i === 0 ? ordered.push(g) : (i % 2 === 1) !== tallLeft ? ordered.push(g) : ordered.unshift(g)));
  let cursor = 0;
  const rel = ordered.map((g) => {
    const w = voxW(g);
    const x = cursor + w / 2;
    cursor += w + 1;
    return { g, x, w };
  });
  const mainRel = rel.find((r) => r.g === row[0])?.x ?? 0;
  const want = row.length ? pick([0, 0, -W / 8, W / 8], rnd) : 0;
  const shift = Math.max(-W / 2 - OVER, Math.min(W / 2 + OVER - (cursor - 1), want - mainRel));
  const mainX = mainRel + shift;
  const left = rel.length ? shift : 0,
    rightEdge = rel.length ? shift + cursor - 1 : 0;
  for (const r of rel) {
    takenTop.push(boxAt(r.x + shift, DESK_Y0 + 4, r.w, 4));
    put(r.g, "desk", r.x + shift, DESK_Y0 + 4);
  }

  // キーボード（1 枚目）・デスクマット・マウス
  const kbs = of("keyboard");
  const kb = kbs[0];
  const kbX = Math.max(top.x0 + 6, Math.min(top.x1 - 6, mainX));
  const frontY = DESK_Y1 - 5;
  let kbW = 0;
  if (kb) {
    kbW = voxW(kb);
    takenTop.push(boxAt(kbX, frontY, kbW, voxD(kb, "keyboard")));
    put(kb, "desk", kbX, frontY);
  }
  for (const g of kbs.slice(1)) placeOf.set(g.id, "top");
  of("mat").forEach((g, i) => {
    // 1 枚目はキーボードの下、2 枚目（リストレスト）はキーボードの手前
    const y = i === 0 && g.id !== "wrist-rest" ? frontY - 1 : DESK_Y1 - 2;
    put(g, "desk", kbX, y);
    if (g.id !== "desk-mat") takenTop.push(boxAt(kbX, y, voxW(g), voxD(g, "mat")));
  });
  of("pointer").forEach((g, i) => {
    const side = (i % 2 === 0) === right ? 1 : -1;
    const w = voxW(g);
    const x = kbX + side * (kbW / 2 + w / 2 + 2 + Math.floor(i / 2) * (w + 2));
    const b = boxAt(x, frontY, w, voxD(g, "pointer"));
    if (!inside(b, top) || takenTop.some((t) => hit(b, t, 1))) return placeOf.set(g.id, "top");
    takenTop.push(b);
    put(g, "desk", x, frontY);
  });

  // 机の上の小物: 机の左右の端から内へ、奥から手前へ。入らなければ床か壁
  const sideFirst = rnd() < 0.5 ? 1 : -1;
  for (const g of shuffle(of("top"), rnd)) {
    const w = voxW(g),
      d = voxD(g, "top");
    const xs = [...range(top.x0 + w / 2, 0, 2).map((x) => ({ x, s: -1 })), ...range(top.x1 - w / 2, 0, 2).map((x) => ({ x, s: 1 }))].sort(
      (a, b) => (a.s === sideFirst ? 0 : 1) - (b.s === sideFirst ? 0 : 1),
    );
    const cands = xs.flatMap(({ x }) => range(top.y0 + d / 2, top.y1 - d / 2, 2).map((y) => ({ x, y })));
    const f = firstFree(cands, w, d, top, takenTop, 1);
    if (f) {
      takenTop.push(f.box);
      put(g, "desk", f.pos.x, f.pos.y);
    } else if (allowedZones(g.category).includes("wall") && rnd() < 0.5) toWall.push(g);
    else toFloor.push(g);
  }

  // 壁: モニタ（背が高い）の後ろを避け、机の左右から外へ、間をあけて
  const monitorSpan: [number, number] = [Math.min(left, -W / 4) - 2, Math.max(rightEdge, W / 4) + 2];
  const wallItems = [...of("wall"), ...toWall];
  const takenWall: [number, number][] = [];
  const wallZ = pick([DESK_WALL_Z[0], DESK_WALL_Z[1], Math.round((DESK_WALL_Z[0] + DESK_WALL_Z[1]) / 2)], rnd);
  const wallSide = rnd() < 0.5 ? -1 : 1;
  for (const g of wallItems) {
    const w = voxW(g);
    const lane = [
      ...range(monitorSpan[wallSide > 0 ? 1 : 0] + wallSide * (w / 2 + 2), wallSide > 0 ? fx1 + 4 - w / 2 : fx0 - 4 + w / 2, 2),
      ...range(monitorSpan[wallSide > 0 ? 0 : 1] - wallSide * (w / 2 + 2), wallSide > 0 ? fx0 - 4 + w / 2 : fx1 + 4 - w / 2, 2),
      ...range(0, fx1, 2),
    ];
    const x = lane.find((c) => takenWall.every(([a, b]) => c + w / 2 + 3 <= a || c - w / 2 - 3 >= b)) ?? lane[0] ?? 0;
    takenWall.push([x - w / 2, x + w / 2]);
    put(g, "wall", x, 0, wallZ - (takenWall.length % 2) * 2);
  }

  // 床: 机の前（いすと通り道）を空け、背の高い物は奥の壁ぎわから、低い物は手前に
  const walkway = boxAt(kbX, (fy0 + fy1) / 2 - 4, 22, fy1 - fy0 + 4);
  const takenFloor: Box[] = [];
  const floorItems = [...of("floor"), ...toFloor].sort(
    (a, b) => Number(DESK_TALL.has(b.id)) - Number(DESK_TALL.has(a.id)) || voxW(b) - voxW(a),
  );
  for (const g of floorItems) {
    const w = voxW(g),
      d = voxD(g, "floor");
    const tall = DESK_TALL.has(g.id);
    const first = tall === tallLeft ? -1 : 1; // 背の高い物と低い物で左右を分ける
    const sideXs = (s: number) => (s < 0 ? range(floor.x0 + w / 2, floor.x1 - w / 2, 2) : range(floor.x1 - w / 2, floor.x0 + w / 2, 2));
    const ys = range(floor.y0 + d / 2, floor.y1 - d / 2, 2);
    const cands = [first, -first].flatMap((s) => ys.flatMap((y) => sideXs(s).slice(0, 12).map((x) => ({ x, y }))));
    const f =
      firstFree(cands, w, d, floor, takenFloor, 2, [walkway]) ??
      firstFree(
        ys.flatMap((y) => sideXs(first).map((x) => ({ x, y }))),
        w,
        d,
        floor,
        takenFloor,
        1,
      );
    const p = f?.pos ?? { x: first * (fx1 - w / 2), y: fy1 };
    if (f) takenFloor.push(f.box);
    put(g, "floor", p.x, p.y);
  }
  return out;
}

// ---------------------------------------------------------------------------
// リビング（LIVING.sav）
// ---------------------------------------------------------------------------

export type LivingPiece = Pick<ShopItem, "id" | "zone" | "size" | "flat" | "petSpot" | "sprite" | "vox3d"> & Pos;

/** 3D の大きさ（scripts/gen-furniture-vox.ts と同じ倍率。奥行きはおおよそ）。形をじかに組んだものは、その外寸 */
export function furnitureDims(item: Pick<ShopItem, "size" | "flat" | "sprite" | "vox3d">) {
  if (item.vox3d) return item.vox3d;
  const rows = item.sprite.filter((r) => /[^.]/.test(r));
  let l = 99,
    r = -1;
  for (const s of rows) {
    l = Math.min(l, s.search(/[^.]/));
    r = Math.max(r, s.length - 1 - [...s].reverse().join("").search(/[^.]/));
  }
  const cols = Math.max(1, r - l + 1);
  const s = Math.max(1, (item.size * 1.6 * 0.8) / cols);
  const w = Math.round(cols * s),
    h = Math.round(rows.length * s);
  return item.flat ? { w, d: h, h: 1 } : { w, d: Math.max(3, Math.round(w * 0.6)), h };
}

type LivingStyle = "center" | "corners" | "lounge";

export function autoLiving(pieces: LivingPiece[], level: number, seed: number): Record<string, Pos> {
  const current = Object.fromEntries(pieces.map((p) => [p.id, { x: p.x, y: p.y }]));
  return different((rnd) => livingOnce(pieces, level, rnd), current, seed);
}

function livingOnce(pieces: LivingPiece[], level: number, rnd: Rng): Record<string, Pos> {
  const s = livingRoomSize(level);
  const [x0, x1] = floorX(s);
  const [y0, y1] = floorY(s);
  const area: Box = { x0: x0 - 4, x1: x1 + 4, y0: y0 - 4, y1: y1 + 3 };
  const style = pick<LivingStyle>(["center", "corners", "lounge"], rnd);
  const out: Record<string, Pos> = {};
  const putFloor = (it: LivingPiece, x: number, y: number) => (out[it.id] = fromRoom(it, x, y, s, it.y));

  // 壁の物: 左右に間をあけて（並び順と高さは毎回変える）
  const walls = shuffle(
    pieces.filter((p) => p.zone === "wall"),
    rnd,
  );
  const [wlo, whi] = LIVING_ZONES.wall.y;
  walls.forEach((it, i) => {
    const t = (i + 1) / (walls.length + 1) + (rnd() - 0.5) * (0.4 / (walls.length + 1));
    out[it.id] = clampFurniture(it, LIVING_X_MIN + (LIVING_X_MAX - LIVING_X_MIN) * t, wlo + (whi - wlo) * (i % 2 ? 0.75 : 0.25 + rnd() * 0.2));
  });
  // 棚の物: 左右の棚に交互に、棚の中で等間隔に
  const shelf = shuffle(
    pieces.filter((p) => p.zone === "shelf"),
    rnd,
  );
  const startSeg = rnd() < 0.5 ? 0 : 1;
  const perSeg: LivingPiece[][] = [[], []];
  shelf.forEach((it, i) => perSeg[(i + startSeg) % 2].push(it));
  perSeg.forEach((list, k) => {
    const [lo, hi] = SHELF_SEGMENTS[k];
    list.forEach((it, i) => (out[it.id] = clampFurniture(it, lo + ((hi - lo) * (i + 1)) / (list.length + 1), LIVING_ZONES.shelf.y[0] + 2)));
  });

  // 床: 敷く物 → 背の高い順に壁ぞい（型で寄せ方を変える）
  const floorItems = pieces.filter((p) => p.zone === "floor");
  const taken: Box[] = [];
  const flats = floorItems.filter((p) => p.flat).sort((a, b) => b.size - a.size);
  const cx = style === "center" ? 0 : pick([-s.w / 8, s.w / 8], rnd);
  const cy = (y0 + y1) / 2 + 4;
  const flatBoxes: Box[] = [];
  flats.forEach((it, i) => {
    const d = furnitureDims(it);
    const cands = [{ x: cx, y: cy }, ...range(0, s.w / 3, 3).flatMap((dx) => [{ x: cx + dx, y: cy + (i % 2 ? 6 : -2) }, { x: cx - dx, y: cy + 6 }])];
    const f = firstFree(cands, d.w, d.d, area, flatBoxes, 1) ?? { pos: { x: cx, y: cy }, box: boxAt(cx, cy, d.w, d.d) };
    flatBoxes.push(f.box);
    putFloor(it, f.pos.x, f.pos.y);
  });
  // くつろぎ: ラグの上にこたつ・ちゃぶ台、うしろにソファ
  const rug = flatBoxes[0];
  const solids = floorItems.filter((p) => !p.flat).sort((a, b) => furnitureDims(b).h - furnitureDims(a).h || b.size - a.size);
  const rest: LivingPiece[] = [];
  for (const it of solids) {
    const d = furnitureDims(it);
    const table = style === "lounge" && rug && d.h <= 10 && (it.id === "kotatsu" || it.id === "chabudai");
    const sofa = style === "lounge" && rug && it.petSpot?.kind === "sit";
    if (table || sofa) {
      const x = (rug.x0 + rug.x1) / 2;
      const y = table ? (rug.y0 + rug.y1) / 2 : rug.y0 - d.d / 2 - 2;
      const b = boxAt(x, y, d.w, d.d);
      if (inside(b, area) && !taken.some((t) => hit(b, t, 2))) {
        taken.push(b);
        putFloor(it, x, y);
        continue;
      }
    }
    rest.push(it);
  }
  // 壁ぞいの候補。背の高さで行き先を分ける（手前の物でうしろが隠れないように）:
  //   高い（14 以上）→ 奥の壁 → 左右の壁の奥半分
  //   中くらい       → 左右の壁の奥半分 → 奥の壁 → 左右の壁の手前
  //   低い（9 未満） → 左右の壁の手前・手前の角 → 左右の壁の奥 → 奥の壁
  // 奥の壁の並べ方は型で変える（左から・右から・まん中から・両端から）
  const order = style === "corners" ? "ends" : pick(["left", "right", "middle"] as const, rnd);
  const leftFirst = rnd() < 0.5;
  const midY = (y0 + y1) / 2;
  const walk = boxAt(cx, midY + 6, 22, 18); // まん中の通り道（ペットの歩く所）
  for (const it of rest) {
    const d = furnitureDims(it);
    const xsBack = range(area.x0 + d.w / 2, area.x1 - d.w / 2, 2);
    const back = (
      order === "right"
        ? [...xsBack].reverse()
        : order === "middle"
          ? [...xsBack].sort((a, b) => Math.abs(a) - Math.abs(b))
          : order === "ends"
            ? [...xsBack].sort((a, b) => Math.abs(b) - Math.abs(a))
            : xsBack
    ).map((x) => ({ x, y: area.y0 + d.d / 2 }));
    const sideAt = (ys: number[]) =>
      ys.flatMap((y) => {
        const l = { x: area.x0 + d.w / 2, y },
          r = { x: area.x1 - d.w / 2, y };
        return leftFirst ? [l, r] : [r, l];
      });
    const sideBack = sideAt(range(area.y0 + d.d / 2, midY, 2));
    const sideFront = sideAt(range(area.y1 - d.d / 2, midY, 2));
    const corners = range(0, s.w / 5, 2).flatMap((k) => {
      const y = area.y1 - d.d / 2;
      const l = { x: area.x0 + d.w / 2 + k, y },
        r = { x: area.x1 - d.w / 2 - k, y };
      return leftFirst ? [l, r] : [r, l];
    });
    const cands =
      d.h >= 14 ? [...back, ...sideBack] : d.h >= 9 ? [...sideBack, ...back, ...sideFront] : [...sideFront, ...corners, ...sideBack, ...back];
    const f =
      firstFree(cands, d.w, d.d, area, [...taken, ...flatBoxes], 3, [walk]) ??
      firstFree(cands, d.w, d.d, area, taken, 1) ??
      firstFree(
        range(area.y0 + d.d / 2, area.y1 - d.d / 2, 2).flatMap((y) => range(area.x0 + d.w / 2, area.x1 - d.w / 2, 2).map((x) => ({ x, y }))),
        d.w,
        d.d,
        area,
        taken,
        1,
      );
    const p = f?.pos ?? { x: area.x0 + d.w / 2, y: area.y0 + d.d / 2 };
    if (f) taken.push(f.box);
    putFloor(it, p.x, p.y);
  }
  return out;
}
