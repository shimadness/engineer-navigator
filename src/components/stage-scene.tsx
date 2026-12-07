"use client";

// 舞台（地面の上に物とキャラを並べ、◀ ▶ と横スワイプで 8 方向に回す）。ホームの小島と、マイホームの箱庭（リビング）で使う。
// 何をどこに置くかは呼び出し側の StageLayout（島は src/lib/home/stage.ts、リビングは src/lib/home/living3d.ts）。
// 並べ方の計算は src/lib/stack/scene.ts。止めるとき（撮影など）は StackSprite と同じ: ?nospin / window.__STACK_STATIC__ / 動きを減らす設定。
// 止めているときは、回したときだけ描き直す（キャラは正面・ふつうの顔）。
//
// - キャラも決まった所に立ち、地面と一緒に回る。手前の物の陰に入ったとき（layout.occlusion）:
//   島は隠れた所を線の色のシルエットで透かす。リビングは透かさず、完全に隠れたときだけふちを 1 ドットの線で見せる
// - 部屋（layout.room）: 手前に回ってきた壁は描かない（壁に付いた窓・棚・ポスターも一緒に消える）。
//   向きごとに部屋がちょうど入る拡大率にし、回したときは短いアニメで寄り引きする
// - 寄る（layout.zoomable）: ＋ −・ピンチだけ。寄ったらドラッグで見回す（キャラをタップしても寄らない）
// - 歩き回る（item.wander）: 家具をよけて歩き、ときどき spot のある家具で休む（寝る・座る・てっぺん・前・横）。
//   occlusion が outline なら、今の向きで手前の家具の陰に入る所と、ほかの子のすぐそばを避けて行き先を選ぶ
// - 仕草（item.temper で選びやすさが変わる）: 立ち止まったら 3 回に 1 回くらい、こっちを向いて きょろきょろ・のび〜・ぴょん…。
//   道を歩くキャラ（item.route）も、ときどき立ち止まってする。中身は src/lib/stack/gesture.ts。まばたきは子ごとにずらす
// - ぶつかる: 歩き回るキャラ同士は重ならない。かすめるだけなら横によけて歩き続け、しっかりぶつかったら
//   ぼよーん → おっとっと → にこっ → 別々に歩く。
//   家具で休んでいる子・止められている子は押されない（ぶつかった側だけ）。中身は src/lib/stack/bump.ts
// - 動かす（item.movable）: 指で引きずると onDrag に床の座標を渡す（保存は呼び出し側）
// - 外から: control で笑わせる・立ち止まらせる・画面の位置を聞く
// - 家具のギミック（gimmick）: 毎コマ休んでいる子を渡し、家具の絵を差し替える（テレビの番組）。中身は src/lib/home/furniture-gimmick.ts
// - ダンジョン（src/lib/dungeon/map3d.ts）のための口（どれも省略時は今までどおり）: item.hidden（描かない）・item.stepping（足踏み）・
//   layout.followZoom（寄っても追う）・layout.turnStep（回す段数）・layout.prewarm（回した向きの絵を先に焼く）・
//   onGroundTap（床のタップ）・onTurn（回したとき）・control.place（React を通さずに物を動かす）・control.zoom（外から寄る）

import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from "react";
import {
  parseVox,
  bake,
  shrinkStack,
  outlineOver,
  luminance,
  renderStack,
  modelStack,
  project,
  unproject,
  depthOrder,
  hitTest,
  hiddenMask,
  turnDir,
  faceOf,
  pickGesture,
  gesturePose,
  blinkAt,
  seedOf,
  GESTURE_MS,
  BUMP,
  bumpPose,
  pairKey,
  awayFrom,
  wouldTouch,
  nudgeAway,
  gapOf,
  contactKind,
  sidestep,
  bumpAllowed,
  spotPose,
  STACK_STYLE,
  type Stack,
  type Frame,
  type Model,
  type Palette,
  type Placed,
  type Expr,
  type Step,
  type GestureId,
} from "@/lib/stack";
import {
  loadStackModel,
  isStatic,
  resolveColor,
  subscribeTheme,
  themeSnapshot,
  themeServer,
} from "@/components/stack-sprite";
import type { StageItem, StageLayout } from "@/lib/home/stage";
import { genVox } from "@/lib/home/room3d";
import type { Vox } from "@/lib/stack/vox";
import type { GimmickActor, StageGimmick } from "@/lib/home/furniture-gimmick";

/** "gen:..." の src を起こす関数（部屋の床・壁は room3d.ts。ほかの場面は StageScene の gen で足す） */
export type StageGen = (src: string) => [Vox, Palette] | null;

const stacks = new Map<string, Promise<Stack>>();
function loadStack(src: string, gen?: StageGen): Promise<Stack> {
  let p = stacks.get(src);
  if (!p) {
    if (src.startsWith("gen:")) {
      const g = genVox(src) ?? gen?.(src) ?? null;
      p = g ? Promise.resolve(bake(g[0], g[1])) : Promise.reject(new Error(src));
    } else
      p = fetch(src)
        .then((r) => {
          if (!r.ok) throw new Error(`${src}: ${r.status}`);
          return r.arrayBuffer();
        })
        .then((buf) => {
          const { vox, palette } = parseVox(buf);
          return bake(vox, palette);
        });
    p.catch(() => stacks.delete(src));
    stacks.set(src, p);
  }
  return p;
}

// 高さの上限（StageItem.maxH）で縮めた絵。元の絵ごと・上限ごとに 1 回だけ作る
const fittedCache = new WeakMap<Stack, Map<number, Stack>>();
function fitted(st: Stack | undefined, maxH?: number) {
  if (!st || !maxH || st.h <= maxH) return st;
  let m = fittedCache.get(st);
  if (!m) fittedCache.set(st, (m = new Map()));
  let f = m.get(maxH);
  if (!f) m.set(maxH, (f = shrinkStack(st, maxH)));
  return f;
}

/** 読み込んだ絵（id ごと）。並べ方（位置など）は毎コマ layout から読む */
type Loaded = { id: string; stack?: Stack; model?: Model };
/** 歩き回るキャラの今の様子 */
type Walker = {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  face: number;
  until: number;
  mode: "idle" | "walk" | "go" | "rest" | "route";
  walks: number;
  /** 休んでいる・休みに行く家具の id */
  spot?: string;
  sleep: boolean;
  /** 外から止められている（ごはん・おせわ中）。この間はこちらを向く */
  holdUntil: number;
  /** 道を歩くキャラ（item.route）: 歩いた道のり・道の区切りの長さ・足あと */
  dist?: number;
  trail?: { x: number; y: number }[];
  /** 立ち止まっている間の仕草（src/lib/stack/gesture.ts）。t0 = 始めた時刻 */
  gesture?: { id: GestureId; t0: number };
  /** ほかの子にぶつかって よろけている（src/lib/stack/bump.ts）。from から away へ押し戻される。face = 相手のほうの向き */
  bump?: {
    t0: number;
    from: { x: number; y: number };
    away: { x: number; y: number };
    face: number;
    side: 1 | -1;
    look: "each" | "camera";
  };
  /** 次に歩くとき、この向きへ行く（ぶつかった相手から離れる） */
  away?: { x: number; y: number };
  /** かすめて よけている（t0 = よけ始め、last = 最後によけた時刻、side = よける向き）。BUMP.dodgeMs の間は よけた向きへ寄りながら歩く */
  dodge?: { t0: number; last: number; side: { x: number; y: number } };
};

/** 閉じた折れ線の、各点までの道のり（最後は一周の長さ） */
const routeCum = new WeakMap<object, number[]>();
function cumOf(pts: { x: number; y: number }[]) {
  let c = routeCum.get(pts);
  if (!c) {
    c = [0];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length];
      c.push(c[i] + Math.hypot(b.x - a.x, b.y - a.y));
    }
    routeCum.set(pts, c);
  }
  return c;
}
/** 道のり s の点と進む向き */
function along(pts: { x: number; y: number }[], s: number) {
  const c = cumOf(pts),
    L = c[pts.length];
  const t = ((s % L) + L) % L;
  let i = 0;
  while (i < pts.length - 1 && c[i + 1] < t) i++;
  const a = pts[i],
    b = pts[(i + 1) % pts.length],
    l = c[i + 1] - c[i] || 1,
    k = (t - c[i]) / l;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, dx: b.x - a.x, dy: b.y - a.y };
}
/** 足あとの間隔（ボクセル） */
const TRAIL_STEP = 3;
/** 道を歩くキャラが、仕草をするか考える間（ms）。3 回に 1 回くらいするので、30 秒に 1 回ほど立ち止まる */
const ROUTE_GESTURE_GAP = [8000, 14000] as const;

export type StageControl = {
  /** そのキャラを笑わせて跳ねさせる */
  smile: (id: string) => void;
  /** そのキャラをしばらく立ち止まらせ、こちらを向かせる */
  hold: (id: string, ms: number) => void;
  /** そのキャラの足元の、枠の中での画面の位置（px）と絵の高さ。いなければ null */
  screenOf: (id: string) => { x: number; y: number; h: number } | null;
  /** 今の向き（0〜7） */
  dir: () => number;
  /** 道を歩くキャラ（item.route）が歩いた道のり（ボクセル。一周で道の長さ）。いなければ null */
  progress: (id: string) => number | null;
  /**
   * その物を (x, y) に置く・向きを変える・足踏みさせる（React を通さない。歩かせる間に毎コマ呼ぶ）。
   * 並べ方（layout）の位置より先に効く。null で外して、並べ方の位置に戻す
   */
  place: (id: string, p: Placed2 | null) => void;
  /** 寄る段（0 = 引いたまま）。渡せばその段にして、今の段を返す */
  zoom: (level?: number) => number;
  /**
   * 出入りの動き。"in" = その点へ寄りながら丸く暗転（終わったら暗いまま。次の画面へ移る前に）、
   * "out" = その点に寄った所から引きながら丸く明ける。止めている設定ならすぐ終わる
   */
  fly: (to: ScenePoint, mode: "in" | "out") => Promise<void>;
};
type ScenePoint = { x: number; y: number; z: number };
/** control.place で置く位置と姿（face は場面の向き。省略時は並べ方の face） */
type Placed2 = {
  x: number;
  y: number;
  face?: number;
  stepping?: boolean;
  /** 床から浮かせる高さ（ボクセル。跳ねる・ガタつく。影は床に残す） */
  lift?: number;
};
type Fly = {
  mode: "in" | "out";
  to: ScenePoint;
  from: { x: number; y: number };
  t0: number;
  ms: number;
  base: number;
  resolve: () => void;
};
export type StageDrag = {
  id: string;
  phase: "start" | "move" | "end";
  /** 指の下の床の点（部屋の座標） */
  floor: { x: number; y: number };
  /** 指の下の、床から高さ z の面の上の点（机の天板の上など） */
  at: (z: number) => { x: number; y: number };
  clientX: number;
  clientY: number;
};

const LOOK = [0, 1, 0, STACK_STYLE.dirs - 1];
/** 陰に入ったキャラのシルエットの濃さ（0〜255。中と輪郭） */
const SILHOUETTE = { fill: 100, edge: 235 };
/** occlusion: outline のとき、体（線でない所）の見えている割合がこれ以下なら「完全に隠れた」とみなす */
const HIDDEN_VISIBLE_MAX = 0.03;
/** 行き先を選ぶとき、体のこれ以上が手前の物に隠れる所は避ける */
const AVOID_HIDDEN = 0.35;
/** 行き先を選ぶとき、ほかの子とこれ以上離れていればよしとする（ボクセル） */
const SPREAD = 16;
/** 寄れる段の数 */
const ZOOM_MAX = 3;
/** 歩く速さ（ボクセル / 秒） */
const WALK_SPEED = 7;
/** 回したとき・寄ったときの拡大率のアニメの長さ（ms） */
const SCALE_ANIM = 260;
/** 出入り（fly）: 寄る倍率・長さ（ms）・寄りきったとき狙った点が来る高さ（0 = 上端） */
const FLY = { zoom: 2.6, in: 750, out: 700, centerY: 0.55 };
/** 「ここ」の印（▼）の形 */
const HINT = ["#######", ".#####.", "..###..", "...#..."];

export function StageScene(props: {
  layout: StageLayout;
  className?: string;
  children?: ReactNode;
  /** キャラをタップしたとき。floor は指の下の床の点（場面の座標。キャラの頭が奥のマスにかかっているときに使う） */
  onActorTap?: (id: string, floor: { x: number; y: number }) => void;
  /** タップできる物（item.tap）をタップしたとき */
  onItemTap?: (id: string) => void;
  /** 動かせる物（movable）を指で引きずったとき */
  onDrag?: (d: StageDrag) => void;
  /** キャラにも、タップできる物にも当たらないタップ。指の下の床の点（場面の座標）を渡す */
  onGroundTap?: (floor: { x: number; y: number }) => void;
  /** 回したとき（新しい向き 0〜7） */
  onTurn?: (dir: number) => void;
  /** 開いたとき、この点に寄った所から引きながら丸く明ける（別の画面から入ってきたとき）。最初の 1 回だけ */
  intro?: ScenePoint;
  /** 出入りの動きが始まった・終わった（外に置いたボタンを隠すとき） */
  onFlying?: (flying: boolean) => void;
  /** "gen:..." の src を起こす（部屋の床・壁のほかに、その場面だけの地面や小物があるとき） */
  gen?: StageGen;
  /** 外から動かす（笑わせる・立ち止まらせる・画面の位置を聞く・出入りの動き） */
  ref?: Ref<StageControl>;
  /** 家具のギミック（テレビの番組など）。止めているときは呼ばない */
  gimmick?: StageGimmick;
}) {
  const { layout, className, children, onActorTap, onItemTap, onDrag, onGroundTap, onTurn, intro, onFlying, gen, ref } = props;
  const genRef = useRef(gen);
  const gimmickRef = useRef(props.gimmick);
  useEffect(() => {
    gimmickRef.current = props.gimmick;
  });
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<{ ground: Stack; items: Map<string, Loaded> } | null>(null);
  const theme = useSyncExternalStore(subscribeTheme, themeSnapshot, themeServer);
  // 毎コマ最新の並べ方・呼び出し先を読む（家具を動かしても絵を読み直さない）
  const layoutRef = useRef(layout);
  const cbRef = useRef({ onActorTap, onItemTap, onDrag, onGroundTap, onTurn, onFlying });
  useEffect(() => {
    layoutRef.current = layout;
    cbRef.current = { onActorTap, onItemTap, onDrag, onGroundTap, onTurn, onFlying };
  });
  // 出入りの動きの間は、ボタン・札を消して指の操作を受けない
  const [flying, setFlying] = useState(!!intro);
  const flyingRef = useRef(!!intro);
  const introRef = useRef(intro);
  const hoverRef = useRef<(clientX: number, clientY: number) => boolean>(() => false);
  useEffect(() => {
    cbRef.current.onFlying?.(flying);
  }, [flying]);
  const hasDrag = !!onDrag;
  const dirRef = useRef(layout.startDir ?? 0);
  const redrawRef = useRef<() => void>(() => {});
  const refitRef = useRef<() => void>(() => {});
  const tapRef = useRef<(x: number, y: number) => void>(() => {});
  const zoomRef = useRef(0);
  const [zoomed, setZoomed] = useState(false);
  const camRef = useRef({ x: 0, y: 0 });
  const zoomByRef = useRef<(delta: number) => void>(() => {});
  const panByRef = useRef<(dx: number, dy: number) => void>(() => {});
  const grabRef = useRef<(clientX: number, clientY: number) => string | null>(() => null);
  const dragToRef = useRef<(clientX: number, clientY: number, z?: number) => { x: number; y: number }>(() => ({ x: 0, y: 0 }));
  /** onDrag に渡す、指の下の点（床と、任意の高さ） */
  const dragAt = (id: string, phase: StageDrag["phase"], clientX: number, clientY: number): StageDrag => ({
    id,
    phase,
    floor: dragToRef.current(clientX, clientY),
    at: (z) => dragToRef.current(clientX, clientY, z),
    clientX,
    clientY,
  });
  const walkersRef = useRef(new Map<string, Walker>());
  // control.place で外から置いた物（並べ方の位置より先に効く）
  const placedRef = useRef(new Map<string, Placed2>());
  // 指の動き（横スワイプで回す・寄っているときはドラッグで見回す・2 本指でピンチ・家具を引きずる）
  const pointers = useRef(new Map<number, { x: number; y: number; x0: number; y0: number }>());
  const pinch = useRef<{ dist: number } | null>(null);
  const dragged = useRef(false);
  const grabbing = useRef<string | null>(null);
  // 絵の読み込みは「どの絵を使うか」が変わったときだけ
  const srcKey = JSON.stringify([layout.ground, layout.items.map((i) => [i.id, i.src, !!i.actor])]);

  useEffect(() => {
    let alive = true;
    const [ground, list] = JSON.parse(srcKey) as [string, [string, string, boolean][]];
    const g = genRef.current;
    Promise.all([
      loadStack(ground, g),
      Promise.all(
        list.map(async ([id, src, actor]): Promise<Loaded> =>
          actor ? { id, model: await loadStackModel(src, false) } : { id, stack: await loadStack(src, g) },
        ),
      ),
    ])
      .then(([g, items]) => alive && setScene({ ground: g, items: new Map(items.map((l) => [l.id, l])) }))
      .catch(() => {
        // 読めなければ空の舞台のまま（札とボタンは出ている）
        if (!alive) return;
        introRef.current = undefined;
        flyingRef.current = false;
        setFlying(false);
      });
    return () => {
      alive = false;
    };
  }, [srcKey]);

  const controlRef = useRef<(Omit<StageControl, "place" | "zoom"> & { redraw: () => void }) | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      smile: (id) => controlRef.current?.smile(id),
      hold: (id, ms) => controlRef.current?.hold(id, ms),
      screenOf: (id) => controlRef.current?.screenOf(id) ?? null,
      dir: () => dirRef.current,
      progress: (id) => controlRef.current?.progress(id) ?? null,
      fly: (to, mode) => controlRef.current?.fly(to, mode) ?? Promise.resolve(),
      place: (id, p) => {
        if (p) placedRef.current.set(id, p);
        else placedRef.current.delete(id);
        controlRef.current?.redraw();
      },
      zoom: (level) => {
        if (level !== undefined && !flyingRef.current) zoomByRef.current(level - zoomRef.current);
        return zoomRef.current;
      },
    }),
    [],
  );
  useEffect(() => {
    const cv = canvasRef.current,
      box = boxRef.current;
    if (!scene || !cv || !box) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const line = resolveColor("var(--line, #12235f)");
    let L = layoutRef.current;
    let pitch = L.pitch;
    const byId = () => new Map(L.items.map((i) => [i.id, i]));
    let items = byId();
    // キャラの色: .vox の色に差し替えをかぶせ、CSS 変数は今のきせかえパレットで解く
    const pals = new Map<string, Palette>();
    for (const l of scene.items.values())
      if (l.model) {
        const pal = l.model.palette.slice();
        for (const [i, c] of Object.entries(items.get(l.id)?.palette ?? {})) pal[Number(i)] = resolveColor(c);
        pals.set(l.id, pal);
      }
    const images = new WeakMap<Frame, HTMLCanvasElement>();
    const imageOf = (f: Frame) => {
      let c = images.get(f);
      if (!c) {
        c = document.createElement("canvas");
        c.width = f.w;
        c.height = f.h;
        const g = c.getContext("2d");
        if (g) {
          const img = g.createImageData(f.w, f.h);
          img.data.set(new Uint8Array(f.px.buffer, f.px.byteOffset, f.px.byteLength));
          g.putImageData(img, 0, 0);
        }
        images.set(f, c);
      }
      return c;
    };

    const still = isStatic();
    let px = 4,
      cw = 0,
      ch = 0,
      ox = 0,
      oy = 0,
      placed: Placed<string>[] = [],
      last = performance.now(),
      anim: { from: number; to: number; t0: number } | null = null;
    const smileUntil = new Map<string, number>();
    const t0 = performance.now();
    const dims = (id: string) => fitted(scene.items.get(id)?.stack, items.get(id)?.maxH);

    // ---- 歩き回るキャラ（歩く → 家具で休む → また歩く） ----
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const walkers = walkersRef.current;
    // よける物: 床に置いた物の足元の長方形（少し広げる）。机の上の物・壁の物・床に敷く物はよけない
    const obstacles = () =>
      L.items
        .filter((i) => !i.layer && !i.actor && !i.attach && !i.on && !i.hidden && dims(i.id))
        .map((i) => {
          // ついて回る物（ごはんのお皿）は、今の居場所でよける
          const p = i.with ? posOf(i.id) : i;
          const st = dims(i.id)!;
          const side = i.face === 2 || i.face === 6;
          const hw = (side ? st.d : st.w) / 2 + 3,
            hd = (side ? st.w : st.d) / 2 + 3;
          return { x0: p.x - hw, x1: p.x + hw, y0: p.y - hd, y1: p.y + hd };
        });
    const clear = (x0: number, y0: number, x1: number, y1: number) => {
      // 今いる所が物の中（家具を動かした・おすすめ配置で並べ替えた直後など）なら、その物からは出られるように
      const inside = (o: { x0: number; x1: number; y0: number; y1: number }) => x0 > o.x0 && x0 < o.x1 && y0 > o.y0 && y0 < o.y1;
      const os = obstacles().filter((o) => !inside(o));
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
      for (let k = 0; k <= n; k++) {
        const x = x0 + ((x1 - x0) * k) / n,
          y = y0 + ((y1 - y0) * k) / n;
        if (os.some((o) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1)) return false;
      }
      return true;
    };
    const poseAt = (spotId: string) => {
      const it = items.get(spotId),
        st = dims(spotId);
      if (!it?.spot || !st) return null;
      const p = spotPose(it.spot, { x: it.x, y: it.y, w: st.w, d: st.d, h: st.h, flat: it.layer === "floor", onWall: !!it.attach });
      // 机の上の物で休むときは、机の高さの分だけ上。歩いて寄る所は、歩ける範囲の中
      const A = L.walk;
      const approach = A
        ? { x: Math.max(A.x0, Math.min(A.x1, p.approach.x)), y: Math.max(A.y0, Math.min(A.y1, p.approach.y)) }
        : p.approach;
      return { ...p, z: p.z + (it.attach ? 0 : (it.z ?? 0)), approach };
    };
    const syncWalkers = () => {
      for (const it of L.items) {
        if (it.route && !walkers.has(it.id)) {
          const dist = it.route.start ?? 0;
          const p = along(it.route.pts, dist);
          walkers.set(it.id, {
            x: p.x,
            y: p.y,
            z: 0,
            tx: p.x,
            ty: p.y,
            face: faceOf(p.dx, p.dy),
            until: 0,
            mode: "route",
            walks: 0,
            sleep: false,
            holdUntil: 0,
            dist,
            trail: [],
          });
          continue;
        }
        if (!it.wander || !L.walk || walkers.has(it.id)) continue;
        walkers.set(it.id, {
          x: it.x,
          y: it.y,
          z: 0,
          tx: it.x,
          ty: it.y,
          face: 0,
          until: performance.now() + rnd(400, 2500),
          mode: "idle",
          walks: Math.floor(rnd(1, 3)),
          sleep: false,
          holdUntil: 0,
        });
      }
      for (const [id, w] of walkers) {
        if (!items.get(id)?.wander && !items.get(id)?.route) walkers.delete(id);
        // 休んでいた家具が無くなった（しまった）ら、床に降りる
        else if (w.spot && !items.has(w.spot)) Object.assign(w, { z: 0, sleep: false, spot: undefined, mode: "idle", until: 0 });
      }
    };
    const moveTo = (w: Walker, tx: number, ty: number, mode: Walker["mode"]) => {
      w.tx = tx;
      w.ty = ty;
      w.mode = mode;
      w.face = faceOf(tx - w.x, ty - w.y);
    };
    // 立ち止まったとき、3 回に 1 回くらい仕草をする（性格で選ぶ）。する間は止まっている時間をのばす
    const startGesture = (id: string, w: Walker, now: number, longIdle = false) => {
      const g = pickGesture(items.get(id)?.temper, Math.random, longIdle);
      if (!g) return;
      w.gesture = { id: g, t0: now };
      w.until = Math.max(w.until, now + GESTURE_MS[g] + 400);
    };
    // ---- ぶつかる（src/lib/stack/bump.ts）: 重ならずに止まって、ぼよーん → おっとっと → にこっ → 別々に歩く ----
    const bumpCool = new Map<string, number>();
    let roomBumpAt = -Infinity;
    /** 押されない子（家具で休んでいる・止められている・笑っている） */
    const fixed = (id: string, o: Walker, now: number) =>
      o.mode === "rest" || o.holdUntil > now || (smileUntil.get(id) ?? 0) > now;
    const inWalk = (x: number, y: number) => {
      const A = L.walk;
      return !A || (x >= A.x0 && x <= A.x1 && y >= A.y0 && y <= A.y1);
    };
    const startBump = (w: Walker, o: Walker, now: number, side: 1 | -1, look: "each" | "camera") => {
      const away = awayFrom(w.x, w.y, o.x, o.y, side > 0 ? 0 : Math.PI);
      Object.assign(w, {
        gesture: undefined,
        spot: undefined,
        mode: "idle",
        tx: w.x,
        ty: w.y,
        bump: { t0: now, from: { x: w.x, y: w.y }, away, face: faceOf(o.x - w.x, o.y - w.y), side, look },
      });
    };
    /** 歩いていた id が、oid に触れるほど近づいた。かすめるだけなら横によけて歩き続け、しっかりぶつかったら よろける */
    const collide = (id: string, w: Walker, oid: string, o: Walker, now: number, hx: number, hy: number, step: number) => {
      const key = pairKey(id, oid);
      const walking = (o.mode === "walk" || o.mode === "go") && !o.bump;
      const kind = contactKind(o.x - w.x, o.y - w.y, hx, hy, walking ? { x: o.tx - o.x, y: o.ty - o.y } : null, dirRef.current);
      if (kind === "bump" && bumpAllowed(now, bumpCool.get(key) ?? 0, roomBumpAt) && !o.bump) {
        bumpCool.set(key, now + BUMP.ms + BUMP.cooldown);
        roomBumpAt = now;
        const look = Math.random() < 0.5 ? "each" : "camera";
        startBump(w, o, now, 1, look);
        // 休んでいる子・止められている子は押されない（ぶつかった側だけがよろける）
        if (!fixed(oid, o, now)) startBump(o, w, now, -1, look);
        return;
      }
      // かすめる（か、さっきぶつかったばかり）: 少し横によけて、そのまま歩き続ける
      const sd = sidestep(o.x - w.x, o.y - w.y, hx, hy);
      const stuck = !!w.dodge && now - w.dodge.last < BUMP.dodgeMs && now - w.dodge.t0 > BUMP.dodgeGiveUp;
      for (const fwd of stuck ? [] : [0.5, 0]) {
        const nx = w.x + (sd.x + hx * fwd) * step,
          ny = w.y + (sd.y + hy * fwd) * step;
        if (!inWalk(nx, ny) || !clear(w.x, w.y, nx, ny) || blocker(id, w, nx, ny)) continue;
        w.dodge = { t0: w.dodge && now - w.dodge.last < BUMP.dodgeMs ? w.dodge.t0 : now, last: now, side: sd };
        Object.assign(w, { x: nx, y: ny });
        return;
      }
      // よけられない（壁ぎわ・家具のすき間）・よけ続けても抜けられない: 止まって、離れる向きへ歩き直す
      w.dodge = undefined;
      Object.assign(w, { mode: "idle", spot: undefined, tx: w.x, ty: w.y, walks: Math.max(1, w.walks), until: now + rnd(300, 700), away: awayFrom(w.x, w.y, o.x, o.y) });
    };
    /** ぶつかる相手になるか（道を歩く子・キャットタワーのてっぺんなど高い所で休んでいる子は除く） */
    const near = (w: Walker, o: Walker) => o.mode !== "route" && Math.abs(o.z - w.z) <= 6;
    /** id が (nx, ny) へ動くと近づきすぎる相手 */
    const blocker = (id: string, w: Walker, nx: number, ny: number): [string, Walker] | null => {
      for (const [k, o] of walkers)
        if (k !== id && near(w, o) && wouldTouch(w.x, w.y, nx, ny, o.x, o.y, dirRef.current)) return [k, o];
      return null;
    };
    const avoid = () => L.occlusion === "outline";
    // 今の向きで、その子が (x, y, z) に立ったとき、体のどれだけが手前の物に隠れるか（0〜1）。
    // 前の絵（placed）のその子の絵の大きさで見積もる。まだ描いていなければ 0
    const hiddenAt = (id: string, x: number, y: number, z = 0, depthBias = 0) => {
      const self = placed.find((q) => q.item === id);
      if (!self) return 0;
      const dir = dirRef.current;
      const p = project({ x, y, z: L.groundZ + z }, dir, { pitch });
      const back = {
        ...self,
        x0: Math.round(ox + p.x - self.frame.pivotX),
        y0: Math.round(oy + p.y - self.frame.pivotY),
      };
      const depth = p.depth + depthBias;
      const front = placed.filter((q) => {
        const it = items.get(q.item);
        if (!it || it.actor || it.layer || q.item === id) return false;
        const pos = posOf(q.item);
        return project(pos, dir, { pitch }).depth > depth;
      });
      if (!front.length) return 0;
      const { mask } = hiddenMask(back, front);
      let body = 0,
        hid = 0;
      for (let i = 0; i < mask.length; i++)
        if (self.frame.solid[i]) {
          body++;
          if (mask[i]) hid++;
        }
      return body ? hid / body : 0;
    };
    // ほかの子（今いる所と行き先）からの近さ
    const crowd = (id: string, x: number, y: number) => {
      let m = Infinity;
      for (const [k, o] of walkers) {
        if (k === id) continue;
        m = Math.min(m, Math.hypot(o.x - x, o.y - y), Math.hypot(o.tx - x, o.ty - y));
      }
      return m;
    };
    const pickWalk = (id: string, w: Walker) => {
      const A = L.walk!;
      // ぶつかった後は、相手から離れる向きの所を先に探す
      const away = w.away;
      w.away = undefined;
      // 候補をいくつか引き、陰に入らない所のうち、ほかの子から十分離れた所（なければ一番離れた所）へ
      let best: { x: number; y: number; d: number } | null = null;
      for (let i = 0; i < 16; i++) {
        const tx = rnd(A.x0, A.x1),
          ty = rnd(A.y0, A.y1);
        if (Math.hypot(tx - w.x, ty - w.y) <= 8 || !clear(w.x, w.y, tx, ty)) continue;
        if (away && i < 12 && (tx - w.x) * away.x + (ty - w.y) * away.y <= 0) continue;
        if (!avoid()) return moveTo(w, tx, ty, "walk");
        if (hiddenAt(id, tx, ty) > AVOID_HIDDEN) continue;
        const d = crowd(id, tx, ty);
        if (d >= SPREAD) return moveTo(w, tx, ty, "walk");
        if (!best || d > best.d) best = { x: tx, y: ty, d };
      }
      if (best) return moveTo(w, best.x, best.y, "walk");
      w.until = performance.now() + 800;
    };
    const pickRest = (id: string, w: Walker) => {
      // その子のお気に入り（きょう使う家具）→ 空いている家具 → なければその場で休む
      const taken = new Set([...walkers.entries()].filter(([k, o]) => k !== id && o.spot).map(([, o]) => o.spot));
      const home = items.get(id)?.home;
      // 今の向きで、休む姿が手前の家具の陰に入る家具は選ばない（回せばまた選ばれる）
      const visible = (spotId: string) => {
        if (!avoid()) return true;
        const p = poseAt(spotId);
        return !!p && hiddenAt(id, p.x, p.y, p.z, 0.5) <= AVOID_HIDDEN;
      };
      const free = L.items.filter((i) => i.spot && !taken.has(i.id) && dims(i.id) && visible(i.id));
      const spot =
        home && free.some((i) => i.id === home) ? home : free.length ? free[Math.floor(rnd(0, free.length))].id : null;
      const pose = spot ? poseAt(spot) : null;
      if (!spot || !pose) {
        const now = performance.now();
        w.mode = "idle";
        w.walks = Math.floor(rnd(2, 4));
        w.until = now + rnd(2000, 4000);
        startGesture(id, w, now, true);
        return;
      }
      w.spot = spot;
      moveTo(w, pose.approach.x, pose.approach.y, "go");
    };
    const stepWalkers = (now: number, dt: number) => {
      for (const [id, w] of walkers) {
        if ((smileUntil.get(id) ?? 0) > now || w.holdUntil > now) {
          w.gesture = undefined; // 笑う・止められるときは仕草をやめる
          w.bump = undefined;
          continue;
        }
        if (w.bump) {
          // よろけている: 押し戻されて、終わったら相手と反対のほうへ歩き出す
          const b = w.bump,
            ms = now - b.t0;
          const p = bumpPose(ms, b.side, b.look);
          const nx = b.from.x + b.away.x * BUMP.push * p.push,
            ny = b.from.y + b.away.y * BUMP.push * p.push;
          if (inWalk(nx, ny) && clear(w.x, w.y, nx, ny)) Object.assign(w, { x: nx, y: ny });
          if (ms < BUMP.ms) continue;
          Object.assign(w, { bump: undefined, mode: "idle", walks: Math.max(1, w.walks), until: now, away: b.away });
          continue;
        }
        if (w.gesture) {
          if (now - w.gesture.t0 < GESTURE_MS[w.gesture.id]) continue;
          // 仕草のあとは、こっちを向いたまま（次に歩き出すまで顔が見える）
          w.gesture = undefined;
          w.face = (STACK_STYLE.dirs - dirRef.current) % STACK_STYLE.dirs;
        }
        const r = w.mode === "route" ? items.get(id)?.route : undefined;
        if (r) {
          // ときどき立ち止まって仕草をする
          if (!w.until) w.until = now + rnd(...ROUTE_GESTURE_GAP);
          else if (now > w.until) {
            w.until = now + rnd(...ROUTE_GESTURE_GAP);
            startGesture(id, w, now);
            if (w.gesture) continue;
          }
          // 決まった道を歩き続ける。足あとは TRAIL_STEP ごとに、左右交互に少しずらして残す
          const before = w.dist ?? 0;
          w.dist = before + r.speed * dt;
          const p = along(r.pts, w.dist);
          Object.assign(w, { x: p.x, y: p.y, face: faceOf(p.dx, p.dy) });
          if (w.trail && Math.floor(w.dist / TRAIL_STEP) > Math.floor(before / TRAIL_STEP)) {
            const n = Math.hypot(p.dx, p.dy) || 1,
              side = Math.floor(w.dist / TRAIL_STEP) % 2 ? 1 : -1;
            w.trail.push({ x: p.x - (p.dy / n) * side, y: p.y + (p.dx / n) * side });
            // 一周ぶん（道の長さ ÷ 間隔）より古い足あとは消す
            const max = Math.ceil(cumOf(r.pts)[r.pts.length] / TRAIL_STEP);
            if (w.trail.length > max) w.trail.shift();
          }
          continue;
        }
        if (w.mode === "idle") {
          // 立っている所がほかの子と重なっている（休み終わりに家具から降りた所など）: 少しずつ離れる
          for (const [k, o] of walkers) {
            if (k === id || !near(w, o) || gapOf(w.x - o.x, w.y - o.y, dirRef.current) >= 0.9) continue;
            const n = nudgeAway(w.x, w.y, o.x, o.y, WALK_SPEED * 0.5 * dt, id < k ? 0 : Math.PI);
            if (inWalk(n.x, n.y) && clear(w.x, w.y, n.x, n.y)) Object.assign(w, n);
          }
        }
        if (w.mode === "idle" || w.mode === "rest") {
          if (now < w.until) continue;
          if (w.mode === "rest") {
            // 休み終わり: 家具から降りて、また歩く
            const pose = w.spot ? poseAt(w.spot) : null;
            if (pose) Object.assign(w, { x: pose.approach.x, y: pose.approach.y });
            Object.assign(w, { z: 0, sleep: false, spot: undefined, mode: "idle", walks: Math.floor(rnd(2, 4)), until: now + 400 });
            continue;
          }
          if (w.walks > 0) pickWalk(id, w);
          else pickRest(id, w);
          continue;
        }
        const dx = w.tx - w.x,
          dy = w.ty - w.y,
          d = Math.hypot(dx, dy),
          step = WALK_SPEED * dt;
        // かすめた直後は、よけた向きへ寄りながら歩く
        let hx = dx / d,
          hy = dy / d;
        const veer = !!w.dodge && now - w.dodge.last < BUMP.dodgeMs;
        if (veer && w.dodge) {
          const vx = hx + w.dodge.side.x,
            vy = hy + w.dodge.side.y,
            vl = Math.hypot(vx, vy) || 1;
          [hx, hy] = [vx / vl, vy / vl];
        }
        // ほかの子に触れるほど近づくなら、重ならないように よける か ぶつかる
        const next = d > step ? { x: w.x + hx * step, y: w.y + hy * step } : { x: w.tx, y: w.ty };
        const hit = blocker(id, w, next.x, next.y);
        if (hit) {
          collide(id, w, hit[0], hit[1], now, dx / d, dy / d, step);
          continue;
        }
        if (d > step) {
          if (veer && (!inWalk(next.x, next.y) || !clear(w.x, w.y, next.x, next.y))) {
            // 寄った先が壁・家具なら、寄るのをやめて まっすぐ歩く
            w.dodge = undefined;
            continue;
          }
          w.x = next.x;
          w.y = next.y;
          continue;
        }
        w.x = w.tx;
        w.y = w.ty;
        if (w.mode === "walk") {
          w.walks--;
          w.mode = "idle";
          w.until = now + rnd(800, 2600);
          startGesture(id, w, now);
        } else {
          // 家具に着いた: その家具のくつろぎ方で休む
          const pose = w.spot ? poseAt(w.spot) : null;
          if (pose) Object.assign(w, { x: pose.x, y: pose.y, z: pose.z, face: pose.face, sleep: pose.sleep });
          w.mode = "rest";
          w.until = now + rnd(9000, 16000);
        }
      }
    };
    const posOf = (id: string): { x: number; y: number; z: number } => {
      const w = walkers.get(id);
      const it = items.get(id);
      const pl = placedRef.current.get(id);
      if (pl) return { x: pl.x, y: pl.y, z: it?.z ?? 0 };
      if (w) return { x: w.x, y: w.y, z: w.z };
      if (it?.with && it.with.id !== id && items.has(it.with.id)) {
        // ついて回る物: 相手の足元から、画面で見て手前・右へ
        const b = posOf(it.with.id);
        const a = (dirRef.current * Math.PI * 2) / STACK_STYLE.dirs,
          s = Math.sin(a),
          c = Math.cos(a);
        const f = it.with.front,
          r = it.with.side ?? 0;
        return { x: b.x + f * s + r * c, y: b.y + f * c - r * s, z: b.z + (it.z ?? 0) };
      }
      return { x: it?.x ?? 0, y: it?.y ?? 0, z: it?.z ?? 0 };
    };

    // ---- 拡大率 ----
    const targetScale = () => {
      const r = box.getBoundingClientRect();
      // 実際の画素比で刻む（Android の 2.625 倍なども、1 ドットが画面の画素の整数個になる）
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      let base: number;
      if (L.room) {
        // この向きで部屋（床と壁）がちょうど入る拡大率
        const a = (dirRef.current * Math.PI * 2) / STACK_STYLE.dirs;
        const pw = Math.abs(L.room.w * Math.cos(a)) + Math.abs(L.room.d * Math.sin(a)) + 8;
        const ph = (Math.abs(L.room.w * Math.sin(a)) + Math.abs(L.room.d * Math.cos(a))) * pitch + L.room.h + 8;
        base = Math.min(r.width / pw, (r.height * 0.94) / ph);
      } else base = r.width / (L.fitWidth ?? 84);
      // 画面の実際の画素で刻む（Retina なら 2.33 倍なども使え、ドットはそろったまま）
      base = Math.max(L.minScale ?? 3, Math.min(6, Math.floor(base * dpr) / dpr));
      return Math.min(10, base + zoomRef.current);
    };
    const applyScale = (s: number) => {
      const r = box.getBoundingClientRect();
      px = s;
      cw = Math.ceil(r.width / px);
      ch = Math.ceil(r.height / px);
      if (cv.width !== cw) cv.width = cw;
      if (cv.height !== ch) cv.height = ch;
      cv.style.width = `${cw * px}px`;
      cv.style.height = `${ch * px}px`;
    };
    const fit = (animate = false) => {
      const r = box.getBoundingClientRect();
      pitch = L.portraitPitch && r.height > r.width ? L.portraitPitch : L.pitch;
      const to = targetScale();
      if (animate && !still && to !== px) anim = { from: px, to, t0: performance.now() };
      else {
        anim = null;
        applyScale(to);
      }
    };

    // カメラが追う物（layout.follow）があれば、最初からその物の所に置く（回し直し・描き直しで振れない）
    // 追う強さ（layout.followK）が 1 より小さいと、島のまん中と追う物の間を見る（島の全体が画面に残る）
    const followAt = () => {
      if (!L.follow || !items.has(L.follow)) return null;
      const p = posOf(L.follow),
        k = L.followK ?? 1;
      return { x: p.x * k, y: p.y * k };
    };
    syncWalkers();
    const camLive = { ...(followAt() ?? camRef.current) };
    // ---- 出入りの動き（寄る・引く＋丸い暗転） ----
    let fly: Fly | null = null;
    let covered = false; // "in" が終わった（暗いまま次の画面を待つ）
    const startFly = (to: ScenePoint, mode: Fly["mode"]) =>
      new Promise<void>((resolve) => {
        fly?.resolve();
        anim = null;
        flyingRef.current = true;
        if (mode === "in") setFlying(true);
        fly = {
          mode,
          to,
          from: mode === "in" ? { x: camLive.x, y: camLive.y } : (followAt() ?? { x: 0, y: 0 }),
          t0: performance.now(),
          ms: still ? 0 : mode === "in" ? FLY.in : FLY.out,
          base: targetScale(),
          resolve,
        };
        if (still) redraw();
      });
    const draw = (now: number) => {
      L = layoutRef.current;
      items = byId();
      syncWalkers();
      const t = (now - t0) / 1000,
        dir = dirRef.current;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (anim) {
        const k = Math.min(1, (now - anim.t0) / SCALE_ANIM),
          e = 1 - (1 - k) ** 3;
        applyScale(anim.from + (anim.to - anim.from) * e);
        if (k >= 1) {
          applyScale(anim.to);
          anim = null;
        }
      }
      if (!still) stepWalkers(now, dt);
      if (!still && gimmickRef.current) {
        // 家具で休んでいる子（家具の id ごと）を渡す。ギミックが向き・高さ・目・休む長さを書き換える
        const resting = new Map<string, [string, GimmickActor][]>();
        for (const [id, w] of walkers) if (w.mode === "rest" && w.spot) resting.set(w.spot, [...(resting.get(w.spot) ?? []), [id, w]]);
        gimmickRef.current.tick({ now, dir, dirs: STACK_STYLE.dirs, resting, smile: (id) => smileUntil.set(id, now + 1200) });
      }
      // 出入りの動き: a = どれだけ狙った点に寄っているか（0〜1）、open = 丸い窓の開き（1 = 暗転なし）
      let centerY = L.centerY,
        camZ = 0,
        open = covered ? 0 : 1,
        irisAt: ScenePoint | null = null;
      if (fly) {
        irisAt = fly.to;
        const k = fly.ms ? Math.min(1, (now - fly.t0) / fly.ms) : 1;
        const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
        const a = fly.mode === "in" ? e : 1 - e;
        anim = null;
        applyScale(fly.base * (1 + (FLY.zoom - 1) * a));
        camLive.x = fly.from.x + (fly.to.x - fly.from.x) * a;
        camLive.y = fly.from.y + (fly.to.y - fly.from.y) * a;
        const baseZ = L.follow ? L.groundZ : 0;
        camZ = baseZ + (fly.to.z - baseZ) * a;
        centerY = L.centerY + (FLY.centerY - L.centerY) * a;
        const w = fly.mode === "in" ? 1 - Math.max(0, (k - 0.3) / 0.7) : Math.min(1, k / 0.7);
        open = w * w * (3 - 2 * w);
        if (k >= 1) {
          const done = fly;
          fly = null;
          if (done.mode === "in") covered = true;
          else {
            covered = false;
            applyScale(targetScale());
            flyingRef.current = false;
            setFlying(false);
          }
          done.resolve();
        }
      } else {
        // カメラ: 寄っているときは見ている床の点、引いているときは部屋の真ん中（追う物があればその物）。少しずつ寄せる
        const goal = zoomRef.current && !L.followZoom ? camRef.current : (followAt() ?? { x: 0, y: 0 });
        const ease = still ? 1 : Math.min(1, dt * 6);
        camLive.x += (goal.x - camLive.x) * ease;
        camLive.y += (goal.y - camLive.y) * ease;
      }
      // 追う物があるときは、地面の上の面の高さを見る（高い地面の島でも、まん中がずれない）
      if (L.follow && !fly) camZ = L.groundZ;
      const cp = project({ x: camLive.x, y: camLive.y, z: camZ }, dir, { pitch });
      ox = Math.round(cw / 2 - cp.x);
      oy = Math.round(ch * centerY - cp.y);
      ctx.clearRect(0, 0, cw, ch);
      const gf = renderStack(scene.ground, { dir, pitch, line });
      ctx.drawImage(imageOf(gf), Math.round(ox - gf.pivotX), Math.round(oy - gf.pivotY));
      // 足あと（地面の上。物より先に描くので、木や建物の陰では隠れる）
      const tr = L.trail && walkers.get(L.trail.id)?.trail;
      if (tr?.length) {
        ctx.fillStyle = L.trail!.color;
        for (const q of tr) {
          const p = project({ x: q.x, y: q.y, z: L.groundZ }, dir, { pitch });
          ctx.fillRect(Math.round(ox + p.x), Math.round(oy + p.y), 2, 1);
        }
      }
      placed = [];

      const drawOne = (it: StageItem, push: boolean) => {
        const l = scene.items.get(it.id);
        if (!l || it.hidden) return;
        const pos = posOf(it.id);
        const w = walkers.get(it.id);
        const pl = placedRef.current.get(it.id);
        let st = fitted(l.stack, it.maxH);
        if (st && !still) st = gimmickRef.current?.skin(it.id, st, now) ?? st;
        let d = it.faceCamera ? 0 : dir + (w ? w.face : (pl?.face ?? it.face ?? 0));
        let z = L.groundZ + pos.z + (pl?.lift ?? 0);
        if (l.model) {
          const smiling = !still && (smileUntil.get(it.id) ?? 0) > now;
          const held = !!w && w.holdUntil > now;
          // ぶつかってよろける姿・仕草の姿（向き・伸び縮み・跳ね・顔）。まばたきは子ごとにずらす
          const bp = w?.bump && !still && !smiling && !held ? bumpPose(now - w.bump.t0, w.bump.side, w.bump.look) : null;
          const g = !bp && w?.gesture && !still && !smiling && !held ? gesturePose(w.gesture.id, now - w.gesture.t0) : null;
          const pose = bp ?? g;
          const expr: Expr = still ? "n" : smiling ? "s" : pose ? pose.expr : w?.sleep ? "b" : blinkAt(t, seedOf(it.id)) ? "b" : "n";
          const moving =
            !still &&
            !pose &&
            !smiling &&
            !held &&
            (w ? w.mode === "walk" || w.mode === "go" || w.mode === "route" : !!(pl?.stepping ?? it.stepping));
          st = modelStack(l.model, (moving ? Math.floor(t / 0.13) % 4 : -1) as Step, expr, pals.get(it.id), pose?.sq ?? 1);
          // 笑うとき・止められているときは、こちらを向く。よろけるときは相手のほう、仕草は こっちを 0 とした向き
          if (smiling || held) d = 0;
          else if (bp) d = bp.camera ? 0 : dir + w!.bump!.face + bp.wobble;
          else if (g && g.turn !== null) d = g.turn;
          else if (it.look && !w && !still) d += LOOK[Math.floor(t / 1.4) % LOOK.length];
          if (smiling) z += Math.abs(Math.sin((((smileUntil.get(it.id) ?? 0) - now) / 1200) * Math.PI * 2)) * 6;
          if (pose) z += pose.up;
        }
        if (!st) return;
        const f = renderStack(st, { dir: turnDir(d, 0), pitch, line: it.line === false ? null : line });
        const p = project({ x: pos.x, y: pos.y, z }, dir, { pitch });
        const x0 = Math.round(ox + p.x - f.pivotX),
          y0 = Math.round(oy + p.y - f.pivotY);
        ctx.drawImage(imageOf(f), x0, y0);
        if (push) placed.push({ item: it.id, x0, y0, frame: f });
      };
      // 床に敷くもの → 奥の壁（手前に来た壁は描かない）と、その壁に付いた物 → 影 → ふつうの物とキャラを奥から
      const at = (it: StageItem) => ({ it, ...posOf(it.id) });
      for (const { it } of depthOrder(L.items.filter((i) => i.layer === "floor").map(at), dir, { pitch })) drawOne(it, true);
      const walls = L.items.filter((i) => i.layer === "wall" && project(i, dir, { pitch }).depth <= 0.5);
      for (const { it } of depthOrder(walls.map(at), dir, { pitch })) {
        drawOne(it, false);
        for (const a of L.items.filter((i) => i.attach === it.id)) drawOne(a, !!a.movable);
      }
      ctx.fillStyle = "rgba(18,35,95,.18)";
      for (const it of L.items) {
        if (!it.shadow || it.hidden) continue;
        const pos = posOf(it.id);
        if (pos.z > 2) continue; // 家具の上にいるときは床に影を落とさない
        const p = project({ x: pos.x, y: pos.y, z: L.groundZ }, dir, { pitch });
        for (let yy = -2; yy <= 2; yy++) {
          const sw = Math.round(it.shadow * Math.sqrt(1 - (yy / 2.6) ** 2));
          ctx.fillRect(Math.round(ox + p.x - sw), Math.round(oy + p.y + yy), 2 * sw + 1, 1);
        }
      }
      // 家具の上でくつろぐ子は、その家具より手前に描く（同じ奥行きなら後ろに並べる）
      // 載っている物（机の上のガジェット・そこで休む子）は、載せている物のすぐ後に描く
      const depthOf = (i: StageItem): number => {
        const w = walkers.get(i.id);
        const resting = w?.mode === "rest";
        const base = resting && w.spot ? items.get(w.spot) : undefined;
        const host = i.on ?? base?.on;
        const own = project(at(i), dir, { pitch }).depth + (resting ? 0.5 : 0);
        if (host && items.has(host)) return project(at(items.get(host)!), dir, { pitch }).depth + 0.01 + own * 1e-4 + (resting ? 1e-3 : 0);
        return own;
      };
      const rest = L.items
        .filter((i) => !i.layer && !i.attach)
        .map((i, k) => ({ it: i, k, d: depthOf(i) }))
        .sort((a, b) => a.d - b.d || a.k - b.k);
      for (const { it } of rest) drawOne(it, true);
      // キャラが手前の物に隠れたとき（どの向きでも居場所が分かるように）
      placed.forEach((pl, i) => {
        if (!items.get(pl.item)?.actor) return;
        const { mask, count } = hiddenMask(pl, placed.slice(i + 1));
        if (!count) return;
        if (L.occlusion !== "outline") return drawSilhouette(pl, mask);
        // リビング: 透かさない。体がほとんど見えないときだけ、ふちを線で見せる
        let body = 0,
          shown = 0;
        for (let k = 0; k < mask.length; k++)
          if (pl.frame.solid[k]) {
            body++;
            if (!mask[k]) shown++;
          }
        if (body && shown / body <= HIDDEN_VISIBLE_MAX) drawOutline(pl);
      });
      // 「ここ」の印: タップできる物の高さの 2/3 あたり（家なら屋根の上。てっぺんより上は名前の札にかかる）で、▼ が上下にはねる
      for (const it of L.items) {
        const st = it.hint && !it.hidden && dims(it.id);
        if (!st || open < 1) continue;
        const pos = posOf(it.id);
        const p = project({ x: pos.x, y: pos.y, z: L.groundZ + pos.z + Math.round(st.h * 0.6) }, dir, { pitch });
        const bob = still ? 0 : Math.round((Math.sin(t * 4.5) + 1) * 1.5);
        drawHint(Math.round(ox + p.x - 3), Math.round(oy + p.y - HINT.length - bob));
      }
      // 丸い暗転（ドットの円。狙った点を中心に閉じる・開く）
      if (open < 1) {
        const c = irisAt ? project(irisAt, dir, { pitch }) : { x: 0, y: 0 };
        const cx = ox + c.x,
          cy = oy + c.y;
        const R = Math.hypot(Math.max(cx, cw - cx), Math.max(cy, ch - cy)) * open;
        ctx.fillStyle = line;
        for (let y = 0; y < ch; y++) {
          const dy = y + 0.5 - cy,
            h = R * R - dy * dy;
          if (h <= 0) {
            ctx.fillRect(0, y, cw, 1);
            continue;
          }
          const dx = Math.sqrt(h),
            l = Math.round(cx - dx),
            r = Math.round(cx + dx);
          if (l > 0) ctx.fillRect(0, y, l, 1);
          if (r < cw) ctx.fillRect(r, y, cw - r, 1);
        }
      }
    };
    const hintFill = resolveColor("var(--lemon, #ffd84d)");
    const drawHint = (x: number, y: number) => {
      ctx.fillStyle = line;
      HINT.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) if (row[i] === "#") ctx.fillRect(x + i - 1, y + j - 1, 3, 3);
      });
      ctx.fillStyle = hintFill;
      HINT.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) if (row[i] === "#") ctx.fillRect(x + i, y + j, 1, 1);
      });
    };
    const ghost = document.createElement("canvas");
    const drawSilhouette = (pl: Placed<string>, mask: Uint8Array) => {
      const { frame: f, x0, y0 } = pl;
      ghost.width = f.w;
      ghost.height = f.h;
      const g = ghost.getContext("2d");
      if (!g) return;
      const img = g.createImageData(f.w, f.h);
      // 輪郭は濃く、中は薄く（形が読めて、手前の物の絵も透けて見える）
      for (let i = 0; i < mask.length; i++) if (mask[i]) img.data[i * 4 + 3] = f.solid[i] ? SILHOUETTE.fill : SILHOUETTE.edge;
      g.putImageData(img, 0, 0);
      g.globalCompositeOperation = "source-in";
      g.fillStyle = line;
      g.fillRect(0, 0, f.w, f.h);
      ctx.drawImage(ghost, x0, y0);
    };
    // ふちだけ（絵の線の輪 = 体のまわりの 1 ドット）を線の色で。濃い家具（濃い青など）の上では白で
    const drawOutline = (pl: Placed<string>) => {
      const { frame: f, x0, y0 } = pl;
      ghost.width = f.w;
      ghost.height = f.h;
      const g = ghost.getContext("2d");
      if (!g) return;
      const img = g.createImageData(f.w, f.h);
      const ring: number[] = [];
      for (let i = 0; i < f.solid.length; i++)
        if (!f.solid[i] && f.px[i] >>> 24) {
          img.data[i * 4 + 3] = SILHOUETTE.edge;
          ring.push(i);
        }
      // 線の下に今描いてある色（手前の家具）の明るさ
      const under: number[] = [];
      const bg = ctx.getImageData(x0, y0, f.w, f.h).data;
      for (const i of ring) if (bg[i * 4 + 3]) under.push(luminance(bg[i * 4], bg[i * 4 + 1], bg[i * 4 + 2]));
      g.putImageData(img, 0, 0);
      g.globalCompositeOperation = "source-in";
      g.fillStyle = outlineOver(under, line);
      g.fillRect(0, 0, f.w, f.h);
      ctx.drawImage(ghost, x0, y0);
    };
    const redraw = () => draw(performance.now());

    fit();
    syncWalkers();
    const ro = new ResizeObserver(() => {
      fit();
      redraw();
    });
    ro.observe(box);
    redrawRef.current = redraw;
    // 回したら、その向きでちょうど入る拡大率へなめらかに寄り引きする
    refitRef.current = () => {
      if (L.room) fit(true);
    };
    const actorAt = (x: number, y: number) =>
      hitTest(
        placed.filter((p) => items.get(p.item)?.actor),
        x / px,
        y / px,
      );
    const tapAt = (x: number, y: number) =>
      hitTest(
        placed.filter((p) => items.get(p.item)?.tap),
        x / px,
        y / px,
      );
    tapRef.current = (x, y) => {
      if (flyingRef.current) return;
      // キャラは陰に入っていても（シルエットの上でも）タップできる
      const hit = actorAt(x, y);
      if (hit && !still) smileUntil.set(hit, performance.now() + 1200);
      const r = cv.getBoundingClientRect();
      if (hit) cbRef.current.onActorTap?.(hit, dragToRef.current(r.left + x, r.top + y));
      else {
        const item = tapAt(x, y);
        if (item) cbRef.current.onItemTap?.(item);
        else if (cbRef.current.onGroundTap) cbRef.current.onGroundTap(dragToRef.current(r.left + x, r.top + y));
      }
      if (still) redraw();
    };
    hoverRef.current = (clientX, clientY) => {
      if (flyingRef.current) return false;
      const r = cv.getBoundingClientRect();
      return !!tapAt(clientX - r.left, clientY - r.top);
    };
    zoomByRef.current = (delta) => {
      const z = Math.max(0, Math.min(ZOOM_MAX, zoomRef.current + delta));
      if (z === zoomRef.current) return;
      if (z > 0 && zoomRef.current === 0) camRef.current = { x: camLive.x, y: camLive.y };
      zoomRef.current = z;
      setZoomed(z > 0);
      fit(true);
      if (still) redraw();
    };
    panByRef.current = (dx, dy) => {
      // 画面の動き（px）→ 床の上の動き。指と同じ向きに部屋が動く
      const a = unproject(-dx / px, -dy / px, dirRef.current, { pitch });
      const o = unproject(0, 0, dirRef.current, { pitch });
      const A = L.walk ?? { x0: -40, x1: 40, y0: -40, y1: 40 };
      camRef.current = {
        x: Math.max(A.x0 - 8, Math.min(A.x1 + 8, camRef.current.x + a.x - o.x)),
        y: Math.max(A.y0 - 8, Math.min(A.y1 + 8, camRef.current.y + a.y - o.y)),
      };
      camLive.x = camRef.current.x;
      camLive.y = camRef.current.y;
      if (still) redraw();
    };
    // 家具をつかむ: 指の下の動かせる物（キャラの上ならつかまない）
    grabRef.current = (clientX, clientY) => {
      const r = cv.getBoundingClientRect();
      const x = clientX - r.left,
        y = clientY - r.top;
      if (actorAt(x, y)) return null;
      return hitTest(
        placed.filter((p) => items.get(p.item)?.movable),
        x / px,
        y / px,
      );
    };
    // スマホ: 縦のスクロールはページに渡している（touch-action: pan-y）ので、家具の上から始まる指だけは
    // スクロールを止めて、引きずって動かせるようにする（pointer イベントではスクロールを止められない）
    const onTouchStart = (e: TouchEvent) => {
      if (!hasDrag || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (grabRef.current(t.clientX, t.clientY)) e.preventDefault();
    };
    cv.addEventListener("touchstart", onTouchStart, { passive: false });
    dragToRef.current = (clientX, clientY, z = 0) => {
      const r = cv.getBoundingClientRect();
      return unproject((clientX - r.left) / px - ox, (clientY - r.top) / px - oy, dirRef.current, { pitch, z: L.groundZ + z });
    };
    controlRef.current = {
        smile: (id) => {
          smileUntil.set(id, performance.now() + 1200);
          if (still) redraw();
        },
        hold: (id, ms) => {
          const w = walkers.get(id);
          if (w) w.holdUntil = performance.now() + ms;
        },
        dir: () => dirRef.current,
        progress: (id) => walkers.get(id)?.dist ?? null,
        fly: (to, mode) => startFly(to, mode),
        redraw: () => {
          if (still) redraw();
        },
        screenOf: (id) => {
          if (!items.has(id)) return null;
          const pos = posOf(id);
          const p = project({ x: pos.x, y: pos.y, z: L.groundZ + pos.z }, dirRef.current, { pitch });
          const pl = placed.find((q) => q.item === id);
          // 絵の高さは、足元から「色のある一番上の行」まで（絵の上の空きは数えない）
          let h = 16;
          if (pl) {
            const f = pl.frame;
            let top = 0;
            while (top < f.h - 1 && !f.px.subarray(top * f.w, (top + 1) * f.w).some((c) => c >>> 24)) top++;
            h = Math.max(4, oy + p.y - (pl.y0 + top));
          }
          return { x: (ox + p.x) * px, y: (oy + p.y) * px, h: h * px };
        },
      };
    // 別の画面から入ってきた: 狙った点に寄った所から引きながら明ける（最初の 1 回だけ）
    if (introRef.current) {
      void startFly(introRef.current, "out");
      introRef.current = undefined;
    }
    // 回して見える向きの絵を、手の空いた時に先に焼く（layout.prewarm）。初めての向きに回したとき、
    // 床・壁の絵をその場で焼くと古いスマホで 1〜2 コマ止まるため。絵は同じ物どうしで使い回すので、焼くのは種類の数だけ
    let warmStop = false;
    if (L.prewarm && !still) {
      const step = L.turnStep ?? 1;
      const jobs: (() => void)[] = [];
      const seenJob = new Set<string>();
      const add = (st: Stack | undefined, d: number, key: string, ln: string | null = line) => {
        if (!st || seenJob.has(key)) return;
        seenJob.add(key);
        jobs.push(() => void imageOf(renderStack(st, { dir: turnDir(d, 0), pitch, line: ln })));
      };
      for (let k = 1; k * step < STACK_STYLE.dirs; k++) {
        const view = turnDir(dirRef.current, k * step);
        add(scene.ground, view, `ground:${view}`);
        for (const it of L.items) {
          const st = dims(it.id);
          const d = it.faceCamera ? 0 : view + (it.face ?? 0);
          add(st, d, `${it.src}:${it.maxH ?? 0}:${turnDir(d, 0)}:${it.line === false}`, it.line === false ? null : line);
        }
      }
      type Idle = { timeRemaining: () => number };
      const ric: (cb: (d: Idle) => void) => void =
        typeof window.requestIdleCallback === "function"
          ? (cb) => window.requestIdleCallback(cb)
          : (cb) => requestAnimationFrame(() => cb({ timeRemaining: () => 4 })); // Safari（requestIdleCallback が無い）: 1 コマに少しずつ
      const work = (dl: Idle) => {
        if (warmStop) return;
        while (jobs.length && dl.timeRemaining() > 2) jobs.shift()!();
        if (jobs.length) ric(work);
      };
      ric(work);
    }
    let raf = 0;
    if (still) redraw();
    else {
      const tick = (now: number) => {
        draw(now);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    return () => {
      warmStop = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      redrawRef.current = () => {};
      refitRef.current = () => {};
      tapRef.current = () => {};
      zoomByRef.current = () => {};
      panByRef.current = () => {};
      grabRef.current = () => null;
      hoverRef.current = () => false;
      cv.removeEventListener("touchstart", onTouchStart);
      controlRef.current = null;
    };
  }, [scene, theme, hasDrag]);

  // 並べ方が変わったら（家具を動かした・増えた）、止めているときも描き直す
  useEffect(() => {
    redrawRef.current();
  }, [layout]);

  const turn = (delta: number) => {
    if (flyingRef.current) return;
    dirRef.current = turnDir(dirRef.current, delta * (layout.turnStep ?? 1));
    cbRef.current.onTurn?.(dirRef.current);
    refitRef.current();
    redrawRef.current();
  };
  const zoomBy = (delta: number) => {
    if (flyingRef.current) return;
    zoomByRef.current(delta);
  };
  const btn =
    "grid h-9 w-9 place-items-center rounded-[9px] border-[2.5px] border-line8 bg-win text-[15px] font-bold text-ink shadow-[0_3px_0_var(--line)] active:translate-y-[2px] active:shadow-[0_1px_0_var(--line)]";
  const endGrab = (e: React.PointerEvent) => {
    const id = grabbing.current;
    if (!id) return false;
    grabbing.current = null;
    cbRef.current.onDrag?.(dragAt(id, "end", e.clientX, e.clientY));
    return true;
  };

  return (
    <div
      ref={boxRef}
      className={`relative overflow-hidden ${className ?? ""}`}
      style={{
        background: layout.sky ?? "linear-gradient(color-mix(in srgb, var(--sky8) 28%, var(--surface)), var(--surface))",
      }}
    >
      <canvas
        ref={canvasRef}
        data-stage-scene
        className="absolute left-0 top-0 block"
        // 寄っているときは指で部屋を見回すので、ページのスクロールに渡さない
        style={{ imageRendering: "pixelated", touchAction: zoomed && !layout.followZoom ? "none" : "pan-y" }}
        onPointerDown={(e) => {
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
          dragged.current = false;
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
            grabbing.current = null;
            return;
          }
          // 動かせる家具の上から始まったら、引きずって動かす（出入りの動きの間は動かさない）
          const g = hasDrag && !flyingRef.current ? grabRef.current(e.clientX, e.clientY) : null;
          if (!g) return;
          grabbing.current = g;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // capture できなくても、キャンバスの上の動きで追える
          }
          cbRef.current.onDrag?.(dragAt(g, "start", e.clientX, e.clientY));
        }}
        onPointerMove={(e) => {
          const p = pointers.current.get(e.pointerId);
          // マウス: タップできる物（島の家）の上では指のカーソル
          if (!p && e.pointerType === "mouse") e.currentTarget.style.cursor = hoverRef.current(e.clientX, e.clientY) ? "pointer" : "";
          if (!p) return;
          const dx = e.clientX - p.x,
            dy = e.clientY - p.y;
          p.x = e.clientX;
          p.y = e.clientY;
          if (grabbing.current) {
            dragged.current = true;
            cbRef.current.onDrag?.(dragAt(grabbing.current, "move", e.clientX, e.clientY));
            return;
          }
          if (pointers.current.size === 2 && pinch.current) {
            const [a, b] = [...pointers.current.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (dist > pinch.current.dist * 1.25) {
              zoomByRef.current(1);
              pinch.current.dist = dist;
            } else if (dist < pinch.current.dist * 0.8) {
              zoomByRef.current(-1);
              pinch.current.dist = dist;
            }
            dragged.current = true;
            return;
          }
          if (zoomed && !layout.followZoom && pointers.current.size === 1) {
            if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 6) dragged.current = true;
            if (dragged.current) panByRef.current(dx, dy);
          }
        }}
        onPointerUp={(e) => {
          const p = pointers.current.get(e.pointerId);
          pointers.current.delete(e.pointerId);
          if (pointers.current.size < 2) pinch.current = null;
          if (endGrab(e)) return;
          if (!p || dragged.current) return;
          if (Math.abs(e.clientX - p.x0) > 30) {
            turn(e.clientX > p.x0 ? -1 : 1);
            return;
          }
          const r = e.currentTarget.getBoundingClientRect();
          tapRef.current(e.clientX - r.left, e.clientY - r.top);
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
          endGrab(e);
        }}
      />
      {/* 別の画面から入ってくるとき、絵が読めるまでは暗いまま（そのあと丸く明ける） */}
      {flying && !scene && <div className="absolute inset-0" style={{ background: "var(--line)" }} />}
      <div className={`transition-opacity duration-200 ${flying ? "pointer-events-none opacity-0" : ""}`}>{children}</div>
      <div
        className={`absolute right-2.5 top-2.5 z-[2] flex gap-1.5 transition-opacity duration-200 ${flying ? "pointer-events-none opacity-0" : ""}`}
      >
        {layout.zoomable && (
          <>
            <button type="button" aria-label="引く" onClick={() => zoomBy(-1)} className={btn}>
              −
            </button>
            <button type="button" aria-label="寄る" onClick={() => zoomBy(1)} className={btn}>
              ＋
            </button>
          </>
        )}
        {[
          [-1, "◀", "左に回す"],
          [1, "▶", "右に回す"],
        ].map(([d, mark, label]) => (
          <button key={label} type="button" aria-label={String(label)} onClick={() => turn(Number(d))} className={btn}>
            {mark}
          </button>
        ))}
      </div>
    </div>
  );
}
