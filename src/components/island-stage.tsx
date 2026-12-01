"use client";

// ホームの島の舞台（StageScene）に、家への出入りを足したもの。並べ方は home-stage.tsx（HOME_STAGE）。
//   家をタップ → 家の戸口へ寄りながら丸く暗転 → マイホームのリビングへ（島の向きを渡す）
//   リビングから戻ってきた（arrive）→ 戸口に寄った所から引きながら明ける。主役は家の前（home-stage.tsx）
// 家の上の ▼ は、まだ一度も家に入ったことがない人にだけ出す（この端末で。localStorage）。行き来の決まり: src/lib/home/enter.ts

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { StageScene, type StageControl } from "@/components/stage-scene";
import { HOME_STAGE, type StageLayout } from "@/lib/home/stage";
import { ARRIVE_CLEAN, enterHomeHref } from "@/lib/home/enter";

const SEEN_KEY = "island-door";
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
function seen() {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
}
function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // 覚えられなくても入れる
  }
  listeners.forEach((f) => f());
}

export function IslandStage(props: {
  layout: StageLayout;
  className?: string;
  /** リビングから戻ってきた（家の戸口から引きながら明ける） */
  arrive?: boolean;
  children?: ReactNode;
}) {
  const router = useRouter();
  const stageRef = useRef<StageControl>(null);
  const going = useRef(false);
  const doorSeen = useSyncExternalStore(subscribe, seen, () => true);
  useEffect(() => {
    router.prefetch("/home");
  }, [router]);
  useEffect(() => {
    // 着いたら URL の「どこから来たか」を消す（開き直しても暗転から始まらない）
    if (!props.arrive) return;
    window.history.replaceState(window.history.state, "", ARRIVE_CLEAN.island);
  }, [props.arrive]);
  const smiled = useRef(false);

  const layout: StageLayout = doorSeen
    ? props.layout
    : { ...props.layout, items: props.layout.items.map((i) => (i.tap ? { ...i, hint: true } : i)) };

  const enter = async () => {
    if (going.current) return;
    going.current = true;
    markSeen();
    const dir = stageRef.current?.dir() ?? 0;
    await stageRef.current?.fly(HOME_STAGE.door, "in");
    router.push(enterHomeHref(dir));
  };

  return (
    <StageScene
      ref={stageRef}
      layout={layout}
      className={props.className}
      intro={props.arrive ? HOME_STAGE.door : undefined}
      onItemTap={(id) => {
        if (id === "house") void enter();
      }}
      onFlying={(f) => {
        // 家から出てきた主役が、明けきったところで一度はねる
        if (f || !props.arrive || smiled.current) return;
        smiled.current = true;
        stageRef.current?.smile("player");
      }}
    >
      {props.children}
      {/* キーボード・読み上げ用の入口（画面では家をタップ） */}
      <a
        href={enterHomeHref(0)}
        onClick={(e) => {
          e.preventDefault();
          void enter();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:bottom-2.5 focus:left-2.5 focus:z-[3] focus:rounded focus:border-2 focus:border-line8 focus:bg-win focus:px-2 focus:py-1 focus:text-[12px] focus:font-bold"
      >
        家に入る
      </a>
    </StageScene>
  );
}
