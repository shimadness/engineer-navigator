// 家具のギミック（箱庭のリビングで、家具が動く・ペットが反応する）。DOM に触らない純ロジック。
// 描画の部品 StageScene（src/components/stage-scene.tsx）は gimmick を受け取り、毎コマ 2 か所だけ呼ぶ:
//   tick: 休んでいる子の様子を渡す（ここで番組を進め、見ている子を笑わせる・跳ねさせる・うとうとさせる）
//   skin: 家具の絵を差し替える（テレビの正面に今の番組のコマを貼る）
// 撮影（?nospin・__STACK_STATIC__）では StageScene がどちらも呼ばない（家具はそのままの絵で止まる）。
// タップ（チャンネルを変える・つける）は呼び出し側（living-scene.tsx）が tap を呼ぶ。
//
// いまあるギミック: テレビ（だいがめんテレビ）。ペットが前で休むとつき、番組が流れる。番組は tv-programs.ts。
// 画面のある家具を足すときは TV_SCREENS に画面の位置を足す（ブラウンかんなど。番組は画面の大きさに合わせて縮める）。

import type { Stack } from "@/lib/stack/render";
import { hexToRgb, packRgba } from "@/lib/stack/vox";
import { SCREEN_H, SCREEN_W, TV_COLORS, TV_PROGRAMS, pickProgram, tvEffectFrame, tvProgramById, type TvFrame, type TvProgram } from "./tv-programs";

/** 休んでいる子の、ギミックが書き換えてよい様子（StageScene の歩き回るキャラの状態の一部） */
export type GimmickActor = {
  /** 床からの高さ（跳ねる） */
  z: number;
  /** 向き（場面の向きに足す。0 = 手前） */
  face: number;
  /** 目をつぶる */
  sleep: boolean;
  /** 休み終わる時刻（performance.now()） */
  until: number;
};

export type GimmickTick = {
  now: number;
  /** 今の場面の向き（0〜7） */
  dir: number;
  dirs: number;
  /** 家具の id → そこで休んでいる子（id と様子） */
  resting: Map<string, [string, GimmickActor][]>;
  /** その子を振り向かせて笑わせる（StageScene の smile と同じ） */
  smile: (id: string) => void;
};

export type StageGimmick = {
  tick: (t: GimmickTick) => void;
  /** その物の絵を差し替える（null = そのまま） */
  skin: (id: string, base: Stack, now: number) => Stack | null;
  /** タップされた（反応したら true） */
  tap: (id: string, now: number) => boolean;
};

/** 画面の位置（.vox の座標。x0 = 左端、z0 = 下端、w・h = 大きさ）と、その .vox の大きさ（違えば貼らない） */
export type ScreenSpec = { x0: number; z0: number; w: number; h: number; vox: { w: number; d: number; h: number } };

/** 画面のある家具（ショップの itemId → 画面の位置） */
export const TV_SCREENS: Record<string, ScreenSpec> = {
  // だいがめんテレビ: 正面の青い所（横 15 × 縦 9）
  tv: { x0: 2, z0: 4, w: SCREEN_W, h: SCREEN_H, vox: { w: 18, d: 9, h: 15 } },
};

/** 番組の長さ（ms）。過ぎたら次の番組へ */
export const TV_SLOT_MS = [9000, 14000] as const;
/** 見に来た子は、ここまでは前から動かない（ms。テレビの前から うごかない） */
export const TV_STAY_MS = [22000, 32000] as const;
/** タップでつけたとき、だれも見ていなくてもついている長さ（ms） */
export const TV_MANUAL_MS = 20000;
/** つける・切り替える・消すときの動きの 1 コマ（ms）とコマ数 */
const FX_MS = 90;
const ON_FX = 3;
const OFF_FX = 2;
/** ぴょんの高さ（ボクセル）と長さ（ms） */
const HOP = { z: 3, ms: 420 };

type TvState = {
  prog: TvProgram;
  /** 番組が始まった時刻（つけた・切り替えた直後の動きのあと） */
  since: number;
  /** 番組が終わる時刻 */
  until: number;
  /** つけた・切り替えた時刻（このあと少しの間、つける動き・砂嵐） */
  fxAt: number;
  fx: "on" | "switch";
  /** タップでつけたときの、消える時刻 */
  manualUntil: number;
  /** 消した時刻（しぼむ動き） */
  offAt: number;
  on: boolean;
  /** 前のコマ（反応の cue を一度だけ拾う） */
  lastFrame: number;
  /** 見ている子ごと: 見はじめた時刻・もとの向き・ぴょんの開始・うとうと中か */
  viewers: Map<string, { t0: number; face: number; hopAt: number; dozing: boolean; dozeTried: boolean }>;
};

/** 1 コマ → 画面のドット（0xAABBGGRR）。番組とコマで 1 回だけ作る */
const pixelCache = new Map<string, Uint32Array>();
const PACKED = Object.fromEntries(Object.entries(TV_COLORS).map(([k, hex]) => [k, packRgba(hexToRgb(hex))])) as Record<
  string,
  number
>;
function framePixels(key: string, make: () => TvFrame, w: number, h: number): Uint32Array {
  const ck = `${key}@${w}x${h}`;
  let px = pixelCache.get(ck);
  if (!px) {
    const rows = make();
    px = new Uint32Array(w * h);
    // 画面が番組（15×9）より小さい家具では、近いドットを拾って縮める
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const ch = rows[Math.min(SCREEN_H - 1, Math.floor(((j + 0.5) * SCREEN_H) / h))][
          Math.min(SCREEN_W - 1, Math.floor(((i + 0.5) * SCREEN_W) / w))
        ];
        px[i + j * w] = PACKED[ch] ?? PACKED["."];
      }
    pixelCache.set(ck, px);
  }
  return px;
}

/**
 * 家具の絵の正面（いちばん手前の列）の画面の所に、ドットを貼った絵を作る。変える層だけ写し、ほかの層は元のまま使う。
 * 元の絵の大きさが spec.vox と違えば（縮めた絵・作り直した .vox）null
 */
export function paintScreen(base: Stack, spec: ScreenSpec, px: Uint32Array): Stack | null {
  if (base.w !== spec.vox.w || base.d !== spec.vox.d || base.h !== spec.vox.h) return null;
  const layers = base.layers.slice();
  const fy = base.d - 1;
  for (let j = 0; j < spec.h; j++) {
    const z = spec.z0 + (spec.h - 1 - j);
    const src = base.layers[z];
    if (!src) continue;
    const L = layers[z] === src ? (layers[z] = src.slice()) : layers[z]!;
    for (let i = 0; i < spec.w; i++) {
      const idx = spec.x0 + i + 1 + (fy + 1) * base.lw;
      if (L[idx] >>> 24) L[idx] = px[i + j * spec.w];
    }
  }
  return { ...base, layers, frames: new Map(), rot: new Map() };
}

/** 元の絵 → コマの鍵 → 貼った絵 */
const skinCache = new WeakMap<Stack, Map<string, Stack | null>>();
function skinned(base: Stack, spec: ScreenSpec, key: string, make: () => TvFrame) {
  let m = skinCache.get(base);
  if (!m) skinCache.set(base, (m = new Map()));
  if (!m.has(key)) m.set(key, paintScreen(base, spec, framePixels(key, make, spec.w, spec.h)));
  return m.get(key) ?? null;
}

/**
 * テレビのギミックを作る。screenOf = 場面の物の id → 画面の位置（テレビでなければ undefined）。
 * hour = 今の時（0〜23）、rnd = 0〜1 の乱数（テストで差し替える）
 */
export function createTvGimmick(
  screenOf: (id: string) => ScreenSpec | undefined,
  opts: { hour?: () => number; rnd?: () => number } = {},
): StageGimmick & { program: (id: string) => string | null } {
  const hour = opts.hour ?? (() => new Date().getHours());
  const rnd = opts.rnd ?? Math.random;
  const span = (r: readonly [number, number]) => r[0] + rnd() * (r[1] - r[0]);
  const tvs = new Map<string, TvState>();
  const stateOf = (id: string) => {
    let s = tvs.get(id);
    if (!s)
      tvs.set(
        id,
        (s = {
          prog: TV_PROGRAMS[0], // つけたときに選び直す
          since: 0,
          until: 0,
          fxAt: -1e9,
          fx: "on",
          manualUntil: 0,
          offAt: -1e9,
          on: false,
          lastFrame: -1,
          viewers: new Map(),
        }),
      );
    return s;
  };
  const tune = (s: TvState, now: number, fx: TvState["fx"]) => {
    s.prog = pickProgram(hour(), rnd, fx === "switch" ? s.prog.id : undefined);
    s.fxAt = now;
    s.fx = fx;
    s.since = now + (fx === "on" ? ON_FX : 2) * FX_MS;
    s.until = s.since + span(TV_SLOT_MS);
    s.lastFrame = -1;
    // 番組が変わったら、うとうとしていた子も目を覚ます（次の番組でまた反応する）
    for (const v of s.viewers.values()) v.dozeTried = false;
  };
  const frameOf = (s: TvState, now: number) => Math.floor(Math.max(0, now - s.since) / s.prog.ms) % s.prog.frames;

  const wake = (a: GimmickActor, v: { face: number; dozing: boolean }) => {
    if (!v.dozing) return;
    v.dozing = false;
    a.sleep = false;
    a.face = v.face;
  };

  return {
    tick({ now, dir, dirs, resting, smile }) {
      for (const id of [...tvs.keys()]) if (!screenOf(id)) tvs.delete(id);
      // 見ている子がいるテレビ・タップでつけたテレビ
      const ids = new Set([...tvs.keys()]);
      for (const id of resting.keys()) if (screenOf(id)) ids.add(id);
      for (const id of ids) {
        const s = stateOf(id);
        const watchers = resting.get(id) ?? [];
        const want = watchers.length > 0 || s.manualUntil > now;
        if (want && !s.on) {
          s.on = true;
          tune(s, now, "on");
        } else if (!want && s.on) {
          s.on = false;
          s.offAt = now;
        }
        // 見はじめた子・帰った子
        const here = new Set(watchers.map(([aid]) => aid));
        for (const aid of s.viewers.keys()) if (!here.has(aid)) s.viewers.delete(aid);
        for (const [aid, a] of watchers)
          if (!s.viewers.has(aid)) {
            s.viewers.set(aid, { t0: now, face: a.face, hopAt: -1e9, dozing: false, dozeTried: false });
            // テレビの前から うごかない
            a.until = Math.max(a.until, now + span(TV_STAY_MS));
          }
        if (!s.on) continue;
        if (now >= s.until) tune(s, now, "switch");
        // 反応
        const f = frameOf(s, now);
        const r = s.prog.react;
        const cued = now >= s.since && f !== s.lastFrame && !!r?.cue?.includes(f);
        if (now >= s.since) s.lastFrame = f;
        for (const [aid, a] of watchers) {
          const v = s.viewers.get(aid)!;
          if (r?.kind !== "doze") wake(a, v);
          if (r && cued && rnd() < (r.chance ?? 1)) {
            if (r.kind === "laugh") smile(aid);
            else if (r.kind === "hop") v.hopAt = now;
          }
          if (r?.kind === "doze" && !v.dozeTried && now - Math.max(v.t0, s.since) > (r.after ?? 4000)) {
            v.dozeTried = true;
            if (rnd() < (r.chance ?? 1)) {
              v.dozing = true;
              v.face = a.face;
            }
          }
          // うとうと: こっちを向いて目をつぶる（回しても、こっちを向いたまま）
          if (v.dozing) {
            a.sleep = true;
            a.face = (dirs - dir) % dirs;
          }
          // ぴょん: テレビを見たまま、その場で跳ねる
          const k = (now - v.hopAt) / HOP.ms;
          a.z = k >= 0 && k < 1 ? Math.round(Math.sin(k * Math.PI) * HOP.z) : 0;
        }
      }
    },
    skin(id, base, now) {
      const spec = screenOf(id);
      const s = spec && tvs.get(id);
      if (!spec || !s) return null;
      if (!s.on) {
        // 消すとき: 白い横線 → 点にしぼむ
        const k = Math.floor((now - s.offAt) / FX_MS);
        return k < OFF_FX ? skinned(base, spec, `off:${k}`, () => tvEffectFrame("off", k)) : null;
      }
      if (now < s.since) {
        const k = Math.floor((now - s.fxAt) / FX_MS);
        if (s.fx === "on") return skinned(base, spec, `on:${k}`, () => tvEffectFrame("on", Math.min(ON_FX - 1, k)));
        // 切り替え: 砂嵐を 2 コマ
        const snow = tvProgramById("snow")!;
        return skinned(base, spec, `snow:${k % snow.frames}`, () => snow.draw(k % snow.frames));
      }
      const f = frameOf(s, now);
      return skinned(base, spec, `${s.prog.id}:${f}`, () => s.prog.draw(f));
    },
    program: (id) => {
      const s = tvs.get(id);
      return s?.on ? s.prog.id : null;
    },
    tap(id, now) {
      if (!screenOf(id)) return false;
      const s = stateOf(id);
      if (!s.on) {
        s.manualUntil = now + TV_MANUAL_MS;
        s.on = true;
        tune(s, now, "on");
      } else {
        s.manualUntil = Math.max(s.manualUntil, now + TV_MANUAL_MS);
        tune(s, now, "switch");
      }
      return true;
    },
  };
}
