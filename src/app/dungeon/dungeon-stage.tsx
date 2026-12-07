"use client";

// ダンジョンの舞台（見下ろし 3D）。迷路はサーバーが渡す DiveView.map をそのまま描く（並べ方は src/lib/dungeon/map3d.ts）。
// 方針: docs/design/dungeon-3d-plan.md。一人称（first-person-view.tsx）は ?fp でしばらく残す。
//
// - 歩く: 床・宝箱・影をタップ → 見たことのある通路を通ってそこまで（出来事のマスは通り抜けない）。十字ボタン・矢印キーで 1 マス。
//   壁・見えていない所を押したら、となりの見えた通路まで（map3d.ts の tapGoal）。行き先のマスに印。
//   道は CHUNK マスずつサーバーへ送り（walk の send）、返事を待たずにそのマスへ歩き出す。サーバーが止めた所（出来事・罠）で止まり、
//   こちらが先に歩きすぎていたらそこまで戻す。歩いている途中のタップは、送った所から先の道を差し替える（主役を押したら止まる）。
// - 歩く間は React を通さない（StageControl.place で毎コマ主役を動かす）。並べ方を作り直すのはマスに着いたときだけ。
// - 回す: ◀ ▶・横スワイプで 90° ずつ。十字ボタンは画面の上下左右のまま（回した向きで迷路の向きを読み替える）。
// - 戦闘: 出会ったマスの上で、画面の左に主役・右に敵が向かい合い、そこへ寄る。
// - 階が変わったら、舞台を作り直して丸く明ける（StageScene の intro）。降りるときは階段へ寄りながら暗転（fly "in"）。
// - 演出: 敵は踏んだ所に影のまま一瞬出てから正体に変わる。宝箱は主役の横に出て、ガタついてから開く（光・中身・レア度は
//   chest-reveal を箱の上に重ねる）。罠を踏むと跳ねる（jump）。動きを減らす設定なら跳ねる・ガタつくは出さない。

import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import type { BattleLog } from "@/lib/dungeon/battle";
import { useTimeout } from "@/lib/hooks/use-timeout";
import { ChestReveal } from "./chest-reveal";
import { StageScene, type StageControl } from "@/components/stage-scene";
import { AVATAR_VOX_PALETTE } from "@/components/pixel-avatar-data";
import { DIRS, cellKey, isOpen, visibleFrom, type Facing } from "@/lib/dungeon/map";
import {
  CELL,
  FLOOR_H,
  battleSpots,
  cellToScene,
  dungeonLayout,
  faceOfFacing,
  facingToScreen,
  genDungeonVox,
  pathDirs,
  routeTo,
  sceneToCell,
  screenToFacing,
  tapGoal,
  themeOf,
} from "@/lib/dungeon/map3d";
import { enemyVoxSrc } from "@/lib/stack/assets";
import { faceOf } from "@/lib/stack";
import { STACK_STYLE } from "@/lib/stack/style";
import type { DiveView } from "./session-actions";

/** 1 マス歩く時間（ms）。今の「すすむ」長押しの間隔（240ms）と同じくらい */
const STEP_MS = 230;
/** 戦闘で寄る段（StageScene の寄る段） */
const BATTLE_ZOOM = 2;
/** 敵が影のままでいる時間（ms）。この間に敵の絵を読む */
const VEIL_MS = 520;

/** 場面の点から、画面の奥へ 0.7 マスずらした点（カメラの向き dir で決まる） */
const lookAbove = (p: { x: number; y: number }, dir: number) => {
  const a = (dir * Math.PI * 2) / STACK_STYLE.dirs;
  return { x: p.x - Math.sin(a) * CELL * 0.7, y: p.y - Math.cos(a) * CELL * 0.7 };
};

const reducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

type Cell = [number, number];
type ViewMap = NonNullable<DiveView["map"]>;
/** 道の一部をサーバーへ送る。歩かせたマスの列と、そこで止まったか（出来事・階段）。失敗は null */
export type WalkSend = (dirs: Facing[]) => Promise<{ walked: Cell[]; stop: boolean } | null>;

/**
 * 1 回に送るマス数。少ないほど歩いている途中のタップがすぐ効く（そのぶん往復が増える）。
 * 次は「送ったマスを歩き終えるまでの残り時間 ≦ 1 往復の時間」になったら送る（先に送りすぎると、止めても数マス歩いてしまう）
 */
const CHUNK = 2;
/** 1 往復の時間の見込み（ms）。最初はこの値で、歩くたびに測って直す */
const RTT_GUESS = 300;
const same = (a: Cell | undefined, b: Cell | undefined) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

export type DungeonStageHandle = {
  /** 画面の上・右・下・左へ 1 マス（十字ボタン）。long = 長押し（突き当たりか分かれ道まで） */
  step: (screen: 0 | 1 | 2 | 3, long?: boolean) => void;
  /**
   * 道に沿って歩く。道は CHUNK マスずつ send でサーバーへ送り、返事を待たずに歩き出す。
   * send は歩かせたマスの列と「止まった（出来事・階段）」を返す（失敗は null）。歩き終えたら resolve
   */
  walk: (path: Cell[], send: WalkSend, opts?: { mark?: boolean }) => Promise<void>;
  /** 主役の所へ寄りながら暗転する（階段を降りるとき） */
  leave: () => Promise<void>;
  /** 主役を笑わせて跳ねさせる */
  smile: () => void;
  /** 舞台を小さく揺らす（主役がダメージを受けた。動きを減らす設定なら揺らさない） */
  shake: () => void;
  /** 主役が跳ねる（罠を踏んだ） */
  jump: () => void;
};

export function DungeonStage(props: {
  map: ViewMap;
  /** 階が変わったら舞台を作り直す（丸く明ける） */
  floorKey: string;
  /** 潜行の何階目か（1 始まり）。床と壁の色を替える */
  floor: number;
  avatarSprite: string;
  foe: { sprite: string; boss?: boolean } | null;
  /** 開けている宝箱（主役の横に箱を出し、開封演出を上に重ねる） */
  chest?: NonNullable<BattleLog["chest"]>;
  /** 歩いてよいか（探索中で、文字送り・通信の最中でない） */
  canMove: boolean;
  /**
   * 歩けないときに押された（結果を読んでいる間など）。true を返したら、歩けるようになったところで
   * その押した所へ歩く（結果を閉じてすぐ歩き出す。押したのが空振りにならない）
   */
  onResume?: () => boolean;
  /** 歩く道が決まった（サーバーへ送る）。道は今いるマスを含まない。tap = 舞台を押して決めた（行き先に印を出す） */
  onWalk: (path: Cell[], tap: boolean) => void;
  /** 壁にぶつかった */
  onBump?: () => void;
  className?: string;
  children?: ReactNode;
  ref?: Ref<DungeonStageHandle>;
}) {
  const { map, foe, floorKey, floor, avatarSprite, chest, canMove, onResume, onWalk, onBump, className, children, ref } = props;
  const stage = useRef<StageControl>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // サーバーの状態が変わったら（歩き終えて取り込んだ・階が変わった）、表示の位置をそこに合わせる
  const [synced, setSynced] = useState(map);
  const [at, setAt] = useState<Cell>([map.x, map.y]);
  const [face, setFace] = useState(() => faceOfFacing(map.facing));
  // 歩いている間に見えたマス（サーバーの seen に足す。取り込んだら捨てる）
  const [extra, setExtra] = useState<string[]>([]);
  const [mark, setMark] = useState<Cell | undefined>();
  const [dir, setDir] = useState(0);
  if (synced !== map) {
    setSynced(map);
    setAt([map.x, map.y]);
    setFace(faceOfFacing(map.facing));
    setExtra([]);
  }
  // 敵が出たら、しばらく影のまま（正体に変わる一瞬）。途中から開いたとき（戦闘中に読み込んだ）は影にしない
  const foeKey = foe?.sprite ?? null;
  const [prevFoe, setPrevFoe] = useState(foeKey);
  const [veiled, setVeiled] = useState(false);
  if (prevFoe !== foeKey) {
    setPrevFoe(foeKey);
    setVeiled(!!foeKey && !prevFoe);
  }
  const seen = useMemo(() => new Set([...map.seen, ...extra]), [map.seen, extra]);
  const heroSrc = `/stack/avatar/${avatarSprite}.vox`;
  const n = map.n;

  const chestOpen = chest ? chest.stage === "open" : null;
  const layout = useMemo(() => {
    // 戦闘・宝箱は、主役を画面の左に、相手（敵・箱）を右に並べて寄る
    const spots = foe || chestOpen !== null ? battleSpots(n, at, dir) : null;
    const here = cellToScene(n, at[0], at[1]);
    return {
      ...dungeonLayout({
        map,
        seen,
        hero: spots
          ? { ...spots.hero, src: heroSrc, palette: AVATAR_VOX_PALETTE }
          : { ...here, face, src: heroSrc, palette: AVATAR_VOX_PALETTE },
        foe:
          foe && spots
            ? { src: enemyVoxSrc(foe.sprite), ...spots.foe, veil: veiled ? (foe.boss ? 1 : 0) : undefined }
            : undefined,
        chest: chestOpen !== null && spots ? { ...spots.foe, open: chestOpen } : undefined,
        // 宝箱は中身が箱の上へ飛び出すので、見る点を画面の奥へずらして箱を下げる（スマホで右上のボタンに重ならない）
        focus: spots && chestOpen !== null ? lookAbove(spots.center, dir) : spots?.center,
        mark,
        dir,
        hideAt: chestOpen !== null ? at : undefined,
        theme: themeOf(floor),
      }),
      startDir: dir,
    };
  }, [map, seen, at, face, foe, veiled, chestOpen, mark, dir, heroSrc, n, floor]);
  const layoutRef = useRef(layout);
  useEffect(() => {
    layoutRef.current = layout;
  });

  // 出来事のマス（タップで歩く道はここを通り抜けない）
  const stopAt = useMemo(
    () => new Set(map.objects.filter((o) => o.kind !== "OPENED").map((o) => cellKey(o.x, o.y))),
    [map.objects],
  );

  // ---- 歩く（React を通さず、毎コマ主役を動かす） ----
  type Walk = {
    /** 歩く道（歩き出す前のマスは含まない）。途中のタップで、送っていない所から先が差し替わる */
    path: Cell[];
    /** 次に向かうマスの番号 */
    i: number;
    /** 歩き出す前に立っていたマス */
    start: Cell;
    from: Cell;
    face: number;
    t0: number;
    /** サーバーが歩かせたマス数 */
    sent: number;
    /** 送って返事を待っているマス数（ここまでは先に歩き出す） */
    flying: number;
    /** もう送らない（道の終わり・出来事・失敗）。sent まで歩いたら終わり */
    done: boolean;
    resolve: () => void;
    /** 次を送ってよくなったら呼ぶ（tick が毎コマ見る） */
    wake?: () => void;
    raf: number;
  };
  const walkRef = useRef<Walk | null>(null);
  const rttRef = useRef(RTT_GUESS);
  const atRef = useRef(at);
  useEffect(() => {
    atRef.current = at;
  });
  useEffect(() => () => cancelAnimationFrame(walkRef.current?.raf ?? 0), []);
  // 歩いていないときは、並べ方の位置に戻す（戦闘の立ち位置など）。並べ方が新しい位置になってから外すので、ずれて見えない
  useEffect(() => {
    if (!walkRef.current) stage.current?.place("hero", null);
  }, [layout]);

  const finish = (w: Walk) => {
    cancelAnimationFrame(w.raf);
    walkRef.current = null;
    setMark(undefined);
    w.resolve();
  };
  const arrive = (c: Cell, f: number) => {
    setAt(c);
    setFace(f);
    setExtra((e) => [...e, ...visibleFrom(map, c[0], c[1])]);
  };
  const tick = (now: number) => {
    const w = walkRef.current;
    if (!w) return;
    if (w.done && w.i >= w.sent) {
      // サーバーが歩かせた所まで来た。先に歩きすぎていたら（罠・失敗）そこへ戻す
      const back = w.sent ? w.path[w.sent - 1] : w.start;
      if (!same(back, w.from)) setAt(back);
      stage.current?.place("hero", { ...cellToScene(n, back[0], back[1]), face: w.face, stepping: false });
      finish(w);
      return;
    }
    if (w.i >= w.sent + w.flying) {
      // 送った所まで歩いた。返事（か次に送る分）を立って待つ
      stage.current?.place("hero", { ...cellToScene(n, w.from[0], w.from[1]), face: w.face, stepping: false });
      w.t0 = now;
      w.wake?.();
      w.raf = requestAnimationFrame(tick);
      return;
    }
    const to = w.path[w.i];
    const a = cellToScene(n, w.from[0], w.from[1]),
      b = cellToScene(n, to[0], to[1]);
    const f = faceOf(b.x - a.x, b.y - a.y);
    const k = Math.min(1, (now - w.t0) / STEP_MS);
    stage.current?.place("hero", { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, face: f, stepping: true });
    if (k >= 1) {
      arrive(to, f);
      w.face = f;
      w.from = to;
      w.i++;
      w.t0 = now;
    }
    // 送ったマスを歩き終えるまでの残りが 1 往復ぶんを切ったら、次を送る
    const left = (w.sent - w.i - 1) * STEP_MS + Math.max(0, STEP_MS - (now - w.t0));
    if (w.wake && left <= rttRef.current + 60) w.wake();
    w.raf = requestAnimationFrame(tick);
  };
  /** 道を CHUNK マスずつ送る（1 本ずつ。同時には送らない）。2 本目からは tick が「そろそろ」と起こすまで待つ */
  const drive = async (w: Walk, send: WalkSend) => {
    while (walkRef.current === w && !w.done) {
      if (w.sent > 0) {
        await new Promise<void>((r) => (w.wake = r));
        w.wake = undefined;
      }
      if (w.sent >= w.path.length) {
        // 道を全部送った。着くまでは途中のタップで道が延びることがある
        if (w.i >= w.sent) w.done = true;
        continue;
      }
      const chunk = w.path.slice(w.sent, w.sent + CHUNK);
      w.flying = chunk.length;
      const t = performance.now();
      const r = await send(pathDirs(w.sent ? w.path[w.sent - 1] : w.start, chunk));
      rttRef.current = rttRef.current * 0.6 + (performance.now() - t) * 0.4;
      w.flying = 0;
      let ok = 0;
      while (r && ok < chunk.length && same(r.walked[ok], chunk[ok])) ok++;
      w.sent += ok;
      if (!r || r.stop || ok < chunk.length) w.done = true;
    }
  };
  const startWalk = (path: Cell[], send: WalkSend, opts?: { mark?: boolean }) =>
    new Promise<void>((resolve) => {
      if (walkRef.current) finish(walkRef.current);
      if (!path.length) return resolve();
      const here = atRef.current;
      const mark = !!opts?.mark || path.length > 1;
      const w: Walk = { path, i: 0, start: here, from: here, face, t0: performance.now(), sent: 0, flying: 0, done: false, resolve, raf: 0 };
      walkRef.current = w;
      if (mark) setMark(path[path.length - 1]);
      w.raf = requestAnimationFrame(tick);
      void drive(w, send);
    });
  /** 歩いている途中のタップ: 送った所から先を target への道に差し替える。"stop"（主役・主役のいるマス）なら、送った所で止まる */
  const reroute = (w: Walk, target: Cell | "stop") => {
    if (w.done) return;
    const keep = w.sent + w.flying;
    const kept = w.path.slice(0, keep);
    const end = keep ? w.path[keep - 1] : w.start;
    const tail = target === "stop" || same(target, atRef.current) ? [] : routeTo(map, end, target, seen, stopAt);
    if (!tail) return;
    w.path = [...kept, ...tail];
    setMark(w.path.at(-1));
  };

  // ---- 跳ねる・ガタつく（物を並べ方の位置から少し浮かせる。React を通さない） ----
  const fxRaf = useRef(new Map<string, number>());
  useEffect(() => {
    const m = fxRaf.current;
    return () => m.forEach((r) => cancelAnimationFrame(r));
  }, []);
  const stopFx = (id: string) => {
    cancelAnimationFrame(fxRaf.current.get(id) ?? 0);
    fxRaf.current.delete(id);
    stage.current?.place(id, null);
  };
  /** id の物を ms の間動かす。pose は経過 0〜1 → 浮かせる高さと横のずれ */
  const animate = (id: string, ms: number, pose: (k: number) => { lift: number; dx?: number }) => {
    cancelAnimationFrame(fxRaf.current.get(id) ?? 0);
    if (reducedMotion()) return;
    const t0 = performance.now();
    const f = (now: number) => {
      const it = layoutRef.current.items.find((i) => i.id === id);
      const k = (now - t0) / ms;
      if (!it || k >= 1 || (id === "hero" && walkRef.current)) {
        fxRaf.current.delete(id);
        if (id !== "hero" || !walkRef.current) stage.current?.place(id, null);
        return;
      }
      const p = pose(k);
      stage.current?.place(id, { x: it.x + (p.dx ?? 0), y: it.y, lift: p.lift });
      fxRaf.current.set(id, requestAnimationFrame(f));
    };
    fxRaf.current.set(id, requestAnimationFrame(f));
  };
  const hop = (id: string, height: number, ms: number) => animate(id, ms, (k) => ({ lift: Math.sin(Math.PI * k) * height }));

  // 影 → 正体: しばらくしたら影を消して敵を出し、ひと跳ねさせる
  const { schedule } = useTimeout();
  const unveil = useEffectEvent(() => {
    setVeiled(false);
    hop("foe", 7, 320);
  });
  useEffect(() => {
    if (!veiled) return;
    return schedule(() => unveil(), VEIL_MS);
  }, [veiled, schedule]);

  // 宝箱: 見つけたらガタつき、開いたら箱が弾んで主役が笑う
  const rattle = useEffectEvent(() =>
    animate("box0", 60_000, (k) => {
      const t = Math.floor((k * 60_000) / 90) % 4;
      return { lift: t === 1 ? 1 : 0, dx: [0, -1, 0, 1][t] };
    }),
  );
  const stopRattle = useEffectEvent(() => stopFx("box0"));
  const opened = useEffectEvent(() => {
    hop("box1", 3, 240);
    stage.current?.smile("hero");
  });
  useEffect(() => {
    if (chestOpen === false) {
      rattle();
      return () => stopRattle();
    }
    if (chestOpen) opened();
  }, [chestOpen]);

  // 開封演出（光・中身・レア度）を箱の上に重ねる。箱の画面の位置は寄る間も動くので、出ている間は毎コマ読む
  // 見つけた → 開いたの間も読み続ける（止めると暗幕が 1 コマ消えてちらつく）
  const [anchor, setAnchor] = useState<{ x: number; y: number; w: number } | null>(null);
  const boxId = useRef("box0");
  useEffect(() => {
    boxId.current = chestOpen ? "box1" : "box0";
  });
  const opening = chestOpen !== null;
  useEffect(() => {
    if (!opening) return;
    let raf = 0;
    const f = () => {
      const p = stage.current?.screenOf(boxId.current);
      if (p) {
        const w = Math.round(Math.min(120, Math.max(48, p.h * 1.6)));
        setAnchor((a) => (a && Math.abs(a.x - p.x) < 0.5 && Math.abs(a.y - p.y) < 0.5 && a.w === w ? a : { x: p.x, y: p.y, w }));
      }
      raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => {
      cancelAnimationFrame(raf);
      setAnchor(null);
    };
  }, [opening]);

  // ---- タップ・十字ボタン ----
  /** 押した所へ歩く。行き先が無い（壁・見えていない所の奥）ときは何もしない */
  // 結果を閉じている間に押された所（閉じ終えて歩けるようになったら歩く）
  const pending = useRef<{ go: Cell } | { screen: 0 | 1 | 2 | 3; long: boolean } | null>(null);
  const goTo = (target: Cell | null) => {
    if (!target) return;
    if (walkRef.current) return reroute(walkRef.current, target);
    if (!canMove) {
      if (onResume?.()) pending.current = { go: target };
      return;
    }
    const path = routeTo(map, atRef.current, target, seen, stopAt);
    if (path?.length) onWalk(path, true);
  };
  const step = (screen: 0 | 1 | 2 | 3, long = false) => {
    if (walkRef.current) return;
    if (!canMove) {
      if (onResume?.()) pending.current = { screen, long };
      return;
    }
    const f = screenToFacing(screen, stage.current?.dir() ?? dir);
    const [dx, dy] = DIRS[f];
    let [x, y] = atRef.current;
    if (!isOpen(map, x + dx, y + dy)) {
      setFace(faceOfFacing(f));
      onBump?.();
      return;
    }
    // 長押し: まっすぐ、突き当たり・分かれ道・出来事まで
    const path: Cell[] = [];
    do {
      x += dx;
      y += dy;
      path.push([x, y]);
      if (!long || stopAt.has(cellKey(x, y))) break;
      const side = DIRS.some(([sx, sy], i) => i !== f && (i + 2) % 4 !== f && isOpen(map, x + sx, y + sy));
      if (side) break;
    } while (isOpen(map, x + dx, y + dy) && path.length < 20);
    onWalk(path, false);
  };

  const runPending = useEffectEvent(() => {
    const p = pending.current;
    pending.current = null;
    if (!p) return;
    if ("go" in p) goTo(p.go);
    else step(p.screen, p.long);
  });
  useEffect(() => {
    if (canMove && pending.current) runPending();
  }, [canMove]);

  useImperativeHandle(ref, () => ({
    step,
    walk: startWalk,
    leave: async () => {
      const p = cellToScene(n, atRef.current[0], atRef.current[1]);
      await stage.current?.fly({ ...p, z: FLOOR_H }, "in");
    },
    smile: () => stage.current?.smile("hero"),
    jump: () => hop("hero", 10, 420),
    shake: () => {
      if (reducedMotion()) return;
      boxRef.current?.animate(
        [0, -4, 4, -3, 2, 0].map((x, i) => ({ transform: `translate(${x}px, ${i % 2 ? 1 : 0}px)` })),
        { duration: 320, easing: "linear" },
      );
    },
  }));

  // 戦闘・宝箱になったら、向かい合う所へ寄る。終わったら元の寄り方に戻す
  const battling = !!foe || chestOpen !== null;
  const zoomBefore = useRef<number | null>(null);
  useEffect(() => {
    const c = stage.current;
    if (!c) return;
    if (battling) {
      zoomBefore.current = c.zoom();
      c.zoom(Math.max(zoomBefore.current, BATTLE_ZOOM));
    } else if (zoomBefore.current !== null) {
      c.zoom(zoomBefore.current);
      zoomBefore.current = null;
    }
  }, [battling]);

  // 撮影・E2E が、マスの画面の位置と今の様子を読む（scripts/dungeon-3d-capture.ts・tests/）
  useEffect(() => {
    (window as unknown as { __dgn?: unknown }).__dgn = {
      at,
      seen: [...seen],
      cells: map.cells,
      objects: map.objects,
      walking: !!walkRef.current,
      jump: () => hop("hero", 10, 420),
      screenOf: (x: number, y: number) => stage.current?.screenOf(`f${cellKey(x, y)}`) ?? null,
    };
  });

  const here = cellToScene(n, at[0], at[1]);
  return (
    <div ref={boxRef} className={`relative ${className ?? ""}`}>
      <StageScene
        key={floorKey}
        ref={stage}
        layout={layout}
        gen={genDungeonVox}
        intro={{ ...here, z: FLOOR_H }}
        className="h-full w-full"
        onTurn={setDir}
        onGroundTap={(p) => goTo(tapGoal(map, seen, p))}
        onItemTap={(id) => {
          const it = layout.items.find((i) => i.id === id);
          if (it) goTo(sceneToCell(n, it.x, it.y));
        }}
        // 歩いている主役を押したら止まる（送った所まで歩いて止まる）。立っている主役は、頭が奥のマスにかかるので
        // 指の下の床へ歩く（自分のマスなら何もしない）
        onActorTap={(id, p) => {
          if (id !== "hero") return;
          if (walkRef.current) reroute(walkRef.current, "stop");
          else goTo(tapGoal(map, seen, p));
        }}
      >
        <Automap map={map} seen={seen} at={at} dir={dir} />
        {chest && anchor && <ChestReveal key={chest.stage} chest={chest} anchor={anchor} />}
        {children}
      </StageScene>
    </div>
  );
}

/** 小さなオートマップ（左上）。見たマスだけ。舞台と同じ向きに回す（上が画面の奥） */
function Automap(props: { map: ViewMap; seen: Set<string>; at: Cell; dir: number }) {
  const { map, seen, at } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const cs = 5;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const size = map.n * cs;
    ctx.clearRect(0, 0, size, size);
    const obj = new Map(map.objects.map((o) => [cellKey(o.x, o.y), o.kind]));
    for (let y = 0; y < map.n; y++)
      for (let x = 0; x < map.n; x++) {
        const k = cellKey(x, y);
        if (!seen.has(k)) continue;
        const o = obj.get(k);
        ctx.fillStyle = !isOpen(map, x, y)
          ? "#3a56a8"
          : o === "STAIRS"
            ? "#ffd84d"
            : o === "ENCOUNTER" || o === "BOSS"
              ? "#f24e9c"
              : o === "TREASURE"
                ? "#f2a54b"
                : "#cfe1ff";
        ctx.fillRect(x * cs, y * cs, cs, cs);
      }
    ctx.fillStyle = "#ff5bb0";
    ctx.fillRect(at[0] * cs, at[1] * cs, cs, cs);
    ctx.fillStyle = "#fff";
    ctx.fillRect(at[0] * cs + 2, at[1] * cs + 2, 1, 1);
  }, [map, seen, at]);
  // 舞台を回したぶんだけ、地図も回す（北が今の画面で出る向きへ。上 = 画面の奥）
  const rot = facingToScreen(0, props.dir) * 90;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute left-2 top-2 z-[2] rounded-[5px] border-2 border-[#8fc4f0]/50 bg-[#060a1c]/85 p-[3px]"
    >
      <canvas
        ref={ref}
        width={map.n * cs}
        height={map.n * cs}
        className="block h-[55px] w-[55px] transition-transform duration-200 sm:h-[66px] sm:w-[66px]"
        style={{ imageRendering: "pixelated", transform: `rotate(${rot}deg)` }}
      />
    </div>
  );
}
