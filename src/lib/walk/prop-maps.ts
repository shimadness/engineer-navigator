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
  h: "#c99a63", // 木の明るい面
  Y: "#d9a22b", // 金の影
  l: "#a8d86e", // 明るい緑（おなか・葉）
  b: "#4f86c6", // 青
  B: "#2f5f9e",
  u: "#fbeed3", // クリーム（猫の胸・顔）
  S: "#c9d0dc", // 石の明るい面
  E: "#6b7387", // 石・鉄の影
  i: "#b7aee8", // 明るい紫
  x: "#c8f6f1", // 水晶の光
  f: "#fff3a6", // 光（街灯・実）
};

export const PROP_MAPS: Record<string, string[]> = {
  // 道標（ビオーム境界）: 矢印を描いた板
  signpost: [
    "kkkkkkkkkkkkk",
    "khhhhhhkhhhhk",
    "ktkkkkkkktttk",
    "kNNNNNNkNNNNk",
    "kkkkkkkkkkkkk",
    ".....kNk.....",
    ".....kNk.....",
    ".....kNk.....",
    ".....kNk.....",
    ".....kNk.....",
    "....lkNkl....",
    "...lkkNkkg...",
  ],
  // ベンチ（背もたれつき）
  bench: [
    "kkkkkkkkkkkkkk",
    "khhhhhhhhhhhhk",
    "kNNNNNNNNNNNNk",
    "kkkkkkkkkkkkkk",
    ".kEk......kEk.",
    "kkkkkkkkkkkkkk",
    "khhhhhhhhhhhhk",
    "knnnnnnnnnnnnk",
    "kkkkkkkkkkkkkk",
    ".kEk......kEk.",
    ".kEk......kEk.",
    "kkkk......kkkk",
  ],
  // すわり猫（左＝歩いてくるペットの方を見ている。しっぽは右で立てる）
  cat: [
    ".k....k.......",
    "kpk..kpk......",
    "kmmkkmmmk.....",
    "kmmmmmmmmk....",
    "kmkmmmkmmk....",
    "kmmmpmmmmk..k.",
    ".kmuuummmmkkMk",
    ".kmuummmmmMkMk",
    ".kmuummmmmMMMk",
    ".kmmkmmkmmMMk.",
    ".kkkkkkkkkkkk.",
  ],
  // 自販機（光る窓に飲みもの・ボタン・取り出し口）
  vending: [
    "kkkkkkkkkk",
    "krwwrrrrRk",
    "kkkkkkkkRk",
    "kebosbyeRk",
    "kebosbyeRk",
    "keeeeeeeRk",
    "keyrlosbRk",
    "keyrlosbRk",
    "krrrrrrrRk",
    "krwrwrwrRk",
    "krrrrrkyRk",
    "krkkkkkrRk",
    "krkeeekrRk",
    "kRkkkkkRRk",
    "kkkkkkkkkk",
  ],
  // 電柱（がいしと看板つき）
  pole: [
    ".k....k.",
    "kwk..kwk",
    "kkkkkkkk",
    "kNNNNNNk",
    "kkkhNkkk",
    "..khNk..",
    "..khNk..",
    ".kkkkkk.",
    ".kyyyyk.",
    ".kykkyk.",
    ".kkkkkk.",
    "..khNk..",
    "..khNk..",
    "..khNk..",
    "..khNk..",
    ".kkhNkk.",
  ],
  // 葦とガマの穂（河原）
  reed: [
    "..k...k.",
    ".kNk.kNk",
    ".kNk.kNk",
    ".kNk..g.",
    "..g..gg.",
    "g.gl.g.l",
    "gg.ggg.g",
    ".gGgGgg.",
    "..GGGG..",
  ],
  // 花（草原）
  flowerP: ["..p..", ".pyp.", "..p..", "l.g.l", ".lgl."],
  flowerW: ["..w..", ".wyw.", "..w..", "l.g.l", ".lgl."],
  // 岩（まるく・光の当たる面つき）
  rock: ["..kkkk..", ".kSmmmk.", "kSmmmmMk", "kmmmmMMk", ".kkkkkk."],
  // すべり台（公園）: 右にはしご・左へすべる
  slide: [
    "........kkkk..",
    "........kbbk..",
    "....kkkkkbbk..",
    "....kffffyyk..",
    "...kkfyyyykk..",
    "..kkfyyyk.kbk.",
    ".kkfyyyk..kkk.",
    "kkfyyyk...kbk.",
    "kfyyyk....kkk.",
    "kkkkk.....kbk.",
    "kkkkkkkkkkkkkk",
  ],
  // 街灯（公園）: あかりの灯った角ランプ
  lamp: [
    "...kk...",
    "..kkkk..",
    ".kffffk.",
    ".kfyyfk.",
    ".kyyyyk.",
    "..kkkk..",
    "...kk...",
    "..kMEk..",
    "..kMEk..",
    "..kMEk..",
    "..kMEk..",
    "..kMEk..",
    "..kMEk..",
    ".kkMEkk.",
    "kkkkkkkk",
  ],
  // かかし（田舎道）: むぎわら帽子・へのへのもへじ・つぎあてのシャツ
  kakashi: [
    "...kkk...",
    "..kyyyk..",
    ".kyyyyyk.",
    "kkkkkkkkk",
    "..kukuk..",
    "..kuuuk..",
    "kkkkkkkkk",
    "yrrbrrrry",
    "kkkrrrkkk",
    "...krk...",
    "...kNk...",
    "...kNk...",
    "..kkNkk..",
  ],
  // 水晶（洞窟）: 大小 2 本・光の筋
  crystal: [
    "....k....",
    "...kxk...",
    "...kcCk..",
    ".k.kxcCk.",
    "kxkkxcCk.",
    "kcCkcccCk",
    "kcCkccCCk",
    "kkkkkkkkk",
  ],
  // 宝箱（塔）: まるいふた・金の角とかんぬき・錠前
  chest: [
    "..kkkkkkkkkk..",
    ".kyhhhhhhhhyk.",
    "kyynnnnnnnnyyk",
    "kyNnnnnnnnnNyk",
    "kkkkkkwykkkkkk",
    "kyNnnkyYknnNyk",
    "kynnnkkkknnnyk",
    "kynnnnnnnnnnyk",
    "kyNNNNNNNNNNyk",
    "kkkkkkkkkkkkkk",
  ],
  // バッタ（草原）
  batta: ["......k.", "..kkkkgk", ".kllggkk", "kGGGGGGk", "k.k..k.k"],
  // カエル（河原・田舎道）: 目玉が上に出た、ほっぺの赤いカエル
  kaeru: [
    ".kkk....kkk.",
    "kwwwkkkkwwwk",
    "kwkwggggwkwk",
    "kpggggggggpk",
    "kggkkkkkkggk",
    "kgGllllllGgk",
    "kGGllllllGGk",
    "kGGGkkkkGGGk",
    "kkkkk..kkkkk",
  ],
  // ハト（街中・公園）: 首の緑の光・くちばし
  hato: [
    "....kkk..",
    "...kmkmk.",
    "...kmmmok",
    ".kkkslmk.",
    "kMMMmmmk.",
    ".kkMmmk..",
    "...o.o...",
  ],
  // コウモリ（洞窟・ぶらさがり）: 光る目
  koumori: [
    "....k....",
    "...kDk...",
    "kk.kDk.kk",
    "kDkDDDkDk",
    "kDDDDDDDk",
    ".kDoDoDk.",
    "..kkkkk..",
  ],
  // スライム（塔）: つやのあるぷるぷる
  slime: [
    "...kkk...",
    "..kgggk..",
    ".kgwlggk.",
    "kgglgggGk",
    "kgkgggkGk",
    "kpgggggpk",
    ".kkkkkkk.",
  ],
  // 光る石碑（塔・異空間）
  sekihi: [
    "..kkkk..",
    ".kSmmmk.",
    "kSmmmmEk",
    "kmcxcxEk",
    "kmmmmmEk",
    "kmxcxcEk",
    "kmmmmmEk",
    "kkkkkkkk",
  ],
  // 無人販売所（田舎道）: しまのひさし・野菜
  hanbai: [
    "kkkkkkkkkkkk",
    "krwrwrwrwrwk",
    "kRkRkRkRkRkk",
    "kNttttttttNk",
    "kNtgGtoOtrNk",
    "kNhhhhhhhhNk",
    "kkkkkkkkkkkk",
    ".kN......Nk.",
  ],
  // 間欠泉（火山）
  geyser: [
    "..e..e..",
    ".e.ee.e.",
    "..esse..",
    "...ss...",
    "..esse..",
    "..esse..",
    "kMmeemMk",
    "kMmmmmMk",
    "kkkkkkkk",
  ],
  // あやしい商人（魔界）: フードの奥に光る目・ランタン
  shounin: [
    "...kkkk...",
    "..kPPPPk..",
    ".kPDDDDPk.",
    ".kPDyDyPk.",
    ".kPDDDDPk.",
    "kPPiiiiPPk",
    "kPPPiPPPkk",
    "kPPPPPPkok",
    "kPPPPPPkOk",
    "kkkkkkkkkk",
  ],
  // 光る実（世界樹）
  kinomi: [
    "...k...",
    "..kNkl.",
    ".kOOOk.",
    "kOffoOk",
    "kOfooOk",
    "kOoooOk",
    ".kOOOk.",
    "..kkk..",
  ],
  // サンゴ（海中）
  sango: [
    "q...q...q",
    "qp.qq..qp",
    ".qq.qp.q.",
    ".pqqqqqq.",
    "..qqpqq..",
    "...qqq...",
    "..MMMMM..",
    ".MmmmmmM.",
  ],
  // 雪だるま（雪山）: バケツの帽子・マフラー・小枝の手
  yukidaruma: [
    "...kkk...",
    "..krrrk..",
    "..kRRRk..",
    ".kwwwwwk.",
    ".kwkwkwk.",
    ".kwwowwk.",
    ".kbbbbbk.",
    "NkwwwbBkN",
    "kwwwkwwwk",
    "kwwwwwwSk",
    ".kkkkkkk.",
  ],
  // チェリック星の住人（カエルっぽい・アンテナつき）
  seijin: [
    "....y....",
    "....k....",
    "..kkkkk..",
    ".kgggggk.",
    "kgwkgkwgk",
    "kpggkggpk",
    ".kglllgk.",
    ".kgk.kgk.",
    ".kkk.kkk.",
  ],
};
