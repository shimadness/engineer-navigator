// おかいもの（SHOP.cat）: げんばで稼いだENの使い道。
// 松版: シリーズ制コレクション。定番シリーズは常時在庫、新シリーズは日替わりの「きょうのたな」に5品。
// 4日に1度くらい、たなの1枠がレア（金の枠で光る）。たなは日本時間の日付で決まり、誰が見ても同じ並び。
// 日替わりのシリーズは下の「ずかん」で集め具合を見せる（未所持はシルエット）。
// シリーズコンプで きせかえ（壁紙/床）が解放される。マスタは src/lib/shop/content.ts。

import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  SHOP_SERIES,
  collectionSeries,
  dailyShelf,
  expansionBlockReason,
  isExpansionItem,
  seriesItems,
  seriesComplete,
  shopDayKey,
  shopItemById,
  type ShelfSlot,
  type ShopItem,
  type ShopSeries,
} from "@/lib/shop/content";
import { FLOORS, WALLPAPERS } from "@/lib/home/scene";
import { PixelLabel, Window } from "@/components/retro";
import { ShopSprite } from "@/components/shop-sprite";
import { ActionForm } from "@/components/toast";
import { buyItem } from "./actions";

export const metadata = {
  title: "おかいもの — Engineer Navigator",
  description: "げんばで稼いだENで、マイホームの家具をそろえよう。",
};

/** かうボタン（定番のカードと たなで共通）。day = 画面に出しているたなの日付 */
function BuyButton(props: { item: ShopItem; day: string; affordable: boolean; blockReason: string | null }) {
  const { item, day, affordable, blockReason } = props;
  return (
    <ActionForm
      ok={
        item.expand
          ? `${item.name} をかいました！ リビングがひろくなりました`
          : `${item.name} をかいました！ リビングにとどきました`
      }
      action={async () => {
        "use server";
        const res = await buyItem(item.id, day);
        if (!res.ok) throw new Error(res.reason);
      }}
    >
      <button
        className="btn8 btn8-ok text-[11.5px] disabled:opacity-50"
        disabled={!affordable || !!blockReason}
        title={blockReason ?? (affordable ? undefined : "ENが足りません")}
      >
        かう
      </button>
    </ActionForm>
  );
}

/** 定番シリーズの商品カード（いつでも買える） */
function ItemCard(props: {
  item: ShopItem;
  day: string;
  owned: boolean;
  affordable: boolean;
  /** 買えない理由（拡張キットの前提未購入など）。null なら購入可 */
  blockReason: string | null;
}) {
  const { item, owned } = props;
  return (
    <div className="flex items-start gap-3 rounded-lg border-2 border-line8 bg-win p-3">
      <span className="shrink-0 border-2 border-[var(--line8,#ccc)] bg-white/50 p-1.5 dark:bg-white/10">
        <ShopSprite id={item.id} px={4} label={item.name} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-extrabold leading-tight">{item.name}</p>
        <p className="mt-0.5 text-[11.5px] leading-snug opacity-80">{item.desc}</p>
        <div className="mt-2 flex items-center justify-between">
          <span className="font-pixel text-[12.5px] tabular-nums">
            {item.price.toLocaleString()} EN
          </span>
          {owned ? (
            <span className="text-[11px] font-bold text-[var(--good,#2e9e5b)]">
              ✔ {item.expand ? "かくちょう済み" : "おうちにあります"}
            </span>
          ) : (
            <BuyButton {...props} />
          )}
        </div>
      </div>
    </div>
  );
}

/** きょうのたなの1枠。レアは金の枠で光らせる（説明文では知らせない） */
function ShelfTile(props: { slot: ShelfSlot; day: string; owned: boolean; affordable: boolean }) {
  const item = shopItemById(props.slot.id);
  if (!item) return null;
  const rare = props.slot.kind === "rare";
  return (
    <div
      data-shelf-slot={props.slot.kind}
      title={item.desc}
      className={`shop-plank flex snap-start flex-col items-center gap-1.5 rounded-t-lg border-2 border-line8 bg-win px-2 pb-2.5 pt-3 text-center ${
        rare ? "shop-rare" : ""
      }`}
    >
      {rare && (
        <>
          <span aria-hidden className="shop-twinkle left-1.5 top-1">✦</span>
          <span aria-hidden className="shop-twinkle right-2 top-5">✦</span>
          <span aria-hidden className="shop-twinkle bottom-14 left-3">✦</span>
        </>
      )}
      <span className={rare ? "shop-rare-sprite" : ""}>
        <ShopSprite id={item.id} px={4} label={item.name} />
      </span>
      <p className="line-clamp-2 min-h-[2.5em] text-[11.5px] font-extrabold leading-tight">{item.name}</p>
      <span className="mt-auto font-pixel text-[12px] tabular-nums">{item.price.toLocaleString()} EN</span>
      {props.owned ? (
        <span className="text-[11px] font-bold text-[var(--good,#2e9e5b)]">✔ おうちに</span>
      ) : (
        <BuyButton item={item} day={props.day} affordable={props.affordable} blockReason={null} />
      )}
    </div>
  );
}

/** シリーズのコンプ特典（壁紙/床）の札 */
function RewardChip(props: { series: ShopSeries; complete: boolean }) {
  const reward =
    WALLPAPERS.find((t) => t.unlockSeries === props.series.id) ??
    FLOORS.find((t) => t.unlockSeries === props.series.id);
  if (!reward) return null;
  const kind = WALLPAPERS.some((t) => t.id === reward.id) ? "壁紙" : "床";
  return (
    <p
      className={`mt-3 flex items-center gap-2 rounded-lg border-2 px-2.5 py-1.5 text-[11.5px] font-bold ${
        props.complete
          ? "border-line8 bg-surface"
          : "border-dashed border-line8/60 bg-surface/60 opacity-80"
      }`}
    >
      <i
        className="h-5 w-5 shrink-0 rounded border-2 border-line8"
        style={{ background: reward.css, filter: props.complete ? undefined : "grayscale(0.7)" }}
      />
      {props.complete
        ? `コンプ特典 解放ずみ: ${kind}「${reward.name}」`
        : `コンプ特典: ${kind}「${reward.name}」`}
    </p>
  );
}

/** ずかんの1マス: 持っている=色つき・きょうのたなにある=色つき+枠・ほか=シルエット */
function ZukanTile(props: { item: ShopItem; owned: boolean; onShelf: boolean; rare: boolean }) {
  const { item, owned, onShelf, rare } = props;
  const seen = owned || onShelf;
  return (
    <div
      title={seen ? item.name : undefined}
      className={`flex flex-col items-center gap-1 rounded-md border-2 p-1.5 ${
        seen ? "border-line8 bg-win" : "border-dashed border-line8/50 bg-surface/60"
      } ${onShelf && !owned ? (rare ? "shop-rare" : "outline outline-2 outline-offset-1 outline-[var(--pink-hot)]") : ""}`}
    >
      <span className={rare && seen ? "shop-rare-sprite" : ""}>
        <ShopSprite
          id={item.id}
          px={3}
          label={seen ? item.name : "？？？"}
          variant={seen ? "full" : "silhouette"}
        />
      </span>
      <span className={`w-full truncate text-center text-[9.5px] leading-tight ${seen ? "font-bold" : "font-pixel text-inksoft"}`}>
        {seen ? item.name : "？？？"}
      </span>
    </div>
  );
}

export default async function ShopPage(props: { searchParams: Promise<{ day?: string }> }) {
  const user = await getCurrentUser();

  if (user.role === "GUEST") {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <h1>
          <PixelLabel>SHOP</PixelLabel>
        </h1>
        <Window title="SHOP" titleEm=".cat">
          <p className="text-[13.5px]">
            おかいものには、アカウント登録が必要です。
          </p>
        </Window>
      </div>
    );
  }

  const [wallet, purchases, logs, sp] = await Promise.all([
    prisma.wallet.findUnique({ where: { userId: user.id } }),
    prisma.purchase.findMany({ where: { userId: user.id } }),
    prisma.walletLog.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    props.searchParams,
  ]);
  const balance = wallet?.balance ?? 0;
  const ownedIds = new Set(purchases.map((p) => p.itemId));
  // 開発中だけ ?day=YYYY-MM-DD で別の日のたなを見られる（見た目の確認用。購入はいつもの日付で判定）
  const day =
    process.env.NODE_ENV !== "production" && sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day)
      ? sp.day
      : shopDayKey();
  const shelf = dailyShelf(day);
  const onShelf = new Set(shelf.map((s) => s.id));
  // コレクション n/total は家具だけ数える（拡張キットは別軸のお買い物）
  const totalItems = collectionSeries().reduce((n, s) => n + seriesItems(s.id).length, 0);
  const ownedFurnitureCount = [...ownedIds].filter((id) => !isExpansionItem(id)).length;
  const fixedSeries = SHOP_SERIES.filter((s) => !s.rotating);
  const rotatingSeries = SHOP_SERIES.filter((s) => s.rotating);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1>
        <PixelLabel>SHOP</PixelLabel>
      </h1>

      <Window title="SHOP" titleEm=".cat">
        <div className="flex items-center justify-end gap-3">
          <div className="shrink-0 text-right">
            <span className="font-pixel border-2 border-onlemon bg-lemon text-onlemon px-2 py-[2px] text-[13px] tabular-nums">
              {balance.toLocaleString()} <em className="not-italic text-[10px]">EN</em>
            </span>
            <p className="mt-1.5 font-pixel text-[10px] tabular-nums text-inksoft">
              コレクション {ownedFurnitureCount}/{totalItems}
            </p>
          </div>
        </div>
      </Window>

      <Window title="きょうのたな" titleEm=".day" bodyClass="p-4">
        <p className="mb-3 font-pixel text-[10px] tabular-nums text-inksoft">{day.replaceAll("-", ".")}</p>
        <div
          data-shelf-day={day}
          className="-mx-1 grid snap-x auto-cols-[118px] grid-flow-col gap-2.5 overflow-x-auto px-1 pb-2 pt-1 sm:mx-0 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-5 sm:overflow-visible sm:px-0"
        >
          {shelf.map((slot) => (
            <ShelfTile
              key={slot.id}
              slot={slot}
              day={day}
              owned={ownedIds.has(slot.id)}
              affordable={balance >= (shopItemById(slot.id)?.price ?? Infinity)}
            />
          ))}
        </div>
      </Window>

      {fixedSeries.map((series) => {
        const items = seriesItems(series.id);
        const ownedCount = items.filter((i) => ownedIds.has(i.id)).length;
        const complete = seriesComplete(ownedIds, series.id);
        return (
          <Window key={series.id} title={series.name} titleEm=".set" bodyClass="p-4">
            <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <PixelLabel>
                {series.name} {ownedCount}/{items.length}
              </PixelLabel>
              {complete && (
                <span className="font-pixel text-[10px] tracking-wide text-[var(--good,#2e9e5b)]">
                  ★ コンプリート！
                </span>
              )}
            </div>
            <p className="mb-3 text-[11.5px] text-inksoft">{series.desc}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {items.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  day={day}
                  owned={ownedIds.has(item.id)}
                  affordable={balance >= item.price}
                  blockReason={expansionBlockReason(item, ownedIds)}
                />
              ))}
            </div>
            <RewardChip series={series} complete={complete} />
          </Window>
        );
      })}

      <Window title="ずかん" titleEm=".col" bodyClass="space-y-5 p-4">
        {rotatingSeries.map((series) => {
          const items = seriesItems(series.id);
          const ownedCount = items.filter((i) => ownedIds.has(i.id)).length;
          const complete = seriesComplete(ownedIds, series.id);
          return (
            <section key={series.id}>
              <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <PixelLabel>
                  {series.rare ? "✦ " : ""}
                  {series.name} {ownedCount}/{items.length}
                </PixelLabel>
                {complete && (
                  <span className="font-pixel text-[10px] tracking-wide text-[var(--good,#2e9e5b)]">
                    ★ コンプリート！
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                {items.map((item) => (
                  <ZukanTile
                    key={item.id}
                    item={item}
                    owned={ownedIds.has(item.id)}
                    onShelf={onShelf.has(item.id)}
                    rare={!!series.rare}
                  />
                ))}
              </div>
              <RewardChip series={series} complete={complete} />
            </section>
          );
        })}
      </Window>

      {logs.length > 0 && (
        <Window title="TSUCHO" titleEm=".log" bodyClass="p-4">
          <PixelLabel className="mb-2">おかね の うごき</PixelLabel>
          <ul className="space-y-1 text-[12px] tabular-nums">
            {logs.map((l) => (
              <li key={l.id} className="flex justify-between gap-2">
                <span className="opacity-70">
                  {l.reason === "genba:complete"
                    ? "げんば 契約満了"
                    : l.reason === "genba:failed"
                      ? "げんば 途中退場"
                      : "おかいもの"}
                </span>
                <span className={l.delta >= 0 ? "text-[var(--good,#2e9e5b)]" : ""}>
                  {l.delta >= 0 ? "+" : ""}
                  {l.delta.toLocaleString()} EN
                </span>
              </li>
            ))}
          </ul>
        </Window>
      )}

      <p className="text-[12px]">
        <Link href="/home" className="underline">
          🏠 マイホームで 模様替えする
        </Link>
        ／
        <Link href="/genba" className="underline">
          💼 げんばで稼ぐ
        </Link>
      </p>
    </div>
  );
}
