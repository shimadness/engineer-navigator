// キャラの仕草（立ち止まっている間にする小さな動き）とまばたき（純ロジック）。描画は StageScene。
//
// 立ち止まったら、3 回に 1 回くらい仕草をする:
//   こっちを見る・きょろきょろ・のび〜・ぴょん・くるっと一回転・うとうと
// どれも「向き・伸び縮み・跳ねる高さ・顔（ふつう／まばたき／笑顔）」だけで描く（.vox は変えない）。
// どの仕草をしやすいかは性格で変える（friendly は ぴょん、pace は のび・うとうと…）。
// まばたきは子ごとに間と位相をずらし、ときどき 2 回続ける（同じ部屋の子が一斉に目を閉じないように）。

import type { Expr } from "./anim";
import { STACK_STYLE } from "./style";

export type GestureId = "look" | "kyoro" | "nobi" | "pyon" | "kurutto" | "utouto";
/** 性格（src/lib/pets/species.ts の PersonalityId と同じ値） */
export type Temper = "friendly" | "tsun" | "shy" | "pace";

/** 仕草の長さ（ms） */
export const GESTURE_MS: Record<GestureId, number> = {
  look: 1700,
  kyoro: 3000,
  nobi: 1900,
  pyon: 1100,
  kurutto: 1400,
  utouto: 3400,
};

/** 立ち止まったとき仕草をする割合 */
export const GESTURE_RATE = 1 / 3;

/** 性格ごとの選ばれやすさ（重み） */
const WEIGHTS: Record<Temper | "default", Record<GestureId, number>> = {
  default: { look: 3, kyoro: 3, nobi: 2, pyon: 2, kurutto: 1, utouto: 1 },
  friendly: { look: 3, kyoro: 2, nobi: 1, pyon: 5, kurutto: 3, utouto: 1 },
  tsun: { look: 1, kyoro: 5, nobi: 2, pyon: 1, kurutto: 2, utouto: 1 },
  shy: { look: 5, kyoro: 3, nobi: 1, pyon: 1, kurutto: 1, utouto: 2 },
  pace: { look: 2, kyoro: 1, nobi: 4, pyon: 1, kurutto: 1, utouto: 4 },
};

/**
 * 立ち止まったときにする仕草（しないときは null）。rnd は 0〜1 の乱数（2 回呼ぶ）。
 * longIdle = 休む家具がなく、その場で長めに止まるとき（うとうとしやすい）
 */
export function pickGesture(temper: Temper | undefined, rnd: () => number, longIdle = false): GestureId | null {
  if (rnd() >= GESTURE_RATE) return null;
  const w = { ...WEIGHTS[temper ?? "default"] };
  if (longIdle) w.utouto *= 3;
  const ids = Object.keys(w) as GestureId[];
  let r = rnd() * ids.reduce((s, id) => s + w[id], 0);
  for (const id of ids) {
    r -= w[id];
    if (r < 0) return id;
  }
  return ids[ids.length - 1];
}

/** ぴょんの高さ（ボクセル）。笑うとき（smile）の跳ね 6 と同じくらい。部屋の天井・上のボタンにかからない高さ */
export const PYON_UP = 6;

/** 伸び縮みの段（この中の値だけ使う。絵のキャッシュが増えすぎないように） */
export const SQUASH_LEVELS = [0.88, 0.94, 1, 1.06, 1.12] as const;

/**
 * 仕草の、始まってから ms 後の姿。
 * turn = 向き（こっちを 0 として、時計回りに 0〜7。null は今の向きのまま）
 * sq = 高さの伸び縮み（SQUASH_LEVELS のどれか）、up = 跳ねる高さ（ボクセル）、expr = 顔
 */
export type GesturePose = { turn: number | null; sq: number; up: number; expr: Expr };

export function gesturePose(id: GestureId, ms: number): GesturePose {
  const k = Math.max(0, Math.min(1, ms / GESTURE_MS[id]));
  const D = STACK_STYLE.dirs;
  const pose = (p: Partial<GesturePose>): GesturePose => ({ turn: 0, sq: 1, up: 0, expr: "n", ...p });
  switch (id) {
    case "look":
      // こっちを見て、まばたきして、にこっ
      return pose({ expr: k > 0.45 && k < 0.53 ? "b" : k > 0.62 && k < 0.9 ? "s" : "n" });
    case "kyoro": {
      // こっち → 右 → こっち → 左 → こっち（最後にまばたき）
      const seq = [0, 1, 0, D - 1, 0];
      const i = Math.min(seq.length - 1, Math.floor(k * seq.length));
      return pose({ turn: seq[i], expr: k > 0.9 && k < 0.96 ? "b" : "n" });
    }
    case "nobi":
      // ちぢんでためる → 目をつぶって伸びる → もどって にこっ
      if (k < 0.2) return pose({ sq: k < 0.1 ? 0.94 : 0.88 });
      if (k < 0.65) return pose({ sq: k < 0.3 ? 1.06 : 1.12, expr: "b" });
      if (k < 0.75) return pose({ sq: 1.06, expr: "b" });
      return pose({ expr: k < 0.95 ? "s" : "n" });
    case "pyon": {
      // ためて → 跳ねる（伸びる）→ 着地でつぶれる → もどる
      if (k < 0.15) return pose({ sq: 0.88 });
      if (k < 0.7) {
        const a = (k - 0.15) / 0.55;
        const up = Math.round(Math.sin(a * Math.PI) * PYON_UP);
        return pose({ up, sq: a < 0.5 ? 1.06 : 1, expr: "s" });
      }
      if (k < 0.82) return pose({ sq: 0.88, expr: "s" });
      return pose({ expr: "s" });
    }
    case "kurutto": {
      // こっちから時計回りに一周して、こっちで止まる
      const turn = Math.min(D, Math.floor(k * (D + 2))) % D;
      return pose({ turn, expr: k > 0.85 ? "s" : "n" });
    }
    case "utouto":
      // 目がとじかけては あく → 沈んで 寝息（ふくらむ・しぼむ）→ はっと起きる
      if (k < 0.45) {
        const nod = Math.floor(k * 9) % 2 === 1;
        return pose({ expr: nod ? "b" : "n", sq: nod ? 0.94 : 1 });
      }
      if (k < 0.9) return pose({ expr: "b", sq: Math.floor(k * 12) % 2 ? 0.94 : 0.88 });
      return pose({ expr: "n" });
  }
}

/** 文字列 → 0〜2^32 の数（子ごとのまばたきの間・位相） */
export function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const mix = (a: number, b: number) => {
  let h = Math.imul(a ^ (b + 0x9e3779b9), 2654435761);
  h ^= h >>> 15;
  return h >>> 0;
};

/** まばたきの長さ（秒） */
const BLINK = 0.15;

/**
 * 時刻 t（秒）で目を閉じているか。間は子ごとに 2.6〜3.8 秒、位相もずらす。
 * 4 回に 1 回くらいは 2 回続けてまばたきする
 */
export function blinkAt(t: number, seed: number): boolean {
  const period = 2.6 + (seed % 1000) / 1000 * 1.2;
  const phase = ((seed >>> 10) % 1000) / 1000 * period;
  const u = t + phase;
  const cycle = Math.floor(u / period);
  const at = u - cycle * period; // 0〜period
  if (at > period - BLINK) return true;
  const twice = mix(seed, cycle) % 4 === 0;
  return twice && at > period - BLINK * 3 && at <= period - BLINK * 2;
}
