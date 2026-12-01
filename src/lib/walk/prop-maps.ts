// おさんぽの小物のドット絵（文字マップ。1文字=1ドット）と色。2D（world.ts が 1文字=2px で焼く）と
// 3D（island3d.ts が文字マップから立体に起こす）で共用する。小物を足すときはここに1つ足す。

const INK = "#12235f"; // アプリ共通のネイビー輪郭

export const PCOLORS: Record<string, string> = {
  k: INK,
  w: "#ffffff",
  m: "#9aa2b5", // 猫グレー
  M: "#7d8598",
  p: "#f7b2cd",
  n: "#a8794a", // 木
  N: "#8a6039",
  t: "#d9c79a", // 看板の板
  r: "#e05656", // 自販機の赤
  R: "#b23f3f",
  y: "#ffd84d",
  g: "#5f9e4a",
  G: "#487d3a",
  e: "#dfe6f2", // 発光パネル
  s: "#5dade2",
  c: "#79e0d8", // 水晶
  C: "#4db8b0",
  o: "#ff8c2e", // 炎・光る実
  O: "#ffd84d",
  P: "#8d84c9", // 魔界の商人ローブ
  D: "#3a3454", // 暗がり（コウモリ等）
  q: "#f7a8b8", // サンゴ
};

export const PROP_MAPS: Record<string, string[]> = {
  // 道標（ビオーム境界）: 右向きの矢印板
  signpost: [
    "..kkkkkkkk..",
    ".kttttttttk.",
    ".kttkkkkttkk",
    ".kttttttttk.",
    "..kkkkkkkk..",
    ".....kNk....",
    ".....kNk....",
    ".....kNk....",
    ".....kNk....",
    ".....kNk....",
    ".....kNk....",
    "....kkNkk...",
  ],
  // ベンチ
  bench: [
    "kkkkkkkkkkkkkk",
    "knnnnnnnnnnnnk",
    "kkkkkkkkkkkkkk",
    "knnnnnnnnnnnnk",
    "kkkkkkkkkkkkkk",
    ".kNk......kNk.",
    ".kNk......kNk.",
  ],
  // すわり猫（左＝歩いてくるペットの方を見ている）
  cat: [
    ".mm.....mm..",
    ".mMm...mMm..",
    ".mmmmmmmmm..",
    ".mkmmmmkmm..",
    ".mmmwwmmmm..",
    ".mmmmmmmmmM.",
    ".mmmmmmmmmM.",
    ".mmmmmmmmM..",
    ".mm.mm.mm...",
  ],
  // 自販機
  vending: [
    "kkkkkkkkkk",
    "kreeeeeerk",
    "kreeeeeerk",
    "krrrrrrrrk",
    "kryryryrrk",
    "krrrrrrrrk",
    "krrkkkkrrk",
    "krrkeekrrk",
    "krrkkkkrrk",
    "kRRRRRRRRk",
    "kRkkkkkkRk",
    "kkkkkkkkkk",
  ],
  // 電柱
  pole: [
    "kkkkkk",
    ".kNNk.",
    "kkNNkk",
    ".kNNk.",
    ".kNNk.",
    ".kNNk.",
    ".kNNk.",
    ".kNNk.",
    ".kNNk.",
    ".kNNk.",
    ".kNNk.",
    ".kNNk.",
    ".kNNk.",
  ],
  // 葦（河原）
  reed: [
    "..g..g",
    ".gg.gg",
    ".gg.gg",
    "..ggg.",
    "..Ggg.",
    "..GG..",
    "..GG..",
  ],
  // 花（草原）
  flowerP: ["..p.", ".pyp", "..p.", "..g."],
  flowerW: ["..w.", ".wyw", "..w.", "..g."],
  // 岩
  rock: ["..MMm.", ".Mmmmm", "Mmmmmm", "kkkkkk"],
  // すべり台（公園）: 右にはしご・左へすべる
  slide: [
    "........kkkk..",
    "........kyyk..",
    "....kkkkkyyk..",
    "....kyyyyyyk..",
    "...kkkyyyykk..",
    "..kkyyyyk.kNk.",
    ".kkyyyyk..kNk.",
    "kkyyyyk...kNk.",
    "kyyyyk....kNk.",
    "kkkkk.....kNk.",
    "kkkkkkkkkkkkkk",
  ],
  // 街灯（公園）
  lamp: [
    ".kkkk.",
    "kyyyyk",
    "kyyyyk",
    ".kkkk.",
    "..MM..",
    "..MM..",
    "..MM..",
    "..MM..",
    "..MM..",
    "..MM..",
    "..MM..",
    ".kMMk.",
    "kkkkkk",
  ],
  // かかし（田舎道）
  kakashi: [
    "..kkkkk..",
    ".kNNNNNk.",
    "kkkkkkkkk",
    "...kwk...",
    "..kwwwk..",
    "kkkkrkkkk",
    "...krk...",
    "...krk...",
    "...kNk...",
    "...kNk...",
    "..kkNkk..",
  ],
  // 水晶（洞窟）
  crystal: ["...c..", "..ccc.", ".ccCc.", ".cCcc.", "ccccCc", "kkkkkk"],
  // 宝箱（塔）
  chest: [
    ".kkkkkkkk.",
    "kNNNNNNNNk",
    "kNnnnnnnNk",
    "kkkkkkkkkk",
    "kNNkyykNNk",
    "kNNkyykNNk",
    "kkkkkkkkkk",
  ],
  // バッタ（草原）
  batta: [".g...", "gg.g.", ".ggg.", "kgkgk"],
  // カエル（河原・田舎道）
  kaeru: [".g.g.", "gwgwg", "ggggg", "g.g.g"],
  // ハト（街中・公園）
  hato: ["..mm.", ".mmmk", "mmmm.", ".m.m."],
  // コウモリ（洞窟・ぶらさがり）
  koumori: ["..k..", ".kDk.", "DkDkD", ".DDD.", "..D.."],
  // スライム（塔）
  slime: [".ggg.", "ggggg", "gkgkg", "ggggg", "kkkkk"],
  // 光る石碑（塔・異空間）
  sekihi: [
    ".kkkkkk.",
    "kMmmmmMk",
    "kMcCcCMk",
    "kMmmmmMk",
    "kMCcCcMk",
    "kMmmmmMk",
    "kkkkkkkk",
  ],
  // 無人販売所（田舎道）
  hanbai: [
    "kkkkkkkkkkkk",
    "kNNNNNNNNNNk",
    "kkkkkkkkkkkk",
    "kNttttttttNk",
    "kNtgtoottoNk",
    "kNttttttttNk",
    "kkkkkkkkkkkk",
    ".kN......Nk.",
  ],
  // 間欠泉（火山）
  geyser: ["..ee..", ".eeee.", "..ee..", "..ee..", "MMeeMM", "kkkkkk"],
  // あやしい商人（魔界）
  shounin: [
    "..kkkk..",
    ".kPPPPk.",
    "kPPPPPPk",
    "kPkPPkPk",
    "kPPPPPPk",
    ".kPPPPk.",
    "kPPPPPPk",
    "kPPPPPPk",
    "kkPkkPkk",
  ],
  // 光る実（世界樹）
  kinomi: [".OOO.", "OoooO", "OoOoO", "OoooO", ".OOO.", "..N.."],
  // サンゴ（海中）
  sango: [".q..q.", "qq.qq.", ".qqq.q", ".qq.qq", "..qqq.", "kkkkkk"],
  // 雪だるま（雪山）
  yukidaruma: [
    "..rrr..",
    "..rrr..",
    ".wwwww.",
    "wkwwwkw",
    "wwwowww",
    ".wwwww.",
    "wwwwwww",
    "wwwwwww",
    ".kkkkk.",
  ],
  // チェリック星の住人（カエルっぽい）
  seijin: [".g.g.", "gkgkg", "ggggg", "gwwwg", ".ggg.", ".g.g."],
};
