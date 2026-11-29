"use client";

// マイホームの部屋（LIVING.sav・DESKTOP.sav）を 3D で見るか 2D で見るか。見る人ごと・部屋ごとに localStorage に覚える。
// SSR と読めないときは 3D。

import { useSyncExternalStore } from "react";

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

/** 左上の小さな札（「2D で見る」⇔「3D で見る」） */
export function ViewToggle(props: { viewKey: string; view: RoomView }) {
  return (
    <button
      type="button"
      onClick={() => writeRoomView(props.viewKey, props.view === "3d" ? "2d" : "3d")}
      className="absolute left-1.5 top-1.5 z-[1200] rounded border-2 border-line8 bg-win/90 px-1.5 py-0.5 font-pixel text-[9.5px] tracking-wide text-ink"
    >
      {props.view === "3d" ? "2D で見る" : "3D で見る"}
    </button>
  );
}
