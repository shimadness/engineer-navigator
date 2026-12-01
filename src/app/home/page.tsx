// マイホーム（Issue #2 → #12 松で見た目充実化）:
// DESKTOP.sav = ガジェットで組む作業環境（自由配置・デスク進化）
// LIVING.sav  = ペットが暮らすリビング（デスクへの遊びに行きイベント付き）
// 来訪→会話→ペット化の入口は全ページ共通のフローティング（layout側）。

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { GADGETS, GADGET_CATEGORIES, gadgetSprite, RARITY_LABELS } from "@/lib/dungeon/content";
import Image from "next/image";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { Window, PixelTitle, PixelLabel } from "@/components/retro";
import { speciesById } from "@/lib/pets/species";
import {
  deskTier,
  deskVisitorIndex,
  themeCss,
  WALLPAPERS,
  FLOORS,
} from "@/lib/home/scene";
import { FOODS, MAX_FEEDS_PER_DAY } from "@/lib/pets/foods";
import {
  collectionSeries,
  expansionLevel,
  isExpansionItem,
  seriesComplete,
  seriesById,
  shopItemById,
} from "@/lib/shop/content";
import { furnitureLodgers, ROOM_WINDOW, roomTier, roomWidthFactor } from "@/lib/home/living";
import { ShopSprite } from "@/components/shop-sprite";
import { DesktopScene, type DeskGadget, type DeskVisitor } from "./desktop-scene";
import { LivingScene, type LivingFurniture, type RoomPet } from "./living-scene";
import type { FoodStock } from "./care-menu";
import { ActionForm } from "@/components/toast";
import { namePet, placeFurniture, placeGadgetAt, setRoomTheme } from "./actions";
import { PetSprite } from "@/components/pets/pet-sprite";
import { arrivalFrom } from "@/lib/home/enter";

function today(): Date {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

export default async function HomePage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  // ホームの島の家をタップして入ってきた（リビングまでスクロールし、島の向きのまま入る）
  const arrive = arrivalFrom(await props.searchParams, "island");
  const [pets, owned, fledCount, foodRows, purchases] = await Promise.all([
    prisma.pet.findMany({ where: { userId: user.id }, orderBy: { befriendedAt: "asc" } }),
    prisma.ownedGadget.findMany({ where: { userId: user.id } }),
    prisma.encounter.count({ where: { userId: user.id, status: "FLED" } }),
    prisma.foodItem.findMany({ where: { userId: user.id } }),
    prisma.purchase.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
  ]);
  // おかいもの（SHOP.cat）で買った家具。LIVING.savに自由配置（livingX=null は収納中）
  const placedFurniture: LivingFurniture[] = purchases
    .filter((p) => p.livingX !== null && p.livingY !== null && shopItemById(p.itemId))
    .map((p) => ({ itemId: p.itemId, x: p.livingX!, y: p.livingY!, z: p.livingZ }));
  // 拡張キットは家具ではないので収納BOXに出さない（livingXは常にnullだがここで除外）
  const storedFurniture = purchases
    .filter((p) => (p.livingX === null || p.livingY === null) && !isExpansionItem(p.itemId))
    .map((p) => shopItemById(p.itemId))
    .filter((i): i is NonNullable<typeof i> => !!i);
  const ownedItemIds = new Set(purchases.map((p) => p.itemId));
  // へやの進化（窓）は家具コレクションだけで決める。拡張キットは別軸（横幅）
  const furnitureCount = purchases.filter((p) => !isExpansionItem(p.itemId)).length;
  const completedSeries = collectionSeries().filter((s) => seriesComplete(ownedItemIds, s.id));
  const room = roomTier(furnitureCount, completedSeries.length);
  const livingLevel = expansionLevel(ownedItemIds);
  const livingWidthFactor = roomWidthFactor(livingLevel);

  const ownedDefs = owned
    .map((o) => GADGETS.find((g) => g.id === o.gadgetId))
    .filter((g): g is (typeof GADGETS)[number] => !!g);
  const desk = deskTier(ownedDefs);

  const placed: DeskGadget[] = owned
    .filter((o) => o.deskX !== null && o.deskY !== null)
    .map((o) => {
      const def = GADGETS.find((g) => g.id === o.gadgetId);
      return def ? { ...def, x: o.deskX!, y: o.deskY!, z: o.deskZ } : null;
    })
    .filter((g): g is DeskGadget => g !== null);
  const stored = owned
    .filter((o) => o.deskX === null || o.deskY === null)
    .map((o) => GADGETS.find((g) => g.id === o.gadgetId))
    .filter((g): g is (typeof GADGETS)[number] => !!g);

  // きょうデスクに遊びに来ている子（決定的抽選）。リビングには居ない
  const visitIdx = deskVisitorIndex(
    today().toISOString().slice(0, 10),
    user.id,
    pets.length
  );
  const visitorPet = visitIdx === null ? null : pets[visitIdx];
  // きょう この子に あと何回あげられるか（lastFedAt が今日でなければ回数リセット）
  const feedsLeftOf = (p: { lastFedAt: Date | null; fedCount: number }) => {
    const fedToday =
      !!p.lastFedAt && p.lastFedAt.getTime() >= today().getTime() ? p.fedCount : 0;
    return Math.max(0, MAX_FEEDS_PER_DAY - fedToday);
  };
  const visitor: DeskVisitor | null = visitorPet
    ? {
        id: visitorPet.id,
        speciesId: visitorPet.speciesId,
        name: visitorPet.name,
        affection: visitorPet.affection,
        pettedToday:
          !!visitorPet.lastPettedAt &&
          visitorPet.lastPettedAt.getTime() >= today().getTime(),
        feedsLeft: feedsLeftOf(visitorPet),
        favoriteFound: !!visitorPet.favoriteFoundAt,
      }
    : null;

  const roomPets: RoomPet[] = pets
    .filter((p) => p.id !== visitorPet?.id)
    .map((p) => ({
      id: p.id,
      speciesId: p.speciesId,
      name: p.name,
      affection: p.affection,
      pettedToday: !!p.lastPettedAt && p.lastPettedAt.getTime() >= today().getTime(),
      feedsLeft: feedsLeftOf(p),
      favoriteFound: !!p.favoriteFoundAt,
    }));

  // きょう家具を使っている子（決定的抽選）。petSpot持ちの配置済み家具が対象
  const lodgerIdx = furnitureLodgers(
    today().toISOString().slice(0, 10),
    user.id,
    roomPets.length,
    placedFurniture.filter((f) => shopItemById(f.itemId)?.petSpot).map((f) => f.itemId)
  );
  const lodgers: Record<string, string> = {};
  for (const [itemId, idx] of lodgerIdx) {
    const pet = roomPets[idx];
    if (pet) lodgers[itemId] = pet.id;
  }

  // ごはんの在庫（0個も含めて全種返す。おせわメニュー側で持っている分だけ出す）
  const stocks: FoodStock[] = FOODS.map((f) => ({
    foodId: f.id,
    count: foodRows.find((r) => r.foodId === f.id)?.count ?? 0,
  }));

  const wallpaperCss = themeCss(WALLPAPERS, user.homeWallpaper, "cream");
  const floorCss = themeCss(FLOORS, user.homeFloor, "wood");
  // 3D の壁紙・床（知らない id は既定）
  const wallpaperId = WALLPAPERS.some((t) => t.id === user.homeWallpaper) ? user.homeWallpaper : "cream";
  const floorId = FLOORS.some((t) => t.id === user.homeFloor) ? user.homeFloor : "wood";

  return (
    <div className="space-y-7">
      <PixelTitle as="h1" className="text-3xl text-royal">
        マイホーム
      </PixelTitle>

      {/* ===== デスクの作業環境（自由配置） ===== */}
      <Window title="DESKTOP" titleEm=".sav" bodyClass="p-4">
        <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <PixelLabel>WORKSTATION</PixelLabel>
          <span className="font-pixel text-[10.5px] tracking-wide text-royal2">
            🖥 {desk.name}
          </span>
        </div>
        <DesktopScene
          gadgets={placed}
          desk={desk}
          wallpaperCss={wallpaperCss}
          floorCss={floorCss}
          wallpaperId={wallpaperId}
          floorId={floorId}
          visitor={visitor}
          stocks={stocks}
        />
        {stored.length > 0 && (
          <div className="mt-3">
            <PixelLabel className="!text-inksoft">収納BOX</PixelLabel>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {stored.map((g) => (
                <form
                  key={g.id}
                  action={async () => {
                    "use server";
                    await placeGadgetAt(g.id);
                  }}
                >
                  <button
                    className="flex items-center gap-1.5 rounded-lg border-2 border-line8 bg-win px-2.5 py-1 text-[11.5px] font-bold shadow-hard-sm"
                    title={`${g.name} — ${g.flavor}`}
                  >
                    <Image
                      src={`/dungeon/${gadgetSprite(g)}.png`}
                      alt=""
                      width={16}
                      height={16}
                      style={{
                        imageRendering: "pixelated",
                        maxWidth: 20,
                        maxHeight: 16,
                        width: "auto",
                        height: "auto",
                      }}
                      unoptimized
                    />
                    {g.name}
                    <span
                      className="font-pixel text-[9px]"
                      style={{ color: RARITY_LABELS[g.rarity].color }}
                    >
                      {RARITY_LABELS[g.rarity].label}
                    </span>
                    <span className="font-pixel text-[9px] text-inksoft">
                      {GADGET_CATEGORIES[g.category]}
                    </span>
                  </button>
                </form>
              ))}
            </div>
          </div>
        )}
      </Window>

      {/* ===== リビング（ペットの生活圏 + 家具の自由配置）。島の家から入ると #living へ ===== */}
      <div id="living" className="scroll-mt-20">
      <Window title="LIVING" titleEm=".sav" bodyClass="p-4">
        <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <PixelLabel>LIVING ROOM</PixelLabel>
          <span className="font-pixel text-[10.5px] tracking-wide text-royal2">
            🏠 {room.name}
          </span>
          {livingLevel > 0 && (
            <span className="font-pixel text-[10.5px] tracking-wide text-inksoft">
              📐 かくちょう Lv{livingLevel}
            </span>
          )}
        </div>
        <LivingScene
          pets={roomPets}
          furniture={placedFurniture}
          lodgers={lodgers}
          window={ROOM_WINDOW[room.tier]}
          wallpaperCss={wallpaperCss}
          floorCss={floorCss}
          awayName={visitor?.name ?? null}
          stocks={stocks}
          widthFactor={livingWidthFactor}
          level={livingLevel}
          wallpaperId={wallpaperId}
          floorId={floorId}
          arrive={arrive}
        />
        {/* ===== 収納BOX（しまってある家具） ===== */}
        {storedFurniture.length > 0 && (
          <div className="mt-3">
            <PixelLabel className="!text-inksoft">収納BOX</PixelLabel>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {storedFurniture.map((f) => (
                <form
                  key={f.id}
                  action={async () => {
                    "use server";
                    await placeFurniture(f.id);
                  }}
                >
                  <button
                    className="flex items-center gap-1.5 rounded-lg border-2 border-line8 bg-win px-2.5 py-1 text-[11.5px] font-bold shadow-hard-sm"
                    title={`${f.name} — ${f.desc}`}
                  >
                    <ShopSprite id={f.id} px={2} />
                    {f.name}
                    <span className="font-pixel text-[9px] text-inksoft">
                      {seriesById(f.series)?.name}
                    </span>
                  </button>
                </form>
              ))}
            </div>
          </div>
        )}
        <p className="mt-2.5 text-[11.5px] text-inksoft">
          なかま {pets.length} 匹
          {fledCount > 0 && ` ／ 逃げられた ${fledCount} 回`}
        </p>
        {pets.length > 0 && (
          <Link href="/walk" className="btn8 btn8-ok mt-3 inline-block text-[12px]">
            🌳 おさんぽに行く
          </Link>
        )}

      </Window>
      </div>

      {/* ===== きせかえ（壁紙・床は2部屋共通） ===== */}
      <Window title="ROOM" titleEm=".cfg">
        <PixelLabel>もようがえ</PixelLabel>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {(
            [
              { kind: "wallpaper" as const, label: "壁紙", list: WALLPAPERS, current: user.homeWallpaper },
              { kind: "floor" as const, label: "床", list: FLOORS, current: user.homeFloor },
            ]
          ).map((group) => (
            <div key={group.kind}>
              <p className="mb-1.5 text-[12px] font-extrabold">{group.label}</p>
              <div className="flex flex-wrap gap-2">
                {group.list.map((t) => {
                  const locked =
                    !!t.unlockSeries && !completedSeries.some((s) => s.id === t.unlockSeries);
                  if (locked) {
                    return (
                      <span
                        key={t.id}
                        className="flex items-center gap-2 rounded-lg border-2 border-dashed border-line8/60 bg-surface px-2.5 py-1.5 text-[11.5px] font-bold opacity-60"
                        title={`「${seriesById(t.unlockSeries!)?.name}」シリーズをコンプリートすると解放`}
                      >
                        <i
                          className="h-5 w-5 rounded border-2 border-line8"
                          style={{ background: t.css, filter: "grayscale(0.8)" }}
                        />
                        🔒 {t.name}
                      </span>
                    );
                  }
                  return (
                    <form
                      key={t.id}
                      action={async () => {
                        "use server";
                        await setRoomTheme(group.kind, t.id);
                      }}
                    >
                      <button
                        aria-pressed={group.current === t.id}
                        className={`flex items-center gap-2 rounded-lg border-2 px-2.5 py-1.5 text-[11.5px] font-bold shadow-hard-sm ${
                          group.current === t.id
                            ? "border-line8 bg-royal text-white"
                            : "border-line8 bg-surface"
                        }`}
                      >
                        <i
                          className="h-5 w-5 rounded border-2 border-line8"
                          style={{ background: t.css }}
                        />
                        {t.name}
                        {t.unlockSeries && " ✨"}
                        {group.current === t.id && " ★"}
                      </button>
                    </form>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Window>

      {/* ===== ペットの名前 ===== */}
      {pets.length > 0 && (
        <Window title="PETS" titleEm=".cfg">
          <PixelLabel>なかまのなまえ</PixelLabel>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {pets.map((p) => {
              const sp = speciesById(p.speciesId);
              return (
                <ActionForm
                  key={p.id}
                  ok="なまえを保存しました"
                  action={async (formData: FormData) => {
                    "use server";
                    await namePet(p.id, String(formData.get("name") ?? ""));
                    revalidatePath("/home");
                  }}
                  className="flex items-center gap-2.5 rounded-lg border-2 border-dashed border-peri bg-surface px-3 py-2"
                >
                  {sp && (
                    <PetSprite src={sp.sprites.normal} alt="" width={36} height={36} />
                  )}
                  <input
                    name="name"
                    defaultValue={p.name}
                    maxLength={12}
                    className="field8 min-w-0 flex-1 !py-1 text-[12.5px]"
                    aria-label={`${p.name}のなまえ`}
                  />
                  <button className="btn8 px-3 py-1.5 text-[11.5px]">保存</button>
                </ActionForm>
              );
            })}
          </div>
        </Window>
      )}
    </div>
  );
}
