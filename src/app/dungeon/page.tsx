// ダンジョン（Issue #3）: 問いに答えてモンスターを倒し、戦利品を集める。
// 挑戦は1日3回上限（依存させない設計・タイマーなし）。
// コンテンツの拡充は src/lib/dungeon/content.ts に足すだけ。

import Image from "next/image";
import { getCurrentUser } from "@/lib/auth";
import { getPlayerStats } from "@/lib/exp";
import { getDungeonState, getCollection, baseDepthOf } from "@/lib/dungeon/run";
import {
  DEKA_SIZE,
  GADGETS,
  GADGET_CATEGORIES,
  gadgetSprite,
  RARITY_LABELS,
  GENE_DUNGEON_MODS,
  type Rarity,
} from "@/lib/dungeon/content";
import { Window, PixelTitle, PixelLabel } from "@/components/retro";
import { DivePlayer } from "./dive-player";
import { getActiveDive } from "./session-actions";
import { getDivePrep } from "@/lib/dungeon/prep";
import { prisma } from "@/lib/db";
import { PrepPanel } from "./prep-panel";

const RARITY_ORDER: Rarity[] = ["UR", "SSR", "SR", "R", "N"];

export default async function DungeonPage(props: { searchParams: Promise<{ fp?: string }> }) {
  // ?fp: 一人称の迷路（見下ろし 3D に替えた後もしばらく残す）
  const firstPerson = (await props.searchParams).fp !== undefined;
  const user = await getCurrentUser();
  const midnight = (() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  })();
  const [stats, state, collection, activeDive, prep, divesToday] = await Promise.all([
    getPlayerStats(user.id),
    getDungeonState(user.id),
    getCollection(user.id),
    getActiveDive(), // 途中で閉じても続きから戻れる
    getDivePrep(user.id), // したく（きょうの活動）
    prisma.dungeonRun.count({ where: { userId: user.id, createdAt: { gte: midnight } } }),
  ]);
  const geneMod = stats.genes ? GENE_DUNGEON_MODS[stats.genes.dominant.id] : null;
  const ownedIds = new Set(collection.map((g) => g.id));
  const visibleGadgets = GADGETS.filter((g) => !g.retired);

  return (
    <div className="space-y-7">
      <div>
        <PixelLabel>DUNGEON</PixelLabel>
        <PixelTitle as="h1" className="text-3xl text-royal">
          ダンジョン
        </PixelTitle>
      </div>

      <Window title="DUNGEON" titleEm=".log">
        <DivePlayer
          canDive={state.canDive}
          diveKind={state.diveKind}
          restingMessage={state.restingMessage}
          avatarSprite={stats.stage.sprite}
          avatarAccent={stats.genes?.dominant.color}
          baseDepth={baseDepthOf(stats)}
          initialView={activeDive}
          firstPerson={firstPerson}
        />
        {!activeDive && (
          <PrepPanel prep={prep} divesToday={divesToday} canDive={state.canDive} />
        )}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t-2 border-dashed border-peri pt-3 text-[11.5px] text-inksoft">
          <span>
            探索 {state.totalRuns} 回 ／ 最深 地下{state.maxDepth}階
          </span>
          {geneMod && (
            <span>
              血統ボーナス:{" "}
              <b style={{ color: stats.genes!.dominant.color }}>{geneMod.label}</b>
            </span>
          )}
        </div>
      </Window>

      <Window title="COLLECTION" titleEm=".dat">
        <div className="flex items-baseline justify-between">
          <PixelLabel>
            戦利品コレクション — {collection.length} / {visibleGadgets.length}
          </PixelLabel>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {RARITY_ORDER.flatMap((rarity) =>
            visibleGadgets
              .filter((g) => g.rarity === rarity)
              .map((g) => {
                const owned = ownedIds.has(g.id);
                const rar = RARITY_LABELS[g.rarity];
                return (
                  <div
                    key={g.id}
                    className={`rounded-lg border-[2.5px] px-3 py-2.5 shadow-hard-sm ${
                      owned ? "border-line8 bg-win" : "border-dashed border-peri bg-surface opacity-70"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-md border-2 border-line8 bg-surface"
                        style={owned ? { boxShadow: `inset 0 0 0 2px ${rar.color}` } : {}}
                      >
                        {owned ? (
                          <Image
                            src={`/dungeon/${gadgetSprite(g)}.png`}
                            alt=""
                            width={28}
                            height={28}
                            style={{
                              imageRendering: "pixelated",
                              maxWidth: 30,
                              maxHeight: 28,
                              width: "auto",
                              height: "auto",
                            }}
                            unoptimized
                          />
                        ) : (
                          <span className="font-pixel text-[13px] text-inksoft">?</span>
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-extrabold">
                          {owned ? g.name : "？？？"}
                        </p>
                        <p className="font-pixel text-[10px] tracking-wide" style={{ color: rar.color }}>
                          {rar.label}
                          <span className="ml-1.5 text-inksoft">
                            {GADGET_CATEGORIES[g.category]}
                          </span>
                          {owned && (g.size ?? 1) >= DEKA_SIZE && (
                            <span className="ml-1.5 text-pinkhot">⚠でかい</span>
                          )}
                        </p>
                      </div>
                    </div>
                    {/* 未入手は ？？？ のまま。入手条件の説明は出さない */}
                    {owned && (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-inksoft">{g.flavor}</p>
                    )}
                  </div>
                );
              })
          )}
        </div>
      </Window>
    </div>
  );
}
