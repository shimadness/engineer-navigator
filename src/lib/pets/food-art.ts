// ごはんのドット絵（文字マップ・1 文字 = 1 ドット）。2D は src/components/pets/food-sprite.tsx が CSS グリッドで描き、
// 3D の箱庭は src/lib/home/food3d.ts がここからボクセルを起こす。
//   k = 線、w = ごはん・牛乳、n = のり、g = メロンパンの皮、y = 焼き目、c = コーヒー、r = ケチャップ・帯、
//   d = たまご、o = たまごの影、p = 旗

/** 色（3D 用。CSS 変数は既定の色で焼く。2D の色表は food-sprite.tsx） */
export const FOOD_HEX: Record<string, string> = {
  w: "#fff8f0",
  n: "#254117",
  g: "#b8e08a",
  y: "#f2dfa8",
  c: "#a9714b",
  r: "#e24b4b",
  d: "#ffd84d",
  o: "#e8a13a",
  p: "#f24e9c",
};

export const FOOD_ART: Record<string, string[]> = {
  onigiri: [
    ".....kk.....",
    "....kwwk....",
    "...kwwwwk...",
    "...kwwwwk...",
    "..kwwwwwwk..",
    "..kwwwwwwk..",
    ".kwwwwwwwwk.",
    ".kwwnnnnwwk.",
    ".kwnnnnnnwk.",
    ".kkkkkkkkkk.",
  ],
  melonpan: [
    "....kkkk....",
    "..kkggggkk..",
    ".kggyggyggk.",
    ".kgyggyggyk.",
    ".kggyggyggk.",
    ".kgyggyggyk.",
    ".kggyggyggk.",
    "..kgggggggk.",
    "...kkkkkk...",
  ],
  "coffee-milk": [
    "....kkkk....",
    "....krrk....",
    "....kwwk....",
    "...kkwwkk...",
    "..kwwwwwwk..",
    "..kwcccckw..",
    "..kwcccckw..",
    "..kwcccckw..",
    "..kwwwwwwk..",
    "...kkkkkk...",
  ],
  "gold-omurice": [
    ".......kpk..",
    ".......kpk..",
    ".......k....",
    "....kkkkk...",
    "..kkdddddkk.",
    ".kdddddddddk",
    ".kddrrrrdddk",
    ".kdddddddddk",
    "..kkddoddkk.",
    "....kkkkk...",
  ],
};
