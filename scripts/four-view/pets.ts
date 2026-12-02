// 4 方向の削り出しで起こすペットの「うしろ・横・上」の絵（scripts/gen-four-view-vox.ts が読む）。正面は支給の PNG（public/pets/<id>/normal.png）そのまま。
// 文字は正面の PNG を pixelsToCharMap にかけたときの文字（同じ色）。正面に無い色は extra で足す。'k' = 線、'.' = 空き。
//   back : うしろから（左右は正面と逆）
//   side : 右から。顔が左を向く
//   top  : 真上から。顔が下
// 大きさ: back = 正面と同じ、side = 正面の高さ × 奥行き、top = 正面の幅 × 奥行き。
// 試作で描いたほかのペット（タローガエル・メロン・レモンMC・カクレキーウィ）は exp/four-view-carve ブランチにある。

import type { RGB } from "../../src/lib/stack";

export type PetViews = {
  id: string;
  back: string[];
  side: string[];
  top: string[];
  /** 左から（うしろが左）。無ければ side を裏返す */
  sideL?: string[];
  /** 正面に無い色 */
  extra?: Record<string, RGB>;
  /** 目の光として扱う文字（正面の白目など） */
  eyeLight?: string[];
  /** 丸く削る版も作るか */
  round?: boolean;
  /** 本番（public/pets/<id>/model.vox）に使う版 */
  use: "carve" | "round";
  /** 描いた時間のめやす（分） */
  minutes: number;
};

// チョコボーイ: 板チョコの箱。横・うしろ・上は板チョコの溝（濃い茶）で区切る
const GROOVE: RGB = [52, 28, 12];
const choco: PetViews = {
  id: "choco-boy",
  use: "carve",
  extra: { G: GROOVE },
  minutes: 15,
  back: [
    "kkkkkkkkkkkkk",
    "kaaaaGaaaaaak",
    "kaaaaGaaaaaak",
    "kaaaaGaaaaaak",
    "kGGGGGGGGGGGk",
    "kaaaaaaGaaaak",
    "kaaaaaaGaaaak",
    "kaaaaaaGaaaak",
    "kGGGGGGGGGGGk",
    "kaaaaGaaaaaak",
    "kaaaaGaaaaaak",
    "kaaaaGaaaaaak",
    "kkkkkkkkkkkkk",
  ],
  side: [
    "kkkkkkkkk",
    "kaaaGaaak",
    "kaaaGaaak",
    "kaaaGaaak",
    "kGGGGGGGk",
    "kaaaGaaak",
    "kaaaGaaak",
    "kaaaGaaak",
    "kGGGGGGGk",
    "kaaaGaaak",
    "kaaaGaaak",
    "kaaaGaaak",
    "kkkkkkkkk",
  ],
  top: [
    "kkkkkkkkkkkkk",
    "kaaaaGaaaaaak",
    "kaaaaGaaaaaak",
    "kaaaaGaaaaaak",
    "kGGGGGGGGGGGk",
    "kaaaaaaGaaaak",
    "kaaaaaaGaaaak",
    "kaaaaaaGaaaak",
    "kkkkkkkkkkkkk",
  ],
};

// スーシンチュウスライム: だいだい色のまるいスライム。赤い粒は背中にも。上にはクリーム色の光
const slime: PetViews = {
  id: "sushinchu-slime",
  use: "round",
  round: true,
  minutes: 15,
  back: [
    "......kkkk......",
    "....kkaaaakk....",
    "...kaaaaaaaak...",
    "..kaaaaaaaaaak..",
    ".kaaaaaaaaaaaak.",
    ".kaaaahaaaaaaak.",
    "kaaaaaaaaaahaaak",
    "kaaaaaaaaaaaaaak",
    "kaaahaaaaaaaaaak",
    "kaaaaaaaahaaaaak",
    ".kaaaaaaaaaaaak.",
    "..kkkkkkkkkkkk..",
  ],
  side: [
    ".....kkkk.....",
    "...kkaaaakk...",
    "..kaefaaaaak..",
    ".kaaaaaaaaaak.",
    ".kaaaaaaaaaak.",
    "kaaaaaaaaaaaak",
    "kaaaaaaaahaaak",
    "kaaaaaaaaaaaak",
    "kaaahaaaaaaaak",
    "kaaaaaaaaaaaak",
    ".kaaaaaaaaaak.",
    "..kkkkkkkkkk..",
  ],
  top: [
    ".....kkkkkk.....",
    "...kkaaaaaakk...",
    "..kaaaaaaaaaak..",
    ".kaaaaaaaaahaak.",
    "kaaaaaaaaaaaaaak",
    "kaaaaaaaaaaaaaak",
    "kaaahaaaaaaaaaak",
    "kaaaaaaaaaaaaaak",
    "kaaaaaaffaaaaaak",
    "kaaaaaffeaaaaaak",
    ".kaaaaaaaaaaaak.",
    "..kaaaaaaaaaak..",
    "...kkaaaaaakk...",
    ".....kkkkkk.....",
  ],
};

// おむすびゴースト: 三角のおにぎり。のりは前からうしろへ回る帯（横には出ない）。横から見ると薄い
const omusubi: PetViews = {
  id: "omusubi-ghost",
  use: "carve", // 丸く削ると、下のふちがぎざぎざになる
  eyeLight: [],
  round: true,
  minutes: 15,
  back: [
    ".......kk.......",
    "......kbbk......",
    ".....kbbbbk.....",
    "....kbbbbbbk....",
    "...kbbbbbbbbk...",
    "..kbbbbbbbbbbk..",
    ".kbbbbbbbbbbbbk.",
    ".kbbbbbbbbbbbbk.",
    "kbbbbbbbbbbbbbbk",
    "kbbffffffffffbbk",
    "kbbffffffffffbbk",
    "kbbbbbbbbbbbbbbk",
    ".kbkbbkbbkbbkbk.",
    "..k..kk..kk..k..",
  ],
  side: [
    "....kk....",
    "...kbbk...",
    "...kbbk...",
    "..kbbbbk..",
    "..kbbbbk..",
    ".kbbbbbbk.",
    ".kbbbbbbk.",
    ".kbbbbbbk.",
    "kbbbbbbbbk",
    "kfbbbbbbfk",
    "kfbbbbbbfk",
    "kbbbbbbbbk",
    ".kbkbbkbk.",
    "..k.kk.k..",
  ],
  top: [
    "....kkkkkkkk....",
    "..kkbbbbbbbbkk..",
    ".kbbbbbbbbbbbbk.",
    "kbbbbbbbbbbbbbbk",
    "kbbbbbbbbbbbbbbk",
    "kbbbbbbbbbbbbbbk",
    "kbbbbbbbbbbbbbbk",
    ".kbbbbbbbbbbbbk.",
    "..kkbbbbbbbbkk..",
    "....kkkkkkkk....",
  ],
};

// フルホンゴースト: 古本。右の横は紙の小口（たての線）、左の横は背表紙（黄色の帯）。うしろは図書カードのポケット
const furuhon: PetViews = {
  id: "furuhon-ghost",
  use: "carve",
  eyeLight: [],
  minutes: 20,
  back: [
    ".kkkkkkkkkkkk.",
    "kaaaaaaaaaaaak",
    "kggggggggggggk",
    "kggggggggggggk",
    "kggggggggggggk",
    "kggmmmmmgggggk",
    "kggmlllmgggggk",
    "kggmmmmmgggggk",
    "kggmmmmmgggggk",
    "kggggggggggggk",
    "kggggggggggggk",
    "kgkggkggkggkgk",
    ".k..kk..kk..k.",
  ],
  side: [
    ".kkkkk.",
    "kammmak",
    "kgmlmgk",
    "kgmlmgk",
    "kgmlmgk",
    "kgmlmgk",
    "kgmlmgk",
    "kgmlmgk",
    "kgmlmgk",
    "kgmlmgk",
    "kgmlmgk",
    "kgkmkgk",
    ".k.k.k.",
  ],
  sideL: [
    ".kkkkk.",
    "kaaaaak",
    "kgggggk",
    "kgaaagk",
    "kgggggk",
    "kgggggk",
    "kgggggk",
    "kgggggk",
    "kgaaagk",
    "kgggggk",
    "kgggggk",
    "kgkgkgk",
    ".k.k.k.",
  ],
  top: [
    "kkkkkkkkkkkkkk",
    "kaaaaaaaaaaaak",
    "kgmmmmmmmmmmmk",
    "kglllllllllllk",
    "kgmmmmmmmmmmmk",
    "kaaaaaaaaaaaak",
    "kkkkkkkkkkkkkk",
  ],
};

export const PET_VIEWS: PetViews[] = [choco, slime, omusubi, furuhon];
