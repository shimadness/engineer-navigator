// テレビの番組（ドット絵の短いループ）。DOM に触らない純ロジック。画面への貼り方と切り替えは furniture-gimmick.ts。
//
// - 画面は横 15 × 縦 9 ドット（だいがめんテレビ tv.vox の正面の青い所）。左上が (0, 0)
// - 番組は「何コマ目か」から 1 コマを描く関数。コマの長さ（ms）とコマ数でループする
// - 時間帯で出やすさが変わる（weight）。深夜は砂嵐が多い
// - 見ている子の反応（react）: laugh = 振り向いて笑う / hop = その場でぴょん / doze = うとうと
//   cue（そのコマに来たら反応する）か、doze なら見はじめてから after ms で
// 中身はすべてオリジナル（実在の番組・局・作品の絵は使わない）。説明の文字は画面に出さない

export const SCREEN_W = 15;
export const SCREEN_H = 9;

/** 色（アプリの色に合わせる） */
export const TV_COLORS = {
  ".": "#0b1030", // 何もない所（暗い画面）
  k: "#12235f", // 線
  w: "#ffffff",
  y: "#ffd84d", // レモン
  g: "#2e9e4f",
  l: "#b8d489", // ライム
  n: "#b08050", // 茶
  d: "#7d5a33", // こげ茶
  r: "#e5484d",
  b: "#004aad",
  s: "#bfe0f8", // 空
  p: "#f24e9c",
  o: "#e8a013",
  e: "#efe8d4", // クリーム
  m: "#8a8a99", // 灰
  a: "#c8c8d4", // 薄い灰
  v: "#7b4bc4", // むらさき
  u: "#2a2f6b", // 夜の青
} as const;
export type TvColor = keyof typeof TV_COLORS;

/** 1 コマ（SCREEN_H 行 × SCREEN_W 文字。文字は TV_COLORS のキー） */
export type TvFrame = string[];

export type TvReaction = "laugh" | "hop" | "doze";

export type TvProgram = {
  id: string;
  /** 一覧（カタログ）に出す名前。画面には出さない */
  title: string;
  /** 1 コマの長さ（ms） */
  ms: number;
  /** ループのコマ数 */
  frames: number;
  draw: (f: number) => TvFrame;
  /** 時間帯（0〜23 時）ごとの出やすさ */
  weight: (hour: number) => number;
  /** 見ている子の反応。cue = そのコマに来たとき（chance の確率で）。doze は見はじめて after ms たったら */
  react?: { kind: TvReaction; cue?: number[]; chance?: number; after?: number };
};

// ---- 描くための小さな道具 ----
class Grid {
  c: string[][];
  constructor(bg: TvColor) {
    this.c = Array.from({ length: SCREEN_H }, () => Array<string>(SCREEN_W).fill(bg));
  }
  set(x: number, y: number, ch: string) {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= 0 && y >= 0 && x < SCREEN_W && y < SCREEN_H && ch !== " ") this.c[y][x] = ch;
  }
  rect(x0: number, y0: number, w: number, h: number, ch: TvColor) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.set(x, y, ch);
  }
  /** 小さな絵を置く（空白は透明） */
  blit(x0: number, y0: number, rows: string[]) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) this.set(x0 + i, y0 + j, row[i]);
    });
  }
  rows(): TvFrame {
    return this.c.map((r) => r.join(""));
  }
}

/** 決まった乱数（同じ番号なら同じ値。砂嵐など） */
function hash(n: number) {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 2 ** 32;
}

const night = (h: number) => h <= 4;

// ---- 小さな絵 ----
const SUN = [" y ", "yyy", " y "];
const SUN_RAYS = ["o o", "   ", "o o"];
const CLOUD = [" ww ", "wwwww"];
const UMBRELLA = [" rrr ", "rrrrr", "  k  ", "  kk "];
const BUNNY = [
  [" w w", " p p", "wwkw", "www "],
  [" w w", "wwkw", "www ", "w w "],
];
const EGG = [" www ", "wwyww"];
const EGG_EDGE = ["     ", "wwwww"];
const EGG_BACK = ["  w  ", "wwwww"];
const STAR = ["  y  ", "yyyyy", " kyk ", " yyy ", " y y "];
const CAN = [" w ", "rrr", "www", "rrr", "rrr"];
const CAN_SIDE = ["w", "r", "w", "r", "r"];

export const TV_PROGRAMS: TvProgram[] = [
  {
    // てんきよほう: 空色の地図に、晴れ → くもり（雨）→ かさ が順に出る
    id: "weather",
    title: "おてんき",
    ms: 260,
    frames: 16,
    draw: (f) => {
      const g = new Grid("s");
      g.rect(0, 7, SCREEN_W, 2, "g");
      g.rect(3, 6, 5, 1, "g");
      g.rect(9, 6, 3, 1, "l");
      // 晴れ（光がちかちか）
      g.blit(1, 2, SUN);
      if (f % 4 < 2) g.blit(1, 1, SUN_RAYS);
      else g.blit(0, 1, ["o   o", "     ", "     ", "     ", "o   o"]);
      if (f >= 4) {
        g.blit(5, 1, CLOUD);
        // 雨つぶが落ちる
        for (const x of [6, 8]) g.set(x, 3 + ((f + x) % 3), "b");
      }
      if (f >= 8) g.blit(10, 2, UMBRELLA);
      // 気温の棒（赤・青）
      g.rect(1, 8, 3, 1, "r");
      if (f >= 4) g.rect(6, 8, 3, 1, "o");
      if (f >= 8) g.rect(11, 8, 3, 1, "b");
      return g.rows();
    },
    weight: (h) => (night(h) ? 0 : h >= 6 && h <= 9 ? 5 : h >= 18 && h <= 19 ? 2 : 1),
  },
  {
    // おりょうり: フライパンで目玉焼きをひっくり返す。湯気がのぼる
    id: "cooking",
    title: "おりょうり",
    ms: 170,
    frames: 14,
    draw: (f) => {
      const g = new Grid("e");
      // 台所の台
      g.rect(0, 7, SCREEN_W, 2, "d");
      g.rect(0, 7, SCREEN_W, 1, "n");
      // フライパン（ふち・なべ底・取っ手）
      g.rect(2, 5, 10, 1, "m");
      g.rect(3, 6, 8, 1, "k");
      g.rect(12, 5, 3, 1, "d");
      // 目玉焼き: 0〜3 は焼いている、4〜11 で宙を舞って裏返る、12〜 はまた焼いている
      const air = [3, 1, 0, 0, 1, 2, 3, 4];
      const k = f - 4;
      if (k >= 0 && k < air.length) {
        const side = [EGG, EGG_EDGE, EGG_BACK, EGG_EDGE][k % 4];
        g.blit(4, air[k], side);
      } else g.blit(4, 4, EGG);
      // 湯気（焼いている間）
      if (k < 0 || k >= air.length)
        for (const sx of [3, 10]) {
          const r = (f + sx) % 4;
          g.set(sx + (r % 2), 3 - r, "a");
        }
      return g.rows();
    },
    weight: (h) => (night(h) ? 0 : h >= 10 && h <= 13 ? 4 : h >= 16 && h <= 18 ? 3 : 1),
    react: { kind: "hop", cue: [10], chance: 0.4 },
  },
  {
    // どうぶつ: 草はらを白いうさぎがぴょんぴょん横切る。ちょうちょも飛ぶ
    id: "animal",
    title: "どうぶつ",
    ms: 150,
    frames: 20,
    draw: (f) => {
      const g = new Grid("s");
      g.rect(0, 5, SCREEN_W, 4, "g");
      for (const x of [1, 5, 9, 13]) g.set(x, 5, "l");
      // 雲（右上）
      g.rect(11, 0, 2, 1, "w");
      g.rect(10, 1, 4, 1, "w");
      // うさぎ: 草の上を左から右へ跳ねる
      const x = (f % 20) - 4;
      const hop = [0, 1, 2, 1][f % 4];
      g.blit(x, 5 - hop, BUNNY[hop > 0 ? 1 : 0]);
      // ちょうちょ
      const bx = 13 - ((f * 0.5) % 14),
        by = 2 + (f % 4 < 2 ? 0 : 1);
      g.set(bx, by, f % 2 ? "y" : "o");
      return g.rows();
    },
    weight: (h) => (night(h) ? 0 : h >= 9 && h <= 16 ? 3 : 1),
    react: { kind: "laugh", cue: [10], chance: 0.5 },
  },
  {
    // スポーツ: 赤と青がパスを回し、最後は赤のロングシュートでゴール（画面のふちが光る）
    id: "sports",
    title: "サッカー",
    ms: 140,
    frames: 26,
    draw: (f) => {
      const g = new Grid("g");
      for (let y = 0; y < SCREEN_H; y += 2) g.set(7, y, "l");
      // ゴール
      g.rect(0, 3, 1, 3, "w");
      g.rect(14, 3, 1, 3, "w");
      // 選手
      const jump = f >= 22 && f % 2 === 0 ? 1 : 0;
      g.rect(3, 4 - jump, 1, 2, "r");
      g.set(3, 3 - jump, "e");
      g.rect(11, 4, 1, 2, "b");
      g.set(11, 3, "e");
      // ボール
      let bx: number;
      if (f < 8) bx = 4 + f;
      else if (f < 16) bx = 10 - (f - 8);
      else if (f < 21) bx = 4 + (f - 16) * 2.2;
      else bx = 14;
      const by = f >= 16 && f < 21 ? 5 - Math.round(Math.sin(((f - 16) / 5) * Math.PI) * 3) : 5;
      g.set(bx, by, "w");
      // ゴール！: ふちがレモン色に点滅
      if (f >= 21 && f % 2 === 1) {
        g.rect(0, 0, SCREEN_W, 1, "y");
        g.rect(0, SCREEN_H - 1, SCREEN_W, 1, "y");
      }
      return g.rows();
    },
    weight: (h) => (night(h) ? 0 : h >= 13 && h <= 21 ? 3 : 1),
    react: { kind: "hop", cue: [21] },
  },
  {
    // アニメ: 流れる集中線の中を、星のヒーローが飛ぶ。最後に決めポーズでぴかっ
    id: "anime",
    title: "アニメ",
    ms: 120,
    frames: 18,
    draw: (f) => {
      const pose = f >= 14;
      const g = new Grid(pose ? "y" : "v");
      if (pose) {
        // 放射線
        for (let i = 0; i < SCREEN_W; i += 2) g.set(i, f % 2 ? 0 : 8, "o");
        for (let j = 0; j < SCREEN_H; j += 2) g.set(f % 2 ? 0 : 14, j, "o");
        g.blit(5, 2, ["  w  ", "wyyyw", " kyk ", " yyy ", "wy yw"]);
      } else {
        // ななめの線が左へ流れる
        for (let j = 0; j < SCREEN_H; j++) for (let i = 0; i < SCREEN_W; i++) if ((i + j * 2 + f * 3) % 7 === 0) g.set(i, j, "p");
        const bob = f % 4 < 2 ? 0 : 1;
        g.blit(5, 2 + bob, STAR);
        // きらきら
        const s = (f * 5) % SCREEN_W;
        g.set(s, 1, "w");
        g.set((s + 7) % SCREEN_W, 7, "w");
      }
      return g.rows();
    },
    weight: (h) => (night(h) ? 0.5 : h >= 16 && h <= 19 ? 4 : h >= 7 && h <= 8 ? 2 : 1),
    react: { kind: "laugh", cue: [14], chance: 0.7 },
  },
  {
    // ニュース: スタジオの机、話す人、下を字幕の帯が流れる。右上に小窓
    id: "news",
    title: "ニュース",
    ms: 240,
    frames: 12,
    draw: (f) => {
      const g = new Grid("b");
      g.rect(0, 0, SCREEN_W, 1, "u");
      // 小窓
      g.rect(10, 1, 4, 3, "s");
      g.set(12, 2, f % 6 < 3 ? "y" : "o");
      // 話す人
      g.rect(5, 1, 3, 1, "k");
      g.rect(5, 2, 3, 2, "e");
      g.set(5, 2, "k");
      g.set(f % 3 === 0 ? 6 : 7, 3, f % 3 === 0 ? "r" : "e");
      g.rect(4, 4, 5, 2, "k");
      g.set(6, 4, "w");
      // 机
      g.rect(2, 6, 10, 1, "n");
      // 字幕の帯
      g.rect(0, 7, SCREEN_W, 2, "w");
      g.rect(0, 7, 2, 2, "r");
      for (let i = 3; i < SCREEN_W; i++) if (hash(i + f) > 0.45) g.set(i, 7 + (hash(i * 3 + f) > 0.5 ? 0 : 1), "k");
      return g.rows();
    },
    weight: (h) => (night(h) ? 1 : h >= 6 && h <= 9 ? 4 : h === 12 ? 3 : h >= 18 ? 3 : 1),
    react: { kind: "doze", after: 6000, chance: 0.5 },
  },
  {
    // コマーシャル: 背景の色がぱっぱと変わり、缶がくるくる回って跳ねる。最後に大写し
    id: "cm",
    title: "コマーシャル",
    ms: 150,
    frames: 16,
    draw: (f) => {
      const bgs: TvColor[] = ["p", "y", "s", "l"];
      const g = new Grid(bgs[Math.floor(f / 4) % 4]);
      if (f < 12) {
        const y = [3, 2, 1, 2][f % 4];
        g.blit(6, y, f % 2 ? CAN_SIDE.map((r) => ` ${r}`) : CAN);
        g.set(2 + (f % 3), 1, "w");
        g.set(12 - (f % 3), 6, "w");
      } else {
        // 大写し＋光
        g.blit(5, 1, [" www ", "rrrrr", "wwwww", "rrrrr", "rrrrr", "rrrrr"]);
        g.set(2, 2, "w");
        g.set(12, 2, "w");
        g.set(1, 6, "w");
        g.set(13, 6, "w");
        g.rect(0, 8, SCREEN_W, 1, "k");
      }
      return g.rows();
    },
    weight: (h) => (night(h) ? 1 : 1.5),
    react: { kind: "hop", cue: [12], chance: 0.6 },
  },
  {
    // うたばん: 夜のステージ。スポットライト、はねる音の棒、音符がのぼる
    id: "music",
    title: "うたばん",
    ms: 160,
    frames: 12,
    draw: (f) => {
      const g = new Grid("u");
      // スポットライト（左右交互）
      const left = f % 4 < 2;
      for (let j = 0; j < 7; j++) {
        const cx = left ? 2 + j : 12 - j;
        g.set(cx, j, "v");
      }
      // 歌う人
      g.rect(7, 2, 1, 1, "e");
      g.rect(6, 3, 3, 2, "p");
      g.set(f % 2 ? 5 : 9, 3, "e");
      // 音の棒
      const cols: TvColor[] = ["p", "y", "l", "s"];
      for (let i = 0; i < SCREEN_W; i += 2) {
        const h = 1 + Math.floor(hash(i * 7 + Math.floor(f / 1)) * 3);
        g.rect(i, SCREEN_H - h, 1, h, cols[(i / 2) % 4]);
      }
      // 音符
      const ny = 5 - (f % 6);
      g.set(11, ny, "w");
      g.set(12, ny - 1, "w");
      g.set(3, ((f + 3) % 6) - 0, "w");
      return g.rows();
    },
    weight: (h) => (night(h) ? 0.5 : h >= 19 ? 4 : 1),
    react: { kind: "hop", cue: [0, 6] },
  },
  {
    // 深夜の砂嵐
    id: "snow",
    title: "すなあらし",
    ms: 80,
    frames: 8,
    draw: (f) => {
      const g = new Grid("m");
      const ramp: TvColor[] = ["k", "m", "a", "w"];
      for (let j = 0; j < SCREEN_H; j++)
        for (let i = 0; i < SCREEN_W; i++) g.set(i, j, ramp[Math.floor(hash(f * 977 + j * 31 + i) * 4)]);
      // ときどき白い帯が流れる
      g.rect(0, (f * 2) % SCREEN_H, SCREEN_W, 1, "a");
      return g.rows();
    },
    weight: (h) => (h <= 4 ? 8 : h === 5 || h === 23 ? 2 : 0),
    react: { kind: "doze", after: 3000, chance: 0.8 },
  },
];

export const tvProgramById = (id: string) => TV_PROGRAMS.find((p) => p.id === id);

/** 時間帯（0〜23 時）で番組を選ぶ。直前の番組（avoid）はなるべく避ける。rnd は 0〜1 */
export function pickProgram(hour: number, rnd: () => number, avoid?: string): TvProgram {
  const list = TV_PROGRAMS.map((p) => ({ p, w: p.id === avoid ? 0 : Math.max(0, p.weight(hour)) }));
  const sum = list.reduce((s, x) => s + x.w, 0);
  if (sum <= 0) return TV_PROGRAMS.find((p) => p.id !== avoid) ?? TV_PROGRAMS[0];
  let r = rnd() * sum;
  for (const x of list) {
    r -= x.w;
    if (r < 0) return x.p;
  }
  return list.findLast((x) => x.w > 0)!.p;
}

/** つけたとき（まん中の白い線が上下に開く）・切り替えたとき（砂嵐）・消すとき（白い点にしぼむ）の 1 コマ */
export function tvEffectFrame(kind: "on" | "off", k: number): TvFrame {
  const g = new Grid(".");
  const mid = Math.floor(SCREEN_H / 2);
  if (kind === "on") {
    // k = 0: 横線、1: 少し開く、2: もう少し
    const r = k;
    g.rect(0, mid - r, SCREEN_W, 2 * r + 1, k === 0 ? "w" : "a");
    g.rect(0, mid, SCREEN_W, 1, "w");
  } else {
    // k = 0: 横線、1: 点
    if (k === 0) g.rect(2, mid, SCREEN_W - 4, 1, "w");
    else g.set(Math.floor(SCREEN_W / 2), mid, "w");
  }
  return g.rows();
}
