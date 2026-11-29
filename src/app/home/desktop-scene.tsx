"use client";

// DESKTOP.sav — ガジェットで組む作業環境シーン（Issue #12 松）。
// ドラッグ（Pointer Eventsなのでマウス/タッチ共通）で自由配置、
// つかんだものは最前面へ。右下の収納BOXに落とすとしまえる。
// デスクはコレクションから決定的に進化（scene.ts の deskTier）。
// 3D の箱庭（回せる部屋）がふだんの見え方。左上の「2D で見る」で今までの平面にも切り替えられる（データは共通）。
// 3D の並べ方は src/lib/home/desk3d.ts、描画は StageScene（リビングと同じ部品）。

import { useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import type { Gadget, GadgetCategory } from "@/lib/dungeon/content";
import { DEKA_SIZE, gadgetSprite, RARITY_LABELS } from "@/lib/dungeon/content";
import {
  allowedZones,
  clampToZones,
  DESK_GEOM,
  gadgetWidth,
  PET_SIZE,
  ZONES,
  type DeskTier,
} from "@/lib/home/scene";
import { speciesById } from "@/lib/pets/species";
import { arrangeGadgets, moveGadget, stowGadget, petPet, feedPet } from "./actions";
import { CareMenu, type FoodStock } from "./care-menu";
import { PetSpeech } from "./pet-speech";
import { FoodServe } from "./food-serve";
import { TalkPanel } from "./talk-panel";
import { talkRemaining } from "./talk-actions";
import type { ServeMode } from "@/lib/pets/foods";
import { PetSprite } from "@/components/pets/pet-sprite";
import { StageScene, type StageControl, type StageDrag } from "@/components/stage-scene";
import { deskLayout, fromDeskRoom, visitorId } from "@/lib/home/desk3d";
import { foodSrc } from "@/lib/home/food3d";
import { ArrangeButtons, ViewToggle, useRoomView } from "./room-view";
import { autoDesk, type Pos } from "@/lib/home/autolayout";

const VIEW_KEY = "desk-view";

export type DeskGadget = Gadget & { x: number; y: number; z: number };
export type DeskVisitor = {
  id: string;
  speciesId: string;
  name: string;
  affection: number;
  pettedToday: boolean;
  feedsLeft: number; // きょう あと何回ごはんをあげられるか（1日3回まで）
  favoriteFound: boolean; // 好物を見つけた子か（おせわメニューの♥表示用）
};

const DESK_STYLES: Record<DeskTier["tier"], { plate: string; leg: string; extra?: string }> = {
  0: { plate: "#c9a06a", leg: "#a87f4f" },
  1: { plate: "#a87f4f", leg: "#7d5a33" },
  2: { plate: "#3d3d4f", leg: "#23232e" },
  3: { plate: "#23232e", leg: "#12121a", extra: "desk-rgb" },
};

export function DesktopScene(props: {
  gadgets: DeskGadget[];
  desk: DeskTier;
  wallpaperCss: string;
  floorCss: string;
  /** 3D の壁紙・床（scene.ts の WALLPAPERS / FLOORS の id） */
  wallpaperId: string;
  floorId: string;
  visitor: DeskVisitor | null;
  stocks: FoodStock[];
}) {
  const view = useRoomView(VIEW_KEY);
  const stageRef = useRef<StageControl>(null);
  // 3D: 来客の足元の画面の位置（ハートを出す所）
  const [mark3d, setMark3d] = useState<{ x: number; y: number; h: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState(props.gadgets);
  const [dragging, setDragging] = useState<string | null>(null);
  // サーバーアクション後の再レンダーで新しい配置を反映する（React公式の
  // "adjusting state when props change" パターン）。ドラッグ中は手元を優先。
  // refはrender中に読めない(react-hooks/refs)ため前回キーもstateで持つ
  const propsKey = JSON.stringify(props.gadgets);
  const [lastKey, setLastKey] = useState(propsKey);
  if (lastKey !== propsKey && !dragging) {
    setLastKey(propsKey);
    if (items !== props.gadgets) setItems(props.gadgets);
  }
  const [overBox, setOverBox] = useState(false);
  const [visitorHeart, setVisitorHeart] = useState(false);
  // おせわ（なでなで / ごはん）— リビングと同じ機構をデスクの来客にも
  const [menuOpen, setMenuOpen] = useState(false);
  const [bubble, setBubble] = useState<string | null>(null);
  // 会話パネル（AI）。デスクに遊びに来ている子ともリビングと同じように話せる
  const [chatOpen, setChatOpen] = useState(false);
  const [chatLeft, setChatLeft] = useState(0);
  const [stocks, setStocks] = useState(props.stocks);
  const [feedsLeft, setFeedsLeft] = useState(props.visitor?.feedsLeft ?? 0);
  const [affection, setAffection] = useState(props.visitor?.affection ?? 0);
  const [favoriteFound, setFavoriteFound] = useState(
    props.visitor?.favoriteFound ?? false
  );
  const [feeding, setFeeding] = useState<{
    foodId: string;
    mode: ServeMode;
    eaten: number;
  } | null>(null);
  const [, start] = useTransition();

  // ドラッグ中カテゴリの許可ゾーン（ガイド表示用）
  const dragCat: GadgetCategory | null =
    (dragging && items.find((g) => g.id === dragging)?.category) || null;

  function toPercent(e: React.PointerEvent): { x: number; y: number } {
    const r = sceneRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * 100,
      y: ((e.clientY - r.top) / r.height) * 100,
    };
  }

  function inStowBox(e: { clientX: number; clientY: number }): boolean {
    const b = boxRef.current?.getBoundingClientRect();
    return !!b && e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom;
  }

  function onDown(e: React.PointerEvent, id: string) {
    e.preventDefault();
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // 合成イベントや既に解放されたポインタでは capture できないことがある。
      // その場合も要素上の move/up で追従できるので無視してよい
    }
    setDragging(id);
    const maxZ = Math.max(0, ...items.map((g) => g.z));
    setItems((cur) => cur.map((g) => (g.id === id ? { ...g, z: maxZ + 1 } : g)));
  }

  function onMove(e: React.PointerEvent, id: string) {
    if (dragging !== id) return;
    const p = toPercent(e);
    setOverBox(inStowBox(e));
    setItems((cur) =>
      cur.map((g) =>
        g.id === id ? { ...g, ...clampToZones(g.category, p.x, p.y) } : g
      )
    );
  }

  function onUp(e: { clientX: number; clientY: number }, id: string) {
    if (dragging !== id) return;
    setDragging(null);
    setOverBox(false);
    if (inStowBox(e)) {
      setItems((cur) => cur.filter((g) => g.id !== id));
      start(async () => {
        try {
          await stowGadget(id);
        } catch {
          setItems(props.gadgets); // 失敗したらサーバー状態へ戻す
        }
      });
      return;
    }
    const item = items.find((g) => g.id === id);
    if (!item) return;
    start(async () => {
      try {
        await moveGadget(id, item.x, item.y);
      } catch {
        setItems(props.gadgets);
      }
    });
  }

  // おすすめ配置（🪄）: 押すたびに並べ替えて保存。押す前の並びを積んでおき、↶ で 1 つずつ戻す
  const [history, setHistory] = useState<Record<string, Pos>[]>([]);
  function applyLayout(pos: Record<string, Pos>) {
    const list = items.filter((g) => pos[g.id]).map((g) => ({ id: g.id, ...pos[g.id] }));
    if (!list.length) return;
    setItems((cur) => cur.map((g) => (pos[g.id] ? { ...g, ...pos[g.id] } : g)));
    start(async () => {
      try {
        await arrangeGadgets(list);
      } catch {
        setItems(props.gadgets);
      }
    });
  }
  function arrange() {
    const before = Object.fromEntries(items.map((g) => [g.id, { x: g.x, y: g.y }]));
    setHistory((h) => [...h.slice(-19), before]);
    applyLayout(autoDesk(items, props.desk.tier, Math.floor(Math.random() * 2 ** 31)));
  }
  function undo() {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    applyLayout(prev);
  }
  const arrangeButtons = items.length > 0 && <ArrangeButtons onArrange={arrange} onUndo={history.length ? undo : undefined} />;

  // 3D の箱庭でガジェットを引きずる（指の下の点 → % に戻して、2D と同じ保存の流れへ）
  function onStageDrag(d: StageDrag) {
    if (!d.id.startsWith("gad:")) return;
    const id = d.id.slice(4);
    if (d.phase === "start") {
      setDragging(id);
      return;
    }
    if (d.phase === "move") {
      setOverBox(inStowBox(d));
      setItems((cur) => cur.map((g) => (g.id === id ? { ...g, ...fromDeskRoom(g, d.at, props.desk.tier) } : g)));
      return;
    }
    onUp(d, id);
  }

  /** 3D: 来客を立ち止まらせ、足元の画面の位置を覚える（ハートを出す所） */
  function mark3dFor(holdMs: number) {
    if (!props.visitor) return;
    const ctl = stageRef.current;
    if (!ctl) return;
    ctl.hold(visitorId(props.visitor.id), holdMs);
    setMark3d(ctl.screenOf(visitorId(props.visitor.id)));
  }

  // なでなで。メニューを閉じて来客本体にハート＋にっこりを出す。
  // 何回でも撫でられる（また来客をタップすればメニューが開く）。
  function onPetVisitor() {
    if (!props.visitor) return;
    setMenuOpen(false);
    setVisitorHeart(true);
    stageRef.current?.smile(visitorId(props.visitor.id));
    mark3dFor(1600);
    setTimeout(() => setVisitorHeart(false), 1600);
    start(async () => {
      try {
        const r = await petPet(props.visitor!.id);
        setAffection(r.affection);
      } catch {
        // なでなで失敗で画面は壊さない
      }
    });
  }

  // 話しかける: 好物のヒントを吹き出しで（定型台詞・トークンゼロ）
  function onTalkVisitor() {
    if (!props.visitor) return;
    setMenuOpen(false);
    const hint = speciesById(props.visitor.speciesId)?.foodHint;
    if (!hint) return;
    mark3dFor(3600);
    setBubble(hint);
    setTimeout(() => setBubble(null), 3600);
  }

  // ごはん（Issue #23）。おでかけ中の子にもあげられるようにしておく
  // （ペットが1匹だけの日に「今日はごはんをあげられない」が起きないように）
  function onFeedVisitor(foodId: string) {
    if (!props.visitor) return;
    setMenuOpen(false);
    mark3dFor(4500);
    setFeeding({ foodId, mode: "dish", eaten: 0 });
    start(async () => {
      try {
        const r = await feedPet(props.visitor!.id, foodId);
        setFeedsLeft(r.feedsLeft);
        setAffection(r.affection);
        if (r.discovered) setFavoriteFound(true);
        setStocks((ss) =>
          ss.map((s) => (s.foodId === foodId ? { ...s, count: r.remaining } : s))
        );
        setFeeding({ foodId, mode: r.serveMode, eaten: 0 });
        // もぐもぐ（3口）→ リアクション
        [1, 2, 3].forEach((n) =>
          setTimeout(
            () => setFeeding((f) => (f ? { ...f, eaten: n / 3 } : f)),
            600 + 300 * n
          )
        );
        setTimeout(() => {
          setBubble(
            r.reaction === "favorite"
              ? "…！ だいすきなやつだ！！"
              : r.reaction === "semi"
                ? "かがやいてる…！ ごちそうだ！"
                : "もぐもぐ…。ごちそうさま！"
          );
          if (r.reaction !== "normal") setVisitorHeart(true);
        }, 1620);
        setTimeout(() => {
          setFeeding(null);
          setBubble(null);
          setVisitorHeart(false);
        }, 3300);
      } catch (e) {
        setFeeding(null);
        setBubble(e instanceof Error ? e.message : "あげられませんでした");
        setTimeout(() => setBubble(null), 3000);
      }
    });
  }

  // 3D の箱庭の並べ方（ガジェットを動かすたびに作り直すが、絵は読み直さない）
  const layout3d = useMemo(
    () =>
      deskLayout({
        tier: props.desk.tier,
        wallpaperId: props.wallpaperId,
        floorId: props.floorId,
        gadgets: items,
        visitor: props.visitor,
      }),
    [props.desk.tier, props.wallpaperId, props.floorId, items, props.visitor],
  );
  // もりつけたごはん（3D のお皿）: 来客の足元の手前に、画面の正面を向けて置く
  const stageLayout =
    feeding && props.visitor
      ? {
          ...layout3d,
          items: [
            ...layout3d.items,
            {
              id: "food",
              src: foodSrc(feeding.foodId, feeding.eaten, feeding.mode === "together"),
              x: 0,
              y: 0,
              with: { id: visitorId(props.visitor.id), front: feeding.mode === "together" ? 14 : 11, side: 2 },
              faceCamera: true,
            },
          ],
        }
      : layout3d;

  const sp = props.visitor ? speciesById(props.visitor.speciesId) : null;
  const deskStyle = DESK_STYLES[props.desk.tier];
  // 進化で天板が広がる（台形の前後の辺を同時に広げる）
  const deskGrow = { 0: -6, 1: -3, 2: 0, 3: 3 }[props.desk.tier];
  const topW = DESK_GEOM.topWidth + deskGrow;
  const botW = DESK_GEOM.bottomWidth + deskGrow;
  // 台形コンテナ（clip-pathの%はこのコンテナ基準）。通常の遠近法:
  // 手前の辺（コンテナ幅=botW）が広く、奥の辺は左右を絞って狭くする
  const boxLeft = DESK_GEOM.centerX - botW / 2;
  const inset = ((botW - topW) / 2 / botW) * 100; // 奥の辺の左右の絞り（コンテナ%）
  const trapezoid = `polygon(${inset}% 0%, ${100 - inset}% 0%, 100% 100%, 0% 100%)`;
  const frontLeft = boxLeft;
  // 見下ろしビューの前後関係: y（奥行き）が大きいほど手前に描く
  const depthZ = (y: number) => 10 + Math.round(y * 10);
  const depthScale = (y: number) => 0.88 + (y / 100) * 0.24;

  // でかいディスプレイ（size >= DEKA_SIZE）が飾ってあれば、来客はそのうえでくつろぐ
  // — 猫がテレビのうえに乗るあれ。いちばん幅の広い1台を選ぶ
  const perch = items
    .filter((g) => g.category === "dp" && (g.size ?? 1) >= DEKA_SIZE)
    .sort((a, b) => gadgetWidth(b) - gadgetWidth(a))[0];
  // モニタスプライトの上端のおおよその位置（横長モニタは縦横比≒0.35・シーンは16:9）。
  // 少しだけ重ねて「ちょこんと乗っている」足元にする
  const perchTop = perch ? perch.y - gadgetWidth(perch) * 0.33 + 3 : null;

  // 2D と 3D で共通のオーバーレイ（セリフ窓・おせわメニュー・会話・しまう BOX）
  const overlays = (
    <>
      {/* セリフ窓（シーン幅に収まる折り返し窓。頭上の吹き出しだと切れる） */}
      {bubble && props.visitor && (
        <PetSpeech name={props.visitor.name} text={bubble} top={view === "3d" ? 54 : 30} />
      )}


      {menuOpen && props.visitor && (
        <CareMenu
          petName={props.visitor.name}
          affection={affection}
          feedsLeft={feedsLeft}
          favoriteFoodId={
            favoriteFound
              ? (speciesById(props.visitor.speciesId)?.favoriteFoodId ?? null)
              : null
          }
          stocks={stocks}
          busy={feeding !== null}
          onPet={onPetVisitor}
          onTalk={onTalkVisitor}
          onChat={() => {
            setMenuOpen(false);
            start(async () => {
              try {
                setChatLeft(await talkRemaining());
              } catch {
                setChatLeft(0);
              }
              setChatOpen(true);
            });
          }}
          onFeed={onFeedVisitor}
          onClose={() => setMenuOpen(false)}
        />
      )}

      {chatOpen && props.visitor && (() => {
        const sp = speciesById(props.visitor.speciesId);
        if (!sp) return null;
        return (
          <TalkPanel
            petId={props.visitor.id}
            petName={props.visitor.name}
            speciesId={props.visitor.speciesId}
            spriteNormal={sp.sprites.normal}
            spriteHappy={sp.sprites.happy ?? sp.sprites.normal}
            greeting={sp.intro}
            initialRemaining={chatLeft}
            onClose={() => setChatOpen(false)}
          />
        );
      })()}

      {/* 収納BOX（ここへドロップでしまう） */}
      <div
        ref={boxRef}
        className={`absolute bottom-1.5 right-1.5 z-[1200] grid h-[52px] w-[68px] place-items-center rounded-md border-2 border-dashed ${
          overBox ? "border-pinkhot bg-pinkhot/20" : "border-line8/70 bg-white/40"
        }`}
      >
        <span className="font-pixel text-[9px] tracking-wide text-inksoft">
          📦 しまう
        </span>
      </div>

      {items.length === 0 && !props.visitor && (
        <p className="absolute inset-x-0 top-[40%] text-center text-[12.5px] text-inksoft">
          ダンジョンで見つけたガジェットをここに飾れます
        </p>
      )}
    </>
  );

  if (view === "3d") {
    const markOn = mark3d && (visitorHeart || feeding) ? mark3d : null;
    return (
      <div className="isolate relative h-[360px] w-full select-none overflow-hidden rounded-lg border-[2.5px] border-line8 sm:h-[440px]">
        <StageScene
          ref={stageRef}
          layout={stageLayout}
          className="h-full w-full"
          onActorTap={(id) => {
            if (!props.visitor || id !== visitorId(props.visitor.id)) return;
            setMenuOpen(true);
            stageRef.current?.hold(id, 8000);
          }}
          onDrag={onStageDrag}
        />
        {/* なでたハート（来客の頭の上） */}
        {markOn && visitorHeart && (
          <span
            className="pet-heart pointer-events-none absolute z-[1100] -translate-x-1/2 font-pixel text-[15px] text-pinkhot"
            style={{ left: markOn.x, top: markOn.y - markOn.h - 6 }}
          >
            ♥
          </span>
        )}
        {overlays}
        <ViewToggle viewKey={VIEW_KEY} view={view} />
        {arrangeButtons}
      </div>
    );
  }

  return (
    <div
      ref={sceneRef}
      className="isolate relative aspect-[16/9] w-full select-none overflow-hidden rounded-lg border-[2.5px] border-line8"
      style={{ touchAction: "none" }}
    >
      {/* 見下ろしビュー: 上部の壁 + 大きな床（きせかえ） */}
      <div
        className="absolute inset-x-0 top-0 border-b-[3px] border-line8"
        style={{ height: "32%", background: props.wallpaperCss }}
      />
      <div
        className="absolute inset-x-0 bottom-0"
        style={{ height: "68%", background: props.floorCss }}
      />
      {/* 幅木（壁と床の境目の影） */}
      <div
        className="absolute inset-x-0"
        style={{ top: "32%", height: "2.5%", background: "rgba(0,0,0,0.14)" }}
      />

      {/* デスクの接地影 */}
      <div
        className="absolute rounded-[50%]"
        style={{
          left: `${frontLeft - 3}%`,
          width: `${botW + 6}%`,
          top: `${DESK_GEOM.legBottom - 3}%`,
          height: "5%",
          background: "rgba(0,0,0,0.13)",
          zIndex: 3,
        }}
      />
      {/* デスク（正面見下ろしパース: 台形天板・奥の辺が狭い通常の遠近法。決定的進化）
          clip-pathはborderを切ってしまうため、輪郭レイヤー+木目レイヤーの2枚重ね */}
      {/* 奥脚2本（短い=奥行き。狭い奥角の内側から、前脚のあいだに見える） */}
      {[DESK_GEOM.centerX - topW / 2 + 0.4, DESK_GEOM.centerX + topW / 2 - 2.8].map((x) => (
        <div
          key={`rear-${x}`}
          className="absolute border-2 border-line8"
          style={{
            left: `${x}%`,
            top: `${DESK_GEOM.plateBottom - 2}%`,
            width: "2.4%",
            height: `${DESK_GEOM.rearLegBottom - DESK_GEOM.plateBottom + 2}%`,
            background: deskStyle.leg,
            zIndex: 4,
          }}
        />
      ))}
      <div
        className={`absolute ${deskStyle.extra ?? ""}`}
        style={{
          left: `${boxLeft}%`,
          width: `${botW}%`,
          top: `${DESK_GEOM.plateTop - 1.5}%`,
          height: `${DESK_GEOM.plateBottom - DESK_GEOM.plateTop + 1.5}%`,
          zIndex: 5,
        }}
        title={`${props.desk.name} — ${props.desk.hint}`}
      >
        <div
          className="absolute inset-0"
          style={{ clipPath: trapezoid, background: "var(--line)" }}
        />
        <div
          className="absolute"
          style={{
            inset: "3px 5px 0 5px",
            clipPath: trapezoid,
            background: deskStyle.plate,
          }}
        />
      </div>
      {/* 天板の前縁（厚み）: 台形の手前の辺の幅にそろえる */}
      <div
        className="absolute border-x-[2.5px] border-b-[2.5px] border-line8"
        style={{
          left: `${frontLeft}%`,
          width: `${botW}%`,
          top: `${DESK_GEOM.plateBottom}%`,
          height: `${DESK_GEOM.edgeBottom - DESK_GEOM.plateBottom}%`,
          background: deskStyle.leg,
          zIndex: 5,
        }}
      />
      {/* 前脚2本（長い=手前。前縁の内側の角から） */}
      {[frontLeft + 1.5, DESK_GEOM.centerX + botW / 2 - 4].map((x) => (
        <div
          key={`front-${x}`}
          className="absolute border-2 border-line8"
          style={{
            left: `${x}%`,
            top: `${DESK_GEOM.edgeBottom}%`,
            width: "2.6%",
            height: `${DESK_GEOM.legBottom - DESK_GEOM.edgeBottom}%`,
            background: deskStyle.leg,
            zIndex: 5,
          }}
        />
      ))}

      {/* ドラッグ中の設置可能ゾーンのガイド */}
      {dragCat &&
        allowedZones(dragCat).map((z) => (
          <div
            key={z}
            className="pointer-events-none absolute inset-x-1 rounded-md border-2 border-dashed border-pinkhot/70"
            style={{
              top: `${ZONES[z].y[0] - 3}%`,
              height: `${ZONES[z].y[1] - ZONES[z].y[0] + 6}%`,
            }}
          />
        ))}

      {/* ガジェット（自由配置・yソートで前後関係、奥行きで少し縮む）
          サイズはカテゴリ基準 × 個体倍率（49インチ曲面はデスクを覆い、パンチカードは名刺大） */}
      {items.map((g) => (
        <button
          key={g.id}
          onPointerDown={(e) => onDown(e, g.id)}
          onPointerMove={(e) => onMove(e, g.id)}
          onPointerUp={(e) => onUp(e, g.id)}
          title={`${g.name}（${RARITY_LABELS[g.rarity].label}） — ${g.flavor}｜ドラッグで移動・右下のBOXでしまう`}
          className={`absolute cursor-grab rounded-md p-0.5 ${
            dragging === g.id ? "cursor-grabbing bg-white/40 ring-2 ring-pinkhot" : ""
          }`}
          style={{
            left: `${g.x}%`,
            top: `${g.y}%`,
            width: `${gadgetWidth(g)}%`,
            transform: `translate(-50%, -50%) scale(${depthScale(g.y)})`,
            zIndex: depthZ(g.y),
            touchAction: "none",
          }}
        >
          <Image
            src={`/dungeon/${gadgetSprite(g)}.png`}
            alt={g.name}
            width={96}
            height={96}
            draggable={false}
            style={{
              width: "100%",
              height: "auto",
              imageRendering: "pixelated",
              filter: `drop-shadow(0 2px 0 ${RARITY_LABELS[g.rarity].color})`,
            }}
            unoptimized
          />
        </button>
      ))}

      {/* きょうの来客: でかモニタがあればそのうえ、なければデスクのよこ（床）で遊ぶ */}
      {props.visitor && sp && (
        <button
          onClick={() => setMenuOpen(true)}
          title={
            perch
              ? `${props.visitor.name}が${perch.name}のうえでくつろいでいる`
              : `${props.visitor.name}がデスクのよこで遊んでいる`
          }
          className="absolute -translate-x-1/2 -translate-y-full"
          style={
            perch
              ? {
                  left: `${perch.x}%`,
                  top: `${perchTop}%`,
                  width: `${PET_SIZE * 0.8}%`,
                  zIndex: depthZ(perch.y) + 1,
                }
              : { left: "22%", top: "84%", width: `${PET_SIZE}%`, zIndex: depthZ(84) }
          }
        >
          <span
            className={`inline-block w-full ${feeding || perch ? "" : "pet-wander"}`}
            style={feeding || perch ? undefined : { animationDuration: "6.5s" }}
          >
            {visitorHeart && (
              <span className="pet-heart absolute -top-4 left-1/2 font-pixel text-[13px] text-pinkhot">
                ♥
              </span>
            )}
            <span
              className={`inline-block w-full ${
                feeding
                  ? feeding.eaten > 0 && feeding.eaten < 1
                    ? "pet-munch"
                    : ""
                  : "alien-patapata"
              }`}
              style={{ animationDuration: "1.6s" }}
            >
              <PetSprite
                src={(visitorHeart && sp.sprites.happy) || sp.sprites.normal}
                alt={props.visitor.name}
                width={96}
                height={96}
                draggable={false}
                style={{ width: "100%", height: "auto" }}
              />
            </span>
          </span>
        </button>
      )}

      {/* もりつけたごはん（来客のよこにそっと置かれる） */}
      {feeding && (
        <FoodServe
          foodId={feeding.foodId}
          mode={feeding.mode}
          eaten={feeding.eaten}
          left="30%"
          bottom="14%"
        />
      )}
      {overlays}
      <ViewToggle viewKey={VIEW_KEY} view={view} />
        {arrangeButtons}
    </div>
  );
}
