"use client";

// マイホームの部屋（LIVING.sav・DESKTOP.sav）を 3D で見るか 2D で見るか。見る人ごと・部屋ごとに localStorage に覚える。
// SSR と読めないときは 3D。

import { useSyncExternalStore, type ReactNode } from "react";

export type RoomView = "2d" | "3d";
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

function read(key: string): RoomView {
  try {
    return localStorage.getItem(key) === "2d" ? "2d" : "3d";
  } catch {
    return "3d";
  }
}

export function writeRoomView(key: string, v: RoomView) {
  try {
    localStorage.setItem(key, v);
  } catch {
    // 覚えられなくても、この表示の間は切り替わる
  }
  listeners.forEach((f) => f());
}

/** key: "living-view"（リビング）・"desk-view"（デスク） */
export function useRoomView(key: string): RoomView {
  return useSyncExternalStore(subscribe, () => read(key), () => "3d" as const);
}

/** 左上の小さな札（「2D で見る」⇔「3D で見る」）。inline: 左上の並び（RoomCorner）の中に置くとき */
export function ViewToggle(props: { viewKey: string; view: RoomView; inline?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => writeRoomView(props.viewKey, props.view === "3d" ? "2d" : "3d")}
      className={`${props.inline ? "" : "absolute left-1.5 top-1.5 z-[1200] "}rounded border-2 border-line8 bg-win/90 px-1.5 py-0.5 font-pixel text-[9.5px] tracking-wide text-ink`}
    >
      {props.view === "3d" ? "2D で見る" : "3D で見る"}
    </button>
  );
}

/** 左下: おすすめ配置（🪄 押すたびに並べ替える）と、もとに戻す（↶ 押した分だけ 1 つずつ戻る）。
 *  上の段は 3D の − ＋ ◀ ▶ で埋まる（幅 360px で重なる）ので下に置く。右下は「しまう」 */
export function ArrangeButtons(props: { onArrange: () => void; onUndo?: () => void }) {
  const cls =
    "grid h-8 w-8 place-items-center rounded-md border-2 border-line8 bg-win/90 text-[16px] leading-none text-ink shadow-[0_2px_0_var(--line)] active:translate-y-px active:shadow-none";
  return (
    <div className="absolute bottom-1.5 left-1.5 z-[1200] flex gap-1.5">
      <button type="button" aria-label="おすすめ配置" title="おすすめ配置" onClick={props.onArrange} className={cls}>
        <span aria-hidden>🪄</span>
      </button>
      {props.onUndo && (
        <button type="button" aria-label="もとに戻す" title="もとに戻す" onClick={props.onUndo} className={`${cls} font-pixel`}>
          <span aria-hidden>↶</span>
        </button>
      )}
    </div>
  );
}

/** 左上: 「← 島へ」（ホームの島へ戻る）と、その下に 2D / 3D の札。
 *  横に並べると幅 360px で − ＋ ◀ ▶ に重なるので縦に積む */
export function RoomCorner(props: { href: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="absolute left-1.5 top-1.5 z-[1200] flex flex-col items-start gap-1">
      <a
        href={props.href}
        onClick={(e) => {
          e.preventDefault();
          props.onBack();
        }}
        className="rounded-md border-2 border-line8 bg-royal px-2 py-0.5 font-pixel text-[11px] tracking-wide text-white shadow-[0_2px_0_var(--line)] active:translate-y-px active:shadow-none"
      >
        ← 島へ
      </a>
      {props.children}
    </div>
  );
}
