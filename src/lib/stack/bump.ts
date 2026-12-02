// キャラ同士がぶつかったとき（純ロジック）。描画と歩きの処理は StageScene。
//
// 歩いていて ほかの子に触れるほど近づいたら、重ならないように、どれくらいぶつかるかで 2 段に分ける（contactKind）:
//   - かすめる（足もとが少し触れるだけ）… よろけない。少し横によけて、そのまま歩き続ける（sidestep）
//   - しっかりぶつかる（正面どうし、または足もとが半分以上重なりそう）… 両方が:
//   1. ぼよーん … ぎゅっとつぶれて、少し押し戻される（伸び縮み＋小さく跳ね返る）
//   2. おっとっと … 左右に揺れて、向きが小刻みに変わる
//   3. 顔を見合わせる（か、こっちを向く）で にこっ
//   4. 別々の方向へ歩き出す（ここから先は StageScene の歩き）
// 家具で休んでいる子・止められている子（なでる・ごはん）は押されない。ぶつかった側だけがよろける。
// 同じ 2 体は BUMP.cooldown、部屋の中では BUMP.roomGap の間、しっかりはぶつからない（その間は、かすめたときと同じく横によけて歩く）。
// gesture.ts と同じく、向き・伸び縮み・跳ね・顔（ふつう／まばたき／笑顔）だけで描く（.vox は変えない）。

import type { Expr } from "./anim";
import { STACK_STYLE } from "./style";

export const BUMP = {
  /** 足元の中心どうしが、画面の横にこれより近づいたら「ぶつかった」（ボクセル）。ペットの幅は 13〜16 */
  reach: 13,
  /**
   * 画面の奥行きの向きは、これより近づいたら「ぶつかった」。見下ろしの画面では奥行きが pitch（0.55）倍に縮むので、
   * 前後に並ぶと横に並ぶより重なって見える。22 × 0.55 ≒ 12 ドット離れていれば、奥の子の体はほぼ隠れない
   */
  reachDepth: 22,
  /** 1 回の長さ（ms） */
  ms: 2000,
  /** 押し戻される距離（ボクセル） */
  push: 4,
  /** 同じ 2 体が次にしっかりぶつかるまでの間（ms） */
  cooldown: 12000,
  /** 部屋の中で、しっかりぶつかるのは この間に 1 回まで（ms）。「たまに起きるから可愛い」くらいに。その間はかすめたときと同じく よける */
  roomGap: 20000,
  /**
   * 「しっかりぶつかる」の境目（かすめる／ぶつかるを分ける数字はここだけ）。
   * solid = 歩く先の線と相手の中心のずれ（触れる距離を 1 とした割合）がこれより小さければ、足もとが半分以上重なりそう
   * headOn = 2 体がおたがいに向かって歩いているとき、向きのずれがこの cos 以上なら「正面どうし」
   */
  solid: 0.5,
  headOn: 0.85,
  /** かすめたあと、よけた向きへ寄りながら歩く時間（ms）。すぐまた触れて、こすれ合いながら歩かないように */
  dodgeMs: 600,
  /** よけ続けても行き先へ抜けられないとき（休んでいる子の向こう側へ行きたい など）、この時間で あきらめて別の所へ歩く（ms） */
  dodgeGiveUp: 1200,
} as const;

export type Contact = "graze" | "bump";

/** 床の上の向き (x, y) を、画面の (横 ÷ reach, 奥行き ÷ reachDepth) に直す（触れる距離が 1 の円になる空間） */
function toGap(x: number, y: number, dir: number, dirs: number) {
  const a = (dir * Math.PI * 2) / dirs,
    c = Math.cos(a),
    s = Math.sin(a);
  return { x: (x * c - y * s) / BUMP.reach, y: (x * s + y * c) / BUMP.reachDepth };
}

/**
 * 触れたときに、かすめる（graze）か しっかりぶつかる（bump）か。
 * (dx, dy) = 自分から相手への差、(hx, hy) = 自分の歩く向き、other = 相手の歩く向き（止まっていれば null）、dir = 今の画面の向き
 */
export function contactKind(
  dx: number,
  dy: number,
  hx: number,
  hy: number,
  other: { x: number; y: number } | null,
  dir = 0,
  dirs: number = STACK_STYLE.dirs,
): Contact {
  const hl = Math.hypot(hx, hy),
    dl = Math.hypot(dx, dy);
  if (hl < 1e-6 || dl < 1e-6) return dl < 1e-6 ? "bump" : "graze";
  // 正面どうし: 自分は相手のほうへ、相手は自分のほうへ歩いている
  const ol = other ? Math.hypot(other.x, other.y) : 0;
  if (other && ol > 1e-6) {
    const me = (hx * dx + hy * dy) / (hl * dl),
      them = -(other.x * dx + other.y * dy) / (ol * dl);
    if (me >= BUMP.headOn && them >= BUMP.headOn) return "bump";
  }
  // 歩く先の線と相手の中心のずれ（画面で見た触れる距離を 1 として）。相手が後ろ・横なら かすめるだけ
  const p = toGap(dx, dy, dir, dirs),
    h = toGap(hx, hy, dir, dirs);
  const n = Math.hypot(h.x, h.y);
  const ahead = (p.x * h.x + p.y * h.y) / n;
  if (ahead <= 0) return "graze";
  const miss = Math.abs(p.x * h.y - p.y * h.x) / n;
  return miss < BUMP.solid ? "bump" : "graze";
}

/** かすめるときに よける向き（長さ 1）。歩く向きに直角で、相手から離れるほう */
export function sidestep(dx: number, dy: number, hx: number, hy: number): { x: number; y: number } {
  const hl = Math.hypot(hx, hy) || 1;
  let px = -hy / hl,
    py = hx / hl;
  if (px * dx + py * dy > 0) [px, py] = [-px, -py];
  return { x: px, y: py };
}

/** ぶつかったときの、始まってから ms 後の姿 */
export type BumpPose = {
  /** 相手を向いた向きからのずれ（-1・0・1）。camera のときは使わない */
  wobble: number;
  /** こっちを向く（顔を見合わせる代わりに） */
  camera: boolean;
  /** 高さの伸び縮み（gesture.ts の SQUASH_LEVELS のどれか） */
  sq: number;
  /** 跳ねる高さ（ボクセル） */
  up: number;
  expr: Expr;
  /** 押し戻しの進み（0〜1。距離は BUMP.push を掛ける） */
  push: number;
};

/** 時間の区切り（ms）。ぼよーん → 跳ね返り → おっとっと → にこっ → おしまい */
const T = { squash: 180, bounce: 450, otto: 1150, smile: 1800 } as const;

/**
 * ぶつかってから ms 後の姿。side（1 / -1）で、おっとっとの揺れの向きを 2 体で逆にする。
 * look = "each" なら顔を見合わせて、"camera" ならこっちを向いて笑う
 */
export function bumpPose(ms: number, side: 1 | -1, look: "each" | "camera"): BumpPose {
  const t = Math.max(0, Math.min(BUMP.ms, ms));
  const pose = (p: Partial<BumpPose>): BumpPose => ({ wobble: 0, camera: false, sq: 1, up: 0, expr: "n", push: 1, ...p });
  // ぼよーん: ぎゅっと（目をつぶる）→ 伸びて小さく跳ね返る
  if (t < T.squash) return pose({ sq: 0.88, expr: "b", push: (t / T.squash) * 0.6 });
  if (t < T.bounce) {
    const a = (t - T.squash) / (T.bounce - T.squash);
    return pose({ sq: a < 0.5 ? 1.06 : 1, up: Math.round(Math.sin(a * Math.PI) * 2), push: 0.6 + a * 0.4 });
  }
  // おっとっと: 120ms ごとに 左・右 に揺れて、つぶれたり戻ったり
  if (t < T.otto) {
    const k = Math.floor((t - T.bounce) / 120);
    const w = k % 2 === 0 ? side : -side;
    return pose({ wobble: w, sq: k % 2 === 0 ? 0.94 : 1, up: k % 3 === 2 ? 1 : 0 });
  }
  // にこっ
  if (t < T.smile) return pose({ camera: look === "camera", expr: "s" });
  return pose({ camera: look === "camera", expr: t < BUMP.ms - 80 ? "s" : "n" });
}

/** 2 体の組の名前（どちらから見ても同じ） */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** (x, y) から見て (ox, oy) と反対の向き（長さ 1）。同じ点なら fallback の向き */
export function awayFrom(x: number, y: number, ox: number, oy: number, fallback = 0): { x: number; y: number } {
  const dx = x - ox,
    dy = y - oy,
    d = Math.hypot(dx, dy);
  if (d < 1e-6) return { x: Math.cos(fallback), y: Math.sin(fallback) };
  return { x: dx / d, y: dy / d };
}

/**
 * 2 体の近さ（1 でちょうど触れる。1 より小さいと重なって見える）。dx, dy は床の上の差、dir は今の画面の向き。
 * 画面の横（reach）と奥行き（reachDepth）で、触れるまでの距離を変える（楕円）
 */
export function gapOf(dx: number, dy: number, dir: number, dirs: number = STACK_STYLE.dirs): number {
  const a = (dir * Math.PI * 2) / dirs,
    c = Math.cos(a),
    s = Math.sin(a);
  const side = dx * c - dy * s,
    depth = dx * s + dy * c;
  return Math.hypot(side / BUMP.reach, depth / BUMP.reachDepth);
}

/** (x, y) から (nx, ny) へ動くと、(ox, oy) に触れるほど近づくか（離れる向きの動きは止めない）。dir は今の画面の向き */
export function wouldTouch(x: number, y: number, nx: number, ny: number, ox: number, oy: number, dir = 0): boolean {
  const before = gapOf(x - ox, y - oy, dir),
    after = gapOf(nx - ox, ny - oy, dir);
  return after < 1 && after < before;
}

/** (x, y) を (ox, oy) から step だけ遠ざけた点（重なってしまっているときに、少しずつ離す） */
export function nudgeAway(x: number, y: number, ox: number, oy: number, step: number, fallback = 0): { x: number; y: number } {
  const a = awayFrom(x, y, ox, oy, fallback);
  return { x: x + a.x * step, y: y + a.y * step };
}

/** 今しっかりぶつかってよいか。pairUntil = その 2 体が次にぶつかれる時刻、roomLast = 部屋で最後にぶつかった時刻 */
export function bumpAllowed(now: number, pairUntil: number, roomLast: number): boolean {
  return now >= pairUntil && now - roomLast >= BUMP.roomGap;
}
