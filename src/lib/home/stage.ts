// 舞台（地面の上に物とキャラを並べて 8 方向に回す）の並べ方の型と、ホームの島の並べ方。描画は src/components/stage-scene.tsx。
// 座標はボクセル単位で地面の中心が (0, 0)。x は右、y は手前。島の小道具の .vox は scripts/gen-stage-vox.ts が起こした原本。
// 島に物を足すときはここに1行足す。マイホームの箱庭（リビング）の並べ方は src/lib/home/living3d.ts。

import type { Temper } from "@/lib/stack/gesture";

export type StageItem = {
  id: string;
  /** .vox の場所。"gen:" で始まるものはプログラムで起こす（部屋の床・壁など。src/lib/home/room3d.ts） */
  src: string;
  x: number;
  y: number;
  /** 床からの高さ（壁に掛けるもの・棚に置くもの） */
  z?: number;
  /** 高さの上限（ボクセル）。超える物は形を保ったまま縮めて描く（箱庭で壁より上に出ないように） */
  maxH?: number;
  /** 足元の影の半径（0 で影なし） */
  shadow?: number;
  /** 向きのずれ（0 = 場面と同じ向き） */
  face?: number;
  /** キャラ（まばたき・笑顔・タップで反応）。小道具は false */
  actor?: boolean;
  /** ゆっくり左右を見る */
  look?: boolean;
  /** 色の差し替え（色の番号 → 色）。"var(--lemon)" のような CSS 変数も使える */
  palette?: Record<number, string>;
  /**
   * 描く段: "floor" = 床に敷くもの（ラグなど。いつも一番奥）、"wall" = 部屋の壁（手前側に来た壁は描かない＝カットアウェイ）。
   * 省略時はふつうの物（奥行きの順に描く）
   */
  layer?: "floor" | "wall";
  /** 壁に付いているもの（窓・棚・ポスター）。その壁の直後に描き、壁が手前に回って消えるときは一緒に消える */
  attach?: string;
  /** キャラが床の上を歩き回る（layout.walk の範囲。家具はよける）。ときどき spot のある家具で休む */
  wander?: boolean;
  /** キャラの性格（立ち止まったときの仕草の選びやすさ。src/lib/stack/gesture.ts）。省略時はふつう */
  temper?: Temper;
  /** キャラが休みに行く家具（その子のお気に入り。無ければ空いている家具から選ぶ） */
  home?: string;
  /**
   * 家具でのくつろぎ方（ペットが休みに来る）。sleep = 上で寝る / sit = 座る / top = てっぺん / watch = 横から見る / front = 前に陣取る /
   * view = 画面を前の左のかどの横から見る（テレビ。番組は src/lib/home/furniture-gimmick.ts）
   */
  spot?: "sleep" | "sit" | "top" | "watch" | "front" | "view";
  /** 指で動かせる（onDrag が呼ばれる） */
  movable?: boolean;
  /**
   * ほかの物（歩き回るキャラなど）について回る。その物の足元から、画面の手前へ front・右へ side（ボクセル）。
   * 回しても、いつも画面で見て手前・右に来る（ごはんのお皿をペットの前に出すとき）
   */
  with?: { id: string; front: number; side?: number };
  /** いつも画面の正面を向く（回しても向きを変えない） */
  faceCamera?: boolean;
  /** その物の上に載っている（机の上のガジェット）。どの向きでも、その物より後に描く */
  on?: string;
  /** タップできる（島の家）。押すと onItemTap が呼ばれる。PC では指のカーソルになる */
  tap?: boolean;
  /** 上に「ここ」の印（上下にはねる ▼）を出す。まだ押したことがない tap の物に */
  hint?: boolean;
  /** false で外周の線を引かない（ダンジョンの壁・床。並べたブロックどうしの境目に線が出ず、ひと続きの塊に見える） */
  line?: false;
  /** 描かない（絵は読んでおく）。ダンジョンのまだ見ていないマスのように、出したり消したりする物。顔ぶれを変えずに済む */
  hidden?: boolean;
  /** その場で足踏みする（外から位置を動かして歩かせるキャラ。wander・route でないキャラの歩き） */
  stepping?: boolean;
  /**
   * キャラが決まった道（閉じた折れ線）を歩き続ける（おさんぽの島の一周）。speed はボクセル / 秒、start は歩き出す道のり。
   * 外から hold で立ち止まらせ、control.progress で歩いた道のりを読む
   */
  route?: { pts: { x: number; y: number }[]; speed: number; start?: number };
};

export type StageLayout = {
  ground: string;
  /** 地面の上面の高さ（物の足元が来る z） */
  groundZ: number;
  pitch: number;
  /** 地面の中心が来る高さ（0 = 上端、1 = 下端） */
  centerY: number;
  /** 拡大率を決める幅（ボクセル）。舞台の幅 ÷ これ（画面の実際の画素で刻む。3〜6 倍）。省略時 84 */
  fitWidth?: number;
  /** 拡大率の下限（省略時 3）。広い部屋をスマホ幅で全体表示するときは 2 */
  minScale?: number;
  /** 最初の向き（0〜7。0 = 正面、1・7 = 斜め）。省略時 0。回した向きは覚えない（開くたびにここから） */
  startDir?: number;
  /** 縦長の枠（高さ > 幅）のときの傾き。上から見下ろす角度を深くして、床を縦に広く使う */
  portraitPitch?: number;
  /** ＋−・ピンチで寄れる（3 段まで）。寄ったらドラッグで見回す。キャラをタップしても寄らない */
  zoomable?: boolean;
  /**
   * キャラが手前の物の陰に入ったときの見せ方。
   *   silhouette（省略時・島）: 隠れた所を線の色のシルエットで透かす
   *   outline（リビング）: 透かさない。完全に隠れたときだけ、ふちを 1 ドットの線で見せる（中は塗らない）。
   *     歩く先・休む所を選ぶときも、手前の家具の陰に入る所を避ける
   */
  occlusion?: "silhouette" | "outline";
  /**
   * 部屋の大きさ（床の幅・奥行き・壁の高さ）。渡すと、向きごとに「その向きで部屋がちょうど入る」拡大率にする。
   * 回したときは短いアニメでなめらかに寄り引きする
   */
  room?: { w: number; d: number; h: number };
  /** 歩き回るキャラの範囲（床の座標） */
  walk?: { x0: number; x1: number; y0: number; y1: number };
  /** カメラがこの物（道を歩くキャラ）を追う。大きな島で、主役を画面のまん中に置き続ける */
  follow?: string;
  /** 追う強さ（0〜1。省略時 1）。小さいほど舞台のまん中寄りを見る */
  followK?: number;
  /** 寄っても（＋・ピンチ）追い続ける。ドラッグで見回さない（ダンジョンのように主役を見失わせたくない場面） */
  followZoom?: boolean;
  /** ◀ ▶・横スワイプで回す段数（省略時 1 = 45°。2 にすると 90° ずつ） */
  turnStep?: number;
  /** 開いたあと手の空いた時に、回して見える向きの絵を先に焼いておく（物が多い場面で、初めて回したときに引っかからない） */
  prewarm?: boolean;
  /** 道を歩くキャラの足あと（歩いた所に点を残す。一周したのが見て分かる） */
  trail?: { id: string; color: string };
  /** 舞台の後ろ（CSS の background）。省略時は空色 */
  sky?: string;
  items: StageItem[];
};

export const HOME_STAGE: Omit<StageLayout, "items"> & {
  props: StageItem[];
  player: Omit<StageItem, "id" | "src">;
  /** 家の戸口（家の前の床・戸の高さのまん中）。入るときはここへ寄り、戻ったときはここから引く */
  door: { x: number; y: number; z: number };
  /** 家から戻ったとき、主役が立つ所（戸口の前） */
  doorstep: { x: number; y: number };
} = {
  ground: "/stack/stage/island.vox",
  groundZ: 5,
  pitch: 0.55,
  centerY: 0.72,
  props: [
    // 家はタップでマイホーム（リビング）へ入る。戸は手前の面のまん中（gen-stage-vox.ts の house）
    { id: "house", src: "/stack/stage/house.vox", x: -6, y: -12, tap: true },
    { id: "tree", src: "/stack/stage/tree.vox", x: 12, y: -6, shadow: 9 },
    { id: "mailbox", src: "/stack/stage/mailbox.vox", x: 10, y: 0, shadow: 3 },
  ],
  // 主役も島の上の決まった所に立ち、島と一緒に回る（立ち位置も向きも変わる）。
  // 家が大きいので、島のどこに立たせても 3〜5 の向きでは陰に入る。陰に入った所はシルエットで透かす（stage-scene.tsx）。
  // 最初の向きで一番手前・陰に入る割合が一番小さい所として、手前の中央に立たせている
  player: { x: 0, y: 16, shadow: 6, actor: true, look: true },
  door: { x: -6, y: -1, z: 10 },
  doorstep: { x: -6, y: 5 },
};
