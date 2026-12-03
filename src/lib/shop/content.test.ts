import { describe, expect, it } from "vitest";
import {
  collectionSeries,
  expansionBlockReason,
  expansionItems,
  expansionLevel,
  isExpansionItem,
  RARE_CYCLE_DAYS,
  SHELF_GRACE_MINUTES,
  SHELF_SIZE,
  SHOP_ITEMS,
  canBuyOnDay,
  dailyShelf,
  dailyStock,
  rareItems,
  rareOfDay,
  seriesById,
  shiftDay,
  shopDayKey,
  shopItemById,
} from "./content";

describe("拡張キットのマスタ", () => {
  it("I→II の2段が expand 順で定義されている", () => {
    expect(expansionItems().map((i) => i.expand)).toEqual([1, 2]);
  });

  it("isExpansionItem はキットだけ true（家具は false）", () => {
    expect(isExpansionItem("living-expand-1")).toBe(true);
    expect(isExpansionItem("sofa")).toBe(false);
    expect(isExpansionItem("unknown")).toBe(false);
  });

  it("コレクション対象シリーズに kakuchou は含まれない", () => {
    expect(collectionSeries().some((s) => s.id === "kakuchou")).toBe(false);
  });
});

describe("expansionLevel", () => {
  it("未所持なら 0、Iで1、I+IIで2", () => {
    expect(expansionLevel(new Set())).toBe(0);
    expect(expansionLevel(new Set(["living-expand-1"]))).toBe(1);
    expect(expansionLevel(new Set(["living-expand-1", "living-expand-2"]))).toBe(2);
  });

  it("連番所持のみカウント（IIだけ持っていても 0）", () => {
    expect(expansionLevel(new Set(["living-expand-2"]))).toBe(0);
  });

  it("家具の所持はレベルに影響しない", () => {
    expect(expansionLevel(new Set(["sofa", "rug", "living-expand-1"]))).toBe(1);
  });
});

describe("expansionBlockReason", () => {
  const kit1 = shopItemById("living-expand-1")!;
  const kit2 = shopItemById("living-expand-2")!;

  it("キットIIはキットI未所持だとブロックされる", () => {
    expect(expansionBlockReason(kit2, new Set())).toContain(kit1.name);
    expect(expansionBlockReason(kit2, new Set(["living-expand-1"]))).toBeNull();
  });

  it("キットIと家具はいつでも買える（理由なし）", () => {
    expect(expansionBlockReason(kit1, new Set())).toBeNull();
    expect(expansionBlockReason(shopItemById("sofa")!, new Set())).toBeNull();
  });
});

describe("dailyStock と拡張キット", () => {
  it("常設シリーズなので どの日でも在庫に含まれる", () => {
    for (const date of ["2026-09-01", "2026-09-08", "2027-01-04"]) {
      const stock = dailyStock(date);
      expect(stock.has("living-expand-1")).toBe(true);
      expect(stock.has("living-expand-2")).toBe(true);
    }
  });
});

/** 1年分の日付 */
const YEAR = Array.from({ length: 365 }, (_, i) => shiftDay("2026-12-01", i));

describe("きょうのたな（日替わり）", () => {
  it("同じ日は何度呼んでも同じ並び（決定的）", () => {
    for (const d of YEAR.slice(0, 30)) expect(dailyShelf(d)).toEqual(dailyShelf(d));
  });

  it("毎日 SHELF_SIZE（5）枠・重複なし・すべて日替わりシリーズの品", () => {
    expect(SHELF_SIZE).toBe(5);
    for (const d of YEAR) {
      const shelf = dailyShelf(d);
      expect(shelf, d).toHaveLength(SHELF_SIZE);
      expect(new Set(shelf.map((s) => s.id)).size, d).toBe(SHELF_SIZE);
      for (const s of shelf) expect(seriesById(shopItemById(s.id)!.series)?.rotating, s.id).toBe(true);
    }
  });

  it("1シリーズから並ぶのは1日2品まで", () => {
    for (const d of YEAR) {
      const per = new Map<string, number>();
      for (const s of dailyShelf(d).filter((s) => s.kind === "item")) {
        const sid = shopItemById(s.id)!.series;
        per.set(sid, (per.get(sid) ?? 0) + 1);
      }
      for (const n of per.values()) expect(n, d).toBeLessThanOrEqual(2);
    }
  });

  it("毎日 並びが変わり、1年でどの品も並ぶ", () => {
    for (let i = 1; i < YEAR.length; i++) {
      const a = dailyShelf(YEAR[i - 1]).map((s) => s.id).join();
      expect(dailyShelf(YEAR[i]).map((s) => s.id).join(), YEAR[i]).not.toBe(a);
    }
    const seen = new Set(YEAR.flatMap((d) => dailyShelf(d).map((s) => s.id)));
    for (const i of SHOP_ITEMS.filter((i) => seriesById(i.series)?.rotating)) expect(seen.has(i.id), i.id).toBe(true);
  });

  it("定番シリーズ（はじめて・くつろぎ・拡張）はたなに並ばず、毎日買える", () => {
    for (const d of YEAR.slice(0, 30)) {
      const stock = dailyStock(d);
      for (const i of SHOP_ITEMS.filter((i) => !seriesById(i.series)?.rotating)) expect(stock.has(i.id), i.id).toBe(true);
      expect(dailyShelf(d).some((s) => !seriesById(shopItemById(s.id)!.series)?.rotating)).toBe(false);
    }
  });

  it("たなに無い日替わりの品は、その日の在庫に入らない", () => {
    const d = "2026-12-03";
    const onShelf = new Set(dailyShelf(d).map((s) => s.id));
    const off = SHOP_ITEMS.filter((i) => seriesById(i.series)?.rotating && !onShelf.has(i.id));
    expect(off.length).toBeGreaterThan(0);
    for (const i of off) expect(dailyStock(d).has(i.id), i.id).toBe(false);
  });
});

describe("レア", () => {
  it("RARE_CYCLE_DAYS 日の区切りごとにちょうど1日（1年で 365/4 前後）", () => {
    const days = YEAR.filter((d) => rareOfDay(d));
    expect(Math.abs(days.length - 365 / RARE_CYCLE_DAYS)).toBeLessThanOrEqual(1);
  });

  it("2日続けてレアの日にならず、間は最大でも 2×周期−2 日", () => {
    const idx = YEAR.map((d, i) => (rareOfDay(d) ? i : -1)).filter((i) => i >= 0);
    for (let k = 1; k < idx.length; k++) {
      expect(idx[k] - idx[k - 1]).toBeGreaterThanOrEqual(2);
      expect(idx[k] - idx[k - 1]).toBeLessThanOrEqual(2 * RARE_CYCLE_DAYS - 2);
    }
  });

  it("レアの日はたなの1枠がレア品、ほかの日はレアが並ばない", () => {
    const rareIds = new Set(rareItems().map((i) => i.id));
    for (const d of YEAR) {
      const shelf = dailyShelf(d);
      const rare = rareOfDay(d);
      const rareSlots = shelf.filter((s) => s.kind === "rare");
      if (rare) {
        expect(rareSlots, d).toEqual([{ kind: "rare", id: rare }]);
        expect(rareIds.has(rare)).toBe(true);
      } else {
        expect(rareSlots, d).toEqual([]);
      }
      expect(shelf.filter((s) => s.kind === "item").every((s) => !rareIds.has(s.id)), d).toBe(true);
    }
  });

  it("レア品は巡回してどれも出る（数が偏らない）", () => {
    const count = new Map<string, number>();
    for (const d of YEAR) {
      const r = rareOfDay(d);
      if (r) count.set(r, (count.get(r) ?? 0) + 1);
    }
    const n = [...count.values()];
    expect(count.size).toBe(rareItems().length);
    // 1巡（レアの数の区切り）ごとに全品1度ずつ。1年の両端は巡の途中なので 2 までの差を許す
    expect(Math.max(...n) - Math.min(...n)).toBeLessThanOrEqual(2);
  });
});

describe("shopDayKey（日本時間の日付）", () => {
  it("UTC 15:00 で日付が変わる", () => {
    expect(shopDayKey(new Date("2026-12-03T14:59:59Z"))).toBe("2026-12-03");
    expect(shopDayKey(new Date("2026-12-03T15:00:00Z"))).toBe("2026-12-04");
  });
});

describe("canBuyOnDay（サーバー側の在庫チェック）", () => {
  const day = "2026-12-03";
  const next = shiftDay(day, 1);
  // JST 0:00 = 前日 UTC 15:00
  const jstMidnight = new Date(`${day}T15:00:00Z`);
  const at = (minutes: number) => new Date(jstMidnight.getTime() + minutes * 60_000);
  const onlyToday = dailyShelf(day).map((s) => s.id).find((id) => !dailyStock(next).has(id))!;
  const offBoth = SHOP_ITEMS.find(
    (i) => seriesById(i.series)?.rotating && !dailyStock(day).has(i.id) && !dailyStock(next).has(i.id)
  )!.id;

  it("その日のたなの品と定番は買える。たなに無い品は買えない", () => {
    const noon = new Date(`${day}T03:00:00Z`);
    expect(canBuyOnDay(onlyToday, day, noon)).toBe(true);
    expect(canBuyOnDay("sofa", undefined, noon)).toBe(true);
    expect(canBuyOnDay(offBoth, day, noon)).toBe(false);
    expect(canBuyOnDay(offBoth, undefined, noon)).toBe(false);
  });

  it("日付をまたいでも、前の日のたなを開いていれば猶予のあいだは買える", () => {
    expect(onlyToday).toBeDefined();
    expect(canBuyOnDay(onlyToday, day, at(1))).toBe(true);
    expect(canBuyOnDay(onlyToday, day, at(SHELF_GRACE_MINUTES - 1))).toBe(true);
  });

  it("猶予を過ぎたら・画面の日付が無い/古いなら、前の日の品は買えない", () => {
    expect(canBuyOnDay(onlyToday, day, at(SHELF_GRACE_MINUTES))).toBe(false);
    expect(canBuyOnDay(onlyToday, undefined, at(1))).toBe(false);
    expect(canBuyOnDay(onlyToday, shiftDay(day, -1), at(1))).toBe(false);
  });

  it("画面の日付を偽っても、前の日より前や先の日のたなは買えない", () => {
    const future = shiftDay(day, 5);
    const futureOnly = dailyShelf(future).map((s) => s.id).find((id) => !dailyStock(day).has(id))!;
    expect(canBuyOnDay(futureOnly, future, new Date(`${day}T03:00:00Z`))).toBe(false);
  });
});

describe("商品のドット絵", () => {
  it("どれも 12×12", () => {
    for (const i of SHOP_ITEMS) {
      expect(i.sprite, i.id).toHaveLength(12);
      for (const row of i.sprite) expect(row, i.id).toHaveLength(12);
    }
  });
});
