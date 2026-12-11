// おさんぽの島（3D）。ビオームごとの島を「仕様表（ISLAND_3D）」からプログラムで起こす純ロジック。描画は StageScene。
// 方針: docs/design/sprite-stack-plan.md（段階 3）・docs/design/myhome-3d-plan.md（床・壁をプログラムで起こす仕組みの流用）。
//
// 島の形・一周の道・小物の置き方はどのビオームも共通。ビオームごとに変わるのは仕様表だけ:
//   地面の色と模様 / 道の色 / 崖の色 / 池 / 地面に散らす点（花・草・小石） / 小物（木・建物・柱…）の種類と数 / 空
// だから、ビオームを足すときは ISLAND_3D に 1 つ足す（小物が足りなければ PROPS に形を 1 つ足す）。
//
// 出会い（猫・自販機・宝箱…）と拾い物は 2D と同じ決まり（world.ts の propsForSegment）。
// 区間 1 つ = 島 1 周。区間の中のイベントの位置（0〜1）を、そのまま一周の道の上の位置にする。
//
// src の書き方（StageScene が "gen:" を見てここで起こす。.vox のファイルは持たない）:
//   gen:isle:<ビオーム>              島の地面
//   gen:wp:<形>[:<引数>...]          小物（下の PROPS）
//   gen:sprite:<名前>[:<倍率>]       2D の小物の文字マップ（prop-maps.ts）を立体に起こす（猫・ハトなど）

import { Vox, type Palette } from "@/lib/stack/vox";
import { charMapToVox } from "@/lib/stack/charmap";
import type { StageItem } from "@/lib/home/stage";
import { PCOLORS, PROP_MAPS } from "./prop-maps";
import type { BiomeId, PropInstance, WalkEvent } from "./world";

/** 島の大きさ（ボクセル）。R = ふちの半径、path = 一周の道の半径、top = 地面の上の面の z */
export const ISLE = { R: 62, path: 44, pathW: 6, top: 22 } as const;
/** 足元の高さ（地面の上の面の 1 つ上） */
export const ISLE_GROUND_Z = ISLE.top + 1;
/** 歩く速さ（ボクセル / 秒）。一周およそ 1 分（2D の 1 区間 ≒ 90 秒に、立ち止まりを足すと近い） */
export const WALK_SPEED_3D = 5;

const TAU = Math.PI * 2;
const rimR = (a: number, s: number) => ISLE.R + 3 * Math.sin(3 * a + s) + 2 * Math.sin(5 * a + 2 + s);
/** 一周の道の半径（角度 a で）。どの島も同じ形（道の長さ＝一周の時間がそろう） */
export const pathR = (a: number) => ISLE.path + 6 * Math.sin(2 * a + 0.5) + 3 * Math.sin(3 * a + 1.3);

export function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (id: string) => [...id].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);

// ---------------------------------------------------------------------------
// 仕様表
// ---------------------------------------------------------------------------

export type IslandSpec = {
  /** 地面の色（模様の 2 色） */
  top: [string, string];
  /** 地面の模様: noise = ゆらぎ（草）/ tiles = 目地のある敷石 / checker = 市松 */
  pattern: "noise" | "tiles" | "checker";
  /** tiles・checker の目の大きさと目地の色 */
  step?: number;
  grout?: string;
  /** 一周の道（base = 地、alt = まだら・敷石の色、edge = ふち、foot = 足あと） */
  path: { base: string; alt?: string; edge: string; foot: string; pattern?: "dots" | "tiles" | "plain" };
  /** 崖（上から：表土・岩・岩の濃いすじ） */
  cliff: [string, string, string];
  /** 池（島の中心からの位置・半径） */
  ponds?: { x: number; y: number; r: number; water: [string, string] }[];
  /** 地面に散らす点。flower = 花（十字）、tuft = 2 段の草、dot = 1 粒 */
  dots?: { kind: "flower" | "tuft" | "dot"; colors: string[]; n: number }[];
  /** 小物（道から離して散らす）。in = 道の内側、out = 道の外側 */
  props: { src: string; n: number; zone: "in" | "out" | "any"; gap: number; shadow?: number }[];
  /** 道沿いに並べる物（街灯・柱）。every = 道の長さで何ボクセルごとか */
  along?: { src: string; every: number; off: number; shadow?: number };
  /** 2D の小物の名前 → 3D の src（無ければ gen:sprite:<名前>） */
  models?: Record<string, string>;
  /** 空の上書き（屋内の暗がりなど。上→下）。無ければ時間帯の空（world.ts の skyBands） */
  sky?: string[];
};

/** 2D の小物 → 3D の形（どの島でも共通。島ごとの上書きは IslandSpec.models） */
const MODELS: Record<string, string> = {
  signpost: "gen:wp:sign",
  bench: "gen:wp:bench",
  vending: "gen:wp:vending",
  chest: "gen:wp:chest:0",
  sekihi: "gen:wp:sekihi",
  lamp: "gen:wp:lamp",
  rock: "gen:wp:rock:3",
  cat: "gen:sprite:cat",
  hato: "gen:sprite:hato",
  batta: "gen:sprite:batta:2",
  slime: "gen:sprite:slime:2",
  kaeru: "gen:sprite:kaeru:2",
};
/** イベントのあとで形が変わる物（宝箱が開く） */
export const AFTER_EVENT: Record<string, string> = { "gen:wp:chest:0": "gen:wp:chest:1" };

/**
 * 3D の島ができているビオーム。最初の 3 つ（2026-12-01）:
 *   kusahara 草原 = 自然の島の基本（木・花・池）。河原・田舎道・公園・山道はこれの色と小物の差し替え
 *   machi 街中 = 人工物の島（敷石・建物・街灯）。建物は箱を積むだけ
 *   tou 塔 = 屋内の島（石の床・柱・赤じゅうたん・暗い空）。洞窟・異空間はこれの色の差し替え。宝箱でロケットのかぎを拾える
 */
export const ISLAND_3D: Partial<Record<BiomeId, IslandSpec>> = {
  kusahara: {
    top: ["#86d672", "#72c460"],
    pattern: "noise",
    path: { base: "#f3dcaa", alt: "#e6c994", edge: "#d9b784", foot: "#a97f4f", pattern: "dots" },
    cliff: ["#9a6a45", "#c08a5a", "#8a5a3a"],
    ponds: [{ x: -16, y: -12, r: 10, water: ["#7cc7ff", "#bfe2ff"] }],
    dots: [
      { kind: "flower", colors: ["#ff9ec4", "#ffe066", "#ffffff"], n: 120 },
      { kind: "tuft", colors: ["#5fae4f"], n: 420 },
    ],
    props: [
      { src: "gen:wp:tree:1", n: 5, zone: "out", gap: 18, shadow: 8 },
      { src: "gen:wp:tree:2", n: 2, zone: "in", gap: 20, shadow: 8 },
      { src: "gen:wp:pine:3", n: 4, zone: "out", gap: 15, shadow: 6 },
      { src: "gen:wp:bush:4", n: 6, zone: "any", gap: 10, shadow: 4 },
      { src: "gen:wp:rock:5", n: 4, zone: "any", gap: 8, shadow: 3 },
    ],
  },
  machi: {
    // 細かい目地は斜めに回すとざらつくので、大きめの市松で敷石に見せる
    top: ["#cdd2dc", "#c2c8d4"],
    pattern: "checker",
    step: 9,
    path: { base: "#e8b07a", alt: "#d99c66", edge: "#8f96a6", foot: "#b07650", pattern: "dots" },
    cliff: ["#8f96a6", "#a7adba", "#7d8494"],
    dots: [{ kind: "dot", colors: ["#b3b9c6"], n: 120 }],
    props: [
      { src: "gen:wp:bldg:22:18:34:0", n: 2, zone: "out", gap: 30, shadow: 0 },
      { src: "gen:wp:bldg:18:16:26:1", n: 3, zone: "out", gap: 26, shadow: 0 },
      { src: "gen:wp:bldg:20:20:42:2", n: 1, zone: "out", gap: 30, shadow: 0 },
      { src: "gen:wp:bldg:16:14:20:3", n: 2, zone: "in", gap: 24, shadow: 0 },
      { src: "gen:wp:planter:6", n: 4, zone: "any", gap: 12, shadow: 5 },
      { src: "gen:wp:mailbox", n: 1, zone: "in", gap: 10, shadow: 3 },
    ],
    along: { src: "gen:wp:lamp", every: 72, off: 7, shadow: 2 },
  },
  tou: {
    top: ["#a7acbd", "#979cb0"],
    pattern: "checker",
    step: 8,
    path: { base: "#b04052", edge: "#d9b34a", foot: "#7c2c3c", pattern: "plain" },
    cliff: ["#6a7088", "#8b90a6", "#454d6e"],
    dots: [{ kind: "dot", colors: ["#8b90a6", "#b8bccb"], n: 220 }],
    props: [
      { src: "gen:wp:pot", n: 3, zone: "any", gap: 12, shadow: 3 },
      { src: "gen:wp:statue", n: 2, zone: "in", gap: 22, shadow: 5 },
      { src: "gen:sprite:crystal:2", n: 4, zone: "out", gap: 14, shadow: 3 },
    ],
    along: { src: "gen:wp:pillar", every: 62, off: 11, shadow: 5 },
    sky: ["#16122a", "#1b1633", "#211a3d", "#271f47", "#2d2451", "#33295b"],
  },
};

// ---------------------------------------------------------------------------
// 一周の道
// ---------------------------------------------------------------------------

export type RoutePt = { x: number; y: number };
/** 道の始まりの角度（正面の手前＝最初の向きで画面の手前） */
const START_A = Math.PI / 2;
/** 一周の道（閉じた折れ線。最初の点が出発点＝道しるべの前）。反時計回り（正面から見て右へ歩き出す） */
export function islandRoute(n = 144): RoutePt[] {
  const pts: RoutePt[] = [];
  for (let i = 0; i < n; i++) {
    const a = START_A - (i / n) * TAU;
    const r = pathR(a);
    pts.push({ x: Math.round(r * Math.cos(a) * 10) / 10, y: Math.round(r * Math.sin(a) * 10) / 10 });
  }
  return pts;
}

export function routeLength(pts: RoutePt[]) {
  let L = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    L += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return L;
}

/** 道の上の位置（出発点からの道のり s）→ 点と進む向き */
export function routeAt(pts: RoutePt[], s: number): { x: number; y: number; dx: number; dy: number } {
  const L = routeLength(pts);
  let t = ((s % L) + L) % L;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (t <= l || i === pts.length - 1) {
      const k = l ? Math.min(1, t / l) : 0;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, dx: (b.x - a.x) / (l || 1), dy: (b.y - a.y) / (l || 1) };
    }
    t -= l;
  }
  return { x: pts[0].x, y: pts[0].y, dx: 1, dy: 0 };
}

// ---------------------------------------------------------------------------
// 通りすがりの犬（環境イベント "inu"）。2D は画面の横を流れるが、3D では島の一周の道を向こうから歩いてきて、
// ペットの横をすれ違い、うしろへ去っていく（道の上なので木や建物を突き抜けない）
// ---------------------------------------------------------------------------

/** 犬の歩く速さ（ボクセル / 秒）・現れる所と消える所（ペットの前後の道のり）・道のまん中から外へずらす幅 */
export const PASSER = { speed: 11, ahead: 60, off: 2.5 } as const;

/**
 * 犬の位置。from = 現れたときのペットの道のり、t = 現れてからの秒。
 * 道を逆向きに歩く（向かい合ってすれ違う）。gone = 歩き終えた（ペットのうしろ ahead まで来た）
 */
export function passerAt(route: RoutePt[], from: number, t: number) {
  const s = from + PASSER.ahead - PASSER.speed * t;
  const p = routeAt(route, s);
  const d = Math.hypot(p.x, p.y) || 1;
  return {
    s,
    x: p.x + (p.x / d) * PASSER.off,
    y: p.y + (p.y / d) * PASSER.off,
    /** 進む向き（道の向きの逆） */
    dx: -p.dx,
    dy: -p.dy,
    gone: s < from - PASSER.ahead,
  };
}

// ---------------------------------------------------------------------------
// 島の並べ方（区間 1 つ = 島 1 周）
// ---------------------------------------------------------------------------

export type IslandEvent = {
  /** 出発点からの道のり。ここに来たら立ち止まる */
  s: number;
  /** その小物の id（StageItem.id） */
  id: string;
  event: WalkEvent;
  /** 2D の小物の名前（演出の種類を選ぶのに使う） */
  sprite: string;
};

export type IslandLayout = {
  biome: BiomeId;
  ground: string;
  items: StageItem[];
  route: RoutePt[];
  lapLen: number;
  /** 立ち止まる所（道のりの順） */
  events: IslandEvent[];
  sky?: string[];
  foot: string;
};

/** 小物の足元の大きさ（よけるための目安。半径） */
const footOf = (src: string) => {
  const [, , kind, a, b] = src.split(":");
  if (kind === "bldg") return Math.max(Number(a), Number(b)) / 2 + 2;
  if (kind === "tree") return 9;
  if (kind === "pine") return 8;
  if (kind === "statue" || kind === "pillar") return 6;
  return 4;
};

/**
 * ビオームの島の並べ方。segProps は 2D と同じ区間の小物（world.ts の propsForSegment）。
 * そのうちイベントの付いた物だけを、区間の中の位置のとおりに一周の道の脇へ置く。
 * 区間の頭の道しるべは、出発点（＝一周したら次の島へ渡る所）に置く
 */
export function islandLayout(biome: BiomeId, segProps: PropInstance[], segBase: number, segLen: number): IslandLayout | null {
  const spec = ISLAND_3D[biome];
  if (!spec) return null;
  const R = rng(seedOf(biome));
  const route = islandRoute();
  const L = routeLength(route);
  const items: StageItem[] = [];
  const taken: { x: number; y: number; r: number }[] = [];
  const free = (x: number, y: number, r: number) => taken.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + r);
  const modelOf = (sprite: string) => spec.models?.[sprite] ?? MODELS[sprite] ?? `gen:sprite:${sprite}:2`;
  // 道の脇（外側へ off）
  const beside = (s: number, off: number) => {
    const p = routeAt(route, s);
    const d = Math.hypot(p.x, p.y) || 1;
    return { x: Math.round(p.x + (p.x / d) * off), y: Math.round(p.y + (p.y / d) * off) };
  };

  // 道しるべ（出発点の外側）
  const sign = segProps.find((p) => p.sprite === "signpost");
  const sp = beside(0, 9);
  items.push({ id: "sign", src: MODELS.signpost, ...sp, shadow: 3, face: 0 });
  taken.push({ ...sp, r: 6 });

  // イベントの小物（区間の中の位置 → 道のり）
  const events: IslandEvent[] = [];
  if (sign?.event) events.push({ s: L - 10, id: "sign", event: sign.event, sprite: "signpost" });
  segProps
    .filter((p) => p.event && p.sprite !== "signpost")
    .forEach((p, i) => {
      const t = Math.min(0.88, Math.max(0.15, (p.worldX - segBase) / segLen));
      const s = t * L;
      const id = `ev${i}`;
      const pos = beside(s + 6, 10);
      items.push({ id, src: modelOf(p.sprite), ...pos, shadow: 3, faceCamera: true });
      taken.push({ ...pos, r: 6 });
      events.push({ s, id, event: p.event!, sprite: p.sprite });
    });
  events.sort((a, b) => a.s - b.s);

  // 道沿いに並ぶ物（街灯・柱）。出発点のそばは道しるべのために空ける
  if (spec.along) {
    const { src, every, off, shadow } = spec.along;
    for (let s = every / 2, k = 0; s < L - 12; s += every, k++) {
      const p = beside(s, k % 2 ? off : -off - 1);
      if (!free(p.x, p.y, 4)) continue;
      items.push({ id: `al${k}`, src, ...p, shadow });
      taken.push({ ...p, r: 4 });
    }
  }

  // 散らす小物（道から離す）
  const ponds = spec.ponds ?? [];
  spec.props.forEach((pr, j) => {
    const r = footOf(pr.src);
    for (let k = 0, tries = 0; k < pr.n && tries < 400; tries++) {
      const a = R() * TAU;
      const pathAt = pathR(a);
      const edge = rimR(a, seedOf(biome) % 7) - r - 2;
      const lo = pr.zone === "out" ? pathAt + ISLE.pathW / 2 + r + 2 : 6;
      const hi = pr.zone === "in" ? pathAt - ISLE.pathW / 2 - r - 2 : edge;
      if (hi <= lo) continue;
      const d = lo + R() * (hi - lo);
      if (Math.abs(d - pathAt) < ISLE.pathW / 2 + r + 2) continue;
      const x = Math.round(d * Math.cos(a)),
        y = Math.round(d * Math.sin(a));
      if (ponds.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r)) continue;
      if (!free(x, y, Math.max(r, pr.gap / 2))) continue;
      items.push({ id: `p${j}-${k}`, src: pr.src, x, y, shadow: pr.shadow, face: Math.floor(R() * 8) });
      taken.push({ x, y, r: Math.max(r, pr.gap / 2) });
      k++;
    }
  });

  return { biome, ground: `gen:isle:${biome}`, items, route, lapLen: L, events, sky: spec.sky, foot: spec.path.foot };
}

// ---------------------------------------------------------------------------
// 起こす（"gen:..." → ボクセルと色）
// ---------------------------------------------------------------------------

/** 色の番号を順に振る（同じ色は同じ番号） */
function palette(): [Palette, (hex: string) => number] {
  const pal: Palette = [null];
  const m = new Map<string, number>();
  return [
    pal,
    (hex) => {
      let i = m.get(hex);
      if (i === undefined) {
        i = pal.length;
        pal.push(hex);
        m.set(hex, i);
      }
      return i;
    },
  ];
}

function islandVox(biome: string, spec: IslandSpec): [Vox, Palette] {
  const seed = seedOf(biome),
    s7 = seed % 7;
  const S = 2 * (ISLE.R + 6) + 2,
    c = S / 2,
    TOP = ISLE.top;
  const v = new Vox(S, S, TOP + 3);
  const [pal, ci] = palette();
  const R = rng(seed);
  const pw = ISLE.pathW / 2;
  const ponds = spec.ponds ?? [];
  for (let z = 0; z <= TOP; z++)
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const dx = x + 0.5 - c,
          dy = y + 0.5 - c,
          d = Math.hypot(dx, dy),
          a = Math.atan2(dy, dx);
        const rim = rimR(a, s7);
        // 上の 3 段は切り立った崖（表土）。その下は、下ほど細い浮島の岩（上はゆるく、下ほど急にすぼまる）。ふちはごつごつ
        const WALL = 3;
        const kk = Math.max(0, (TOP - WALL - z) / (TOP - WALL));
        const rough = (Math.sin(7 * a + z * 1.3) + Math.sin(11 * a - z * 0.7)) * 1.1 * Math.min(1, kk * 3);
        const r = z >= TOP - WALL ? rim - (TOP - z) * 0.3 : rim * (1 - 0.7 * kk ** 1.7) - 1 + rough;
        if (d > r) continue;
        if (z < TOP) {
          const band = z >= TOP - WALL ? 0 : (z + Math.floor((a + Math.PI) * 5)) % 4 === 0 || kk > 0.85 ? 2 : 1;
          v.set(x, y, z, ci(spec.cliff[band]));
          continue;
        }
        // 上の面: 池 → 道 → 地面の模様
        const pond = ponds.find((p) => Math.hypot(dx - p.x, dy - p.y) < p.r + 0.8 * Math.sin(3 * a + p.x));
        if (pond) {
          v.set(x, y, z, ci(R() < 0.05 ? pond.water[1] : pond.water[0]), 1);
          continue;
        }
        const pd = Math.abs(d - pathR(a));
        if (pd < pw) {
          const P = spec.path;
          let hex = P.base;
          if (P.pattern === "dots" && P.alt && R() < 0.12) hex = P.alt;
          if (P.pattern === "tiles" && P.alt) hex = (Math.floor(x / 3) + Math.floor(y / 3)) % 2 ? P.alt : P.base;
          v.set(x, y, z, ci(hex));
          continue;
        }
        if (pd < pw + 1) {
          v.set(x, y, z, ci(spec.path.edge));
          continue;
        }
        const st = spec.step ?? 6;
        let hex: string;
        if (spec.pattern === "noise") {
          const n = Math.sin(x * 0.45) + Math.sin(y * 0.5 + x * 0.2) + Math.sin((x + y) * 0.23);
          hex = n > 0.6 ? spec.top[1] : spec.top[0];
        } else if (spec.pattern === "tiles") {
          hex = x % st === 0 || y % st === 0 ? (spec.grout ?? spec.top[1]) : (Math.floor(x / st) + Math.floor(y / st)) % 3 ? spec.top[0] : spec.top[1];
        } else {
          hex = (Math.floor(x / st) + Math.floor(y / st)) % 2 ? spec.top[1] : spec.top[0];
          if (spec.grout && (x % st === 0 || y % st === 0) && R() < 0.5) hex = spec.grout;
        }
        v.set(x, y, z, ci(hex));
      }
  // 地面に散らす点（道・池の上には置かない）
  const ground = (x: number, y: number) => {
    if (!v.get(x, y, TOP) || v.get(x, y, TOP + 1)) return false;
    const dx = x + 0.5 - c,
      dy = y + 0.5 - c;
    const d = Math.hypot(dx, dy),
      a = Math.atan2(dy, dx);
    return Math.abs(d - pathR(a)) > pw + 1.5 && !ponds.some((p) => Math.hypot(dx - p.x, dy - p.y) < p.r + 1.5);
  };
  for (const dt of spec.dots ?? [])
    for (let i = 0, tries = 0; i < dt.n && tries < dt.n * 20; tries++) {
      const x = 2 + Math.floor(R() * (S - 4)),
        y = 2 + Math.floor(R() * (S - 4));
      if (!ground(x, y)) continue;
      const col = ci(dt.colors[Math.floor(R() * dt.colors.length)]);
      if (dt.kind === "flower") {
        if (![[1, 0], [-1, 0], [0, 1], [0, -1]].every(([ox, oy]) => ground(x + ox, y + oy))) continue;
        v.set(x, y, TOP + 1, ci("#ffd84d"), 1);
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) v.set(x + ox, y + oy, TOP + 1, col, 1);
      } else if (dt.kind === "tuft") {
        v.set(x, y, TOP + 1, col);
        if (R() < 0.5) v.set(x, y, TOP + 2, col);
      } else v.set(x, y, TOP, col);
      i++;
    }
  return [v, pal];
}

// ---- 小物 ----

function tree(seed: number): [Vox, Palette] {
  const v = new Vox(20, 20, 32),
    R = rng(seed),
    c = 10;
  v.box(9, 9, 0, 10, 10, 12, 2);
  v.blob(c, c, 18, 9, 9, 8, 1, 2.3);
  v.blob(c, c, 25, 6, 6, 4.6, 1, 2.2);
  for (let i = 0; i < 150; i++) {
    const x = (R() * 20) | 0,
      y = (R() * 20) | 0,
      z = (12 + R() * 20) | 0;
    if (v.surface(x, y, z) && v.get(x, y, z) === 1) v.set(x, y, z, R() < 0.2 ? 3 : 4, 1);
  }
  return [v, [null, "#6cc65a", "#9a6a45", "#ff6b6b", "#5bb04c"]];
}

function pine(seed: number): [Vox, Palette] {
  const v = new Vox(17, 17, 36),
    R = rng(seed),
    c = 8.5;
  v.box(7, 7, 0, 9, 9, 5, 2);
  for (let t = 0; t < 4; t++) {
    const rb = 8 - t * 1.6,
      z0 = 5 + t * 7;
    for (let zz = 0; zz < 8; zz++) {
      const r = rb * (1 - zz / 9);
      for (let y = 0; y < 17; y++) for (let x = 0; x < 17; x++) if (Math.hypot(x + 0.5 - c, y + 0.5 - c) <= r) v.set(x, y, z0 + zz, 1);
    }
  }
  for (let i = 0; i < 70; i++) {
    const x = (R() * 17) | 0,
      y = (R() * 17) | 0,
      z = (6 + R() * 28) | 0;
    if (v.surface(x, y, z) && v.get(x, y, z) === 1 && !v.get(x, y, z + 1)) v.set(x, y, z, 3);
  }
  return [v, [null, "#3f9a5a", "#8a5a40", "#7fd08a"]];
}

function bush(seed: number): [Vox, Palette] {
  const v = new Vox(11, 11, 8),
    R = rng(seed);
  v.blob(5.5, 5.5, 3.5, 5, 5, 4, 1, 2.2);
  for (let i = 0; i < 12; i++) {
    const x = (R() * 11) | 0,
      y = (R() * 11) | 0,
      z = (2 + R() * 6) | 0;
    if (v.surface(x, y, z)) v.set(x, y, z, 2, 1);
  }
  return [v, [null, "#5fae4f", "#ff9ec4"]];
}

function rock(seed: number): [Vox, Palette] {
  const v = new Vox(10, 9, 7),
    R = rng(seed);
  v.blob(5, 4.5, 2.5, 4.6, 4, 3.6, 1, 2);
  for (let i = 0; i < 10; i++) {
    const x = (R() * 10) | 0,
      y = (R() * 9) | 0,
      z = (R() * 6) | 0;
    if (v.surface(x, y, z)) v.set(x, y, z, 2);
  }
  return [v, [null, "#a8a3b8", "#8d88a0"]];
}

function sign(): [Vox, Palette] {
  // 道しるべ: 進む向き（右）へ矢印の板
  const v = new Vox(16, 4, 20);
  v.box(6, 1, 0, 7, 2, 13, 2);
  v.box(0, 1, 12, 12, 2, 17, 1);
  for (let z = 13; z <= 16; z++) {
    v.set(13, 1, z, 1);
    v.set(13, 2, z, 1);
  }
  v.box(14, 1, 14, 14, 2, 15, 1);
  for (let x = 2; x <= 10; x++) v.paint(x, 15, 3);
  for (let x = 2; x <= 7; x++) v.paint(x, 14, 3);
  return [v, [null, "#e8d3a4", "#8a5a40", "#a97f4f"]];
}

function bench(): [Vox, Palette] {
  const v = new Vox(18, 8, 9);
  for (const x of [1, 16]) v.box(x, 1, 0, x, 6, 3, 2);
  v.box(0, 1, 4, 17, 6, 4, 1);
  v.box(0, 0, 5, 17, 0, 8, 1);
  for (const x of [0, 17]) v.box(x, 0, 4, x, 6, 6, 2);
  return [v, [null, "#c9925a", "#5a4a5e"]];
}

function vending(): [Vox, Palette] {
  const v = new Vox(12, 8, 22);
  v.box(0, 0, 0, 11, 7, 21, 1);
  // 正面: 見本の窓（缶の色）・ボタン・取り出し口
  for (let x = 2; x <= 9; x++) for (let z = 12; z <= 19; z++) v.paint(x, z, 2);
  const cans = [3, 4, 5, 6];
  for (let i = 0; i < 4; i++)
    for (const zz of [13, 17]) {
      v.paint(2 + i * 2, zz, cans[(i + zz) % 4]);
      v.paint(3 + i * 2, zz, cans[(i + zz) % 4]);
    }
  for (let x = 2; x <= 9; x += 2) v.paint(x, 10, 7);
  for (let x = 3; x <= 8; x++) for (let z = 2; z <= 4; z++) v.paint(x, z, 8);
  return [v, [null, "#e05656", "#dfe6f2", "#ffd84d", "#5dade2", "#6fbf73", "#ff8c2e", "#ffffff", "#2a2a3a"]];
}

function chest(open: boolean): [Vox, Palette] {
  const v = new Vox(11, 9, 12);
  v.box(0, 1, 0, 10, 8, 4, 1);
  for (const x of [1, 9]) v.box(x, 1, 0, x, 8, 4, 2);
  if (!open) {
    v.box(0, 1, 5, 10, 8, 6, 5);
    v.box(0, 2, 7, 10, 7, 7, 5);
    for (const x of [1, 9]) v.box(x, 1, 5, x, 8, 7, 2);
    v.paint(5, 4, 3);
    v.paint(5, 5, 3);
  } else {
    v.box(1, 2, 4, 9, 7, 4, 4, 1);
    v.box(0, 0, 5, 10, 1, 11, 5);
    for (const x of [1, 9]) v.box(x, 0, 5, x, 1, 11, 2);
    v.paint(5, 3, 3);
  }
  return [v, [null, "#c27a45", "#ffcf4d", "#12235f", "#fff1a8", "#a8603b"]];
}

function sekihi(): [Vox, Palette] {
  const v = new Vox(10, 5, 17);
  v.box(0, 0, 0, 9, 4, 1, 2);
  v.box(1, 1, 2, 8, 3, 15, 1);
  v.box(2, 1, 16, 7, 3, 16, 1);
  for (const z of [5, 9, 13]) for (let x = 2; x <= 7; x++) v.paint(x, z, (x + z) % 2 ? 3 : 4);
  return [v, [null, "#9a96b6", "#6e6a8a", "#79e0d8", "#4db8b0"]];
}

function lamp(): [Vox, Palette] {
  const v = new Vox(7, 7, 30);
  v.box(2, 2, 0, 4, 4, 1, 1);
  v.box(3, 3, 2, 3, 3, 23, 1);
  v.box(2, 2, 24, 4, 4, 27, 2, 1);
  v.box(1, 1, 28, 5, 5, 28, 1);
  v.box(2, 2, 29, 4, 4, 29, 1);
  return [v, [null, "#5a5f78", "#ffe58a"]];
}

function pillar(): [Vox, Palette] {
  const v = new Vox(10, 10, 34);
  v.box(0, 0, 0, 9, 9, 2, 2);
  v.box(1, 1, 3, 8, 8, 25, 1);
  for (let z = 7; z < 25; z += 6) v.box(1, 1, z, 8, 8, z, 2);
  v.box(0, 0, 26, 9, 9, 27, 2);
  v.box(3, 3, 28, 6, 6, 28, 4);
  for (const [x, y, z, c] of [
    [4, 4, 29, 5],
    [5, 5, 29, 5],
    [4, 5, 29, 5],
    [5, 4, 29, 5],
    [4, 4, 30, 6],
    [5, 5, 30, 5],
    [4, 5, 30, 5],
    [5, 4, 31, 6],
    [4, 5, 32, 5],
  ])
    v.set(x, y, z, c, 1);
  return [v, [null, "#a9a5c6", "#6e6a8a", "#2c2943", "#ffcf4d", "#ff8a3d", "#fff1a8"]];
}

function pot(): [Vox, Palette] {
  const v = new Vox(7, 7, 8);
  v.blob(3.5, 3.5, 3, 3.4, 3.4, 3.2, 1, 2);
  v.box(2, 2, 6, 4, 4, 7, 2);
  v.box(3, 3, 7, 3, 3, 7, 0);
  return [v, [null, "#d98b5f", "#a8603b"]];
}

function statue(): [Vox, Palette] {
  // 台座の上の、丸い石の像（塔の番人）
  const v = new Vox(12, 12, 26);
  v.box(0, 0, 0, 11, 11, 3, 2);
  v.box(1, 1, 4, 10, 10, 5, 2);
  v.blob(6, 6, 12, 4.4, 4, 6, 1, 2.2);
  v.blob(6, 6, 20, 3.6, 3.4, 3.6, 1, 2);
  v.paint(4, 21, 3);
  v.paint(7, 21, 3);
  return [v, [null, "#b8bccb", "#7d8298", "#79e0d8"]];
}

const BLDG = [
  { wall: "#f4e6c8", roof: "#a8693f" },
  { wall: "#cfe0f0", roof: "#5d6b8a" },
  { wall: "#f2c7c7", roof: "#b05050" },
  { wall: "#d9e8c9", roof: "#4f7a5a" },
];
function building(w: number, d: number, h: number, k: number): [Vox, Palette] {
  const st = BLDG[k % BLDG.length];
  const v = new Vox(w, d, h + 2);
  v.box(0, 0, 0, w - 1, d - 1, h - 1, 1);
  // 屋上のふち
  v.box(0, 0, h, w - 1, d - 1, h, 2);
  v.box(1, 1, h, w - 2, d - 2, h, 0);
  v.box(1, 1, h - 1, w - 2, d - 2, h - 1, 2);
  // 窓（4 面）
  for (let z = 5; z < h - 3; z += 6)
    for (let i = 2; i + 2 < Math.max(w, d); i += 4) {
      for (let dz = 0; dz < 3; dz++)
        for (let di = 0; di < 2; di++) {
          if (i + di < w - 2) {
            v.set(i + di, d - 1, z + dz, 3, 1);
            v.set(i + di, 0, z + dz, 3, 1);
          }
          if (i + di < d - 2) {
            v.set(0, i + di, z + dz, 3, 1);
            v.set(w - 1, i + di, z + dz, 3, 1);
          }
        }
    }
  // 正面の戸
  const dx = Math.floor(w / 2) - 2;
  for (let x = dx; x < dx + 4; x++) for (let z = 0; z < 4; z++) v.set(x, d - 1, z, 4, 1);
  return [v, [null, st.wall, st.roof, "#9fd8ff", "#6b4a33"]];
}

function planter(seed: number): [Vox, Palette] {
  const v = new Vox(10, 10, 20),
    R = rng(seed);
  v.box(1, 1, 0, 8, 8, 3, 2);
  v.box(4, 4, 4, 5, 5, 9, 3);
  v.blob(5, 5, 13, 4.6, 4.6, 5, 1, 2.2);
  for (let i = 0; i < 30; i++) {
    const x = (R() * 10) | 0,
      y = (R() * 10) | 0,
      z = (9 + R() * 10) | 0;
    if (v.surface(x, y, z) && v.get(x, y, z) === 1) v.set(x, y, z, 4, 1);
  }
  return [v, [null, "#6cc65a", "#b8bccb", "#9a6a45", "#5bb04c"]];
}

function mailbox(): [Vox, Palette] {
  const v = new Vox(8, 8, 15);
  v.box(3, 3, 0, 4, 4, 7, 2);
  v.box(0, 1, 8, 7, 6, 12, 1);
  v.box(1, 2, 13, 6, 5, 13, 1);
  for (let x = 2; x <= 5; x++) v.paint(x, 11, 3);
  return [v, [null, "#ff5d6c", "#8a5a40", "#fff1d6"]];
}

function dog(): [Vox, Palette] {
  // 通りすがりの犬（頭が +y ＝ 正面。進む向きへ向けて置く）。短い足・立ち耳・巻いたしっぽの、茶色の柴っぽい子
  const v = new Vox(9, 18, 14);
  for (const x of [1, 6]) for (const y of [3, 10]) v.box(x, y, 0, x + 1, y + 1, 2, 2);
  v.blob(4.5, 7.5, 5.4, 3.6, 5.6, 2.6, 1, 2.4);
  v.blob(4.5, 7, 4.2, 2.3, 4, 1.3, 3, 2); // おなか
  v.blob(4.5, 13.5, 8.5, 3.4, 3.2, 3, 1, 2.2);
  v.box(3, 15, 6, 5, 16, 7, 3); // 口もと
  v.set(4, 17, 7, 4, 1); // 鼻
  for (const x of [2, 6]) {
    v.box(x, 12, 11, x + 1, 13, 12, 2); // 立ち耳
    v.set(x === 2 ? 2 : 7, 12, 13, 2);
  }
  v.paint(3, 9, 4);
  v.paint(6, 9, 4);
  v.box(4, 0, 6, 4, 1, 9, 1); // しっぽ（立てて、背中へ巻く）
  v.box(4, 1, 10, 4, 3, 10, 3);
  return [v, [null, "#c98a52", "#8a5a34", "#fbeed3", "#12235f"]];
}

/** 小物の形（gen:wp:<形>:<引数>）。島に新しい物が要るときはここに 1 つ足す */
const PROPS: Record<string, (args: number[]) => [Vox, Palette]> = {
  tree: ([s]) => tree(s ?? 1),
  pine: ([s]) => pine(s ?? 1),
  bush: ([s]) => bush(s ?? 1),
  rock: ([s]) => rock(s ?? 1),
  sign: () => sign(),
  bench: () => bench(),
  vending: () => vending(),
  chest: ([o]) => chest(o === 1),
  sekihi: () => sekihi(),
  lamp: () => lamp(),
  pillar: () => pillar(),
  pot: () => pot(),
  statue: () => statue(),
  bldg: ([w, d, h, k]) => building(w, d, h, k),
  planter: ([s]) => planter(s ?? 1),
  mailbox: () => mailbox(),
  dog: () => dog(),
};

/** 2D の文字マップ（prop-maps.ts）→ ふっくらした立体。scale 倍に引き伸ばしてから起こす */
function spriteVox(name: string, scale: number): [Vox, Palette] | null {
  const rows0 = PROP_MAPS[name];
  if (!rows0) return null;
  const rows = rows0.flatMap((r) => Array<string>(scale).fill([...r].map((ch) => ch.repeat(scale)).join("")));
  const [pal, ci] = palette();
  const colors: Record<string, number> = {};
  for (const ch of new Set(rows.join(""))) if (PCOLORS[ch]) colors[ch] = ci(PCOLORS[ch]);
  const v = charMapToVox(rows, { colors, outline: "k", facePaint: ["k", "w"], maxHalf: Math.max(2, scale * 2) });
  return [v, pal];
}

/** "gen:isle:..." / "gen:wp:..." / "gen:sprite:..." → ボクセルと色。知らない src は null */
export function genWalkVox(src: string): [Vox, Palette] | null {
  const [g, kind, name, ...rest] = src.split(":");
  if (g !== "gen") return null;
  if (kind === "isle") {
    const spec = ISLAND_3D[name as BiomeId];
    return spec ? islandVox(name, spec) : null;
  }
  if (kind === "wp") {
    const f = PROPS[name];
    return f ? f(rest.map(Number)) : null;
  }
  if (kind === "sprite") return spriteVox(name, Math.max(1, Number(rest[0]) || 1));
  return null;
}
