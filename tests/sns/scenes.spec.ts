import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, closeTutorialIfShown } from "../tour/helpers";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { SEED_QUIZZES } from "../../prisma/seed-quizzes";
import { PET_SPECIES } from "../../src/lib/pets/species";
import { BIOME_JA } from "../../src/lib/walk/world";
import {
  SNS_SCENE_IDS,
  WALK_HOURS,
  WEATHER_CODE,
  WEATHER_JA,
  describePlan,
  jstDateKey,
  planDay,
  rngFor,
  type SnsPlan,
  type SnsSceneId,
} from "../../src/lib/sns/plan";

// SNS 投稿用の「今日の1枚」を撮る（docs/sns-bot.md）。
// 言葉で説明せず、遊んでいる画面そのものを見せるのが狙いなので、
//  - スマホの画面そのまま（フルページではなくビューポート）を 3 倍解像度で撮る
//  - 1日1シーン。シーンも中身も src/lib/sns/plan.ts の planDay(seed) で日替わり
//    （seed 既定 = JST の日付。SNS_SEED で任意、SNS_SCENE でシーン固定）
//  - DB に置くもの（仲間・家具…）は scripts/sns/prepare-showcase.ts が同じ planDay で用意済み。
//    ここでは画面側で決まるもの（天気・時間帯・行き先・どの選択肢を押すか…）を再現する
//  - 撮った画像と本文を sns-results/post.json に書き、投稿は scripts/sns/post.ts に任せる
// シーンは「seed + prepare-showcase の状態で必ず成立する」操作だけにする（AIは呼ばない）。

export const OUT_DIR = "sns-results";

const SEED = process.env.SNS_SEED || jstDateKey();
const PLAN = planDay(SEED, process.env.SNS_SCENE);
const rng = (stream: string) => rngFor(SEED, `spec:${stream}`);

type Ctx = { page: Page; context: BrowserContext; plan: SnsPlan };
type Scene = {
  /** 画像に添える一言の候補（短く。説明はしない）。日替わりで1つ選ぶ */
  captions: (plan: SnsPlan) => string[];
  run: (c: Ctx) => Promise<void>;
};

// 画面が落ち着くまで待つ（画像・フォント・入場アニメーション）
async function settle(page: Page, ms = 1200) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(ms);
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await closeTutorialIfShown(page);
}

/** 要素が画面の上のほうに来るようスクロールする（固定ヘッダぶんの余白つき） */
async function scrollToTop(target: Locator, margin = 72) {
  await target.first().evaluate((el, m) => {
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - m, behavior: "instant" });
  }, margin);
}

/** 四択の選択肢のどれかを押す（日替わり。正解の日も不正解の日もある） */
async function answerSomething(page: Page, stream: string) {
  const choices = page.locator("button.w-full");
  await expect(choices.first()).toBeVisible();
  const n = await choices.count();
  await choices.nth(rng(stream).int(0, Math.max(0, Math.min(n, 4) - 1))).click();
  await expect(page.getByText(/◎ 正解！|✕ 不正解/)).toBeVisible();
}

// 3問以上ある topic（腕試しで「10問セット」の見た目が成立する）
const QUIZ_TOPICS = [...new Set(SEED_QUIZZES.map((q) => q.topic))].filter(
  (t) => SEED_QUIZZES.filter((q) => q.topic === t).length >= 3
);

const SCENES: Record<SnsSceneId, Scene> = {
  "quiz-play": {
    captions: () => ["腕試し中。", "スキマ時間に腕試し。", "これ、わかる？"],
    run: async ({ page }) => {
      const topic = rng("quiz:topic").pick(QUIZ_TOPICS);
      await open(page, `/quiz/play?topic=${encodeURIComponent(topic)}`);
      await expect(page.getByRole("heading", { name: "腕試し" })).toBeVisible();
      await settle(page, 500);
      await answerSomething(page, "quiz:choice");
      await settle(page, 600);
    },
  },

  walk: {
    captions: (p) => [
      `${BIOME_JA[p.walk.biome]}まで おさんぽ。`,
      "うちの子とおさんぽ。",
      `${WEATHER_JA[p.walk.weather]}の日の おさんぽ。`,
    ],
    run: async ({ page, context, plan }) => {
      // 時間帯: ブラウザの時計だけを今日のその時刻に止める（タイマーは動くのでアニメは止まらない）
      const now = new Date();
      const jst = new Date(now.getTime() + 9 * 3600_000);
      const at = Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate(), WALK_HOURS[plan.walk.time] - 9, rng("walk:min").int(0, 50));
      await page.clock.setFixedTime(new Date(at));
      // 天気: 位置情報を許可し、Open-Meteo の応答をきょうの天気に差し替える（外部には出ない）
      await context.grantPermissions(["geolocation"]);
      await context.setGeolocation({ latitude: 35.68, longitude: 139.76 });
      await page.route("https://api.open-meteo.com/**", (route) =>
        route.fulfill({
          json: { current: { weather_code: WEATHER_CODE[plan.walk.weather], temperature_2m: rng("walk:temp").int(4, 31) } },
        })
      );
      await open(page, `/walk?biome=${plan.walk.biome}`);
      await expect(page.getByRole("heading", { name: /WALK/ })).toBeVisible();
      // 仲間が歩いてひとこと話すまで（つぶやきは数秒おき）。何秒で撮るかも日替わり
      await settle(page, rng("walk:wait").int(2500, 6000));
    },
  },

  dungeon: {
    captions: () => ["きょうも地下へ。", "ダンジョン、潜行中。", "この先に なにかいる。"],
    run: async ({ page }) => {
      await open(page, "/dungeon");
      await expect(page.getByRole("heading", { name: "ダンジョン" })).toBeVisible();
      await page.getByRole("button", { name: /潜る/ }).click();
      await expect(page.getByText(/地下\d+階/).first()).toBeVisible();
      // メッセージ送り→探索に戻るまで（tests/tour/tour.spec.ts の dungeon と同じ手順）。
      // 結果を読んでいる間（EVENT）も十字ボタンは出ているので、探索中かは data-phase で見る
      const up = page.locator('[data-phase="EXPLORE"]').getByRole("button", { name: "上へ" });
      const log = page.locator("div.max-h-\\[150px\\]");
      for (let i = 0; i < 8 && !(await up.isVisible()); i++) {
        await log.click();
        await page.waitForTimeout(300);
      }
      const stage = page.locator("[data-stage-scene]");
      await expect(stage).toBeVisible();
      // 見下ろしの舞台で、見えている所を何回かタップして歩く。どこへ歩くか・回すかは日替わり。
      // 途中で出来事（戦闘・宝箱）に出会ったらそこで撮る
      const r = rng("dungeon:steps");
      const taps = r.int(1, 3);
      for (let i = 0; i < taps && (await up.isVisible()); i++) {
        await scrollToTop(stage, 150);
        const t = await dungeonCell(page, r.next());
        if (!t) break;
        await page.mouse.click(t.x, t.y);
        await page.waitForTimeout(1800);
      }
      if ((await up.isVisible()) && r.chance(0.4)) {
        await page.getByRole("button", { name: r.chance(0.5) ? "右に回す" : "左に回す" }).click();
        await page.waitForTimeout(600);
      }
      // イベントが起きていれば、文章を少し送った状態で撮る
      if (!(await up.isVisible())) {
        for (let i = 0; i < r.int(0, 2); i++) {
          await log.click().catch(() => {});
          await page.waitForTimeout(500);
        }
      }
      // ステータス（階層・HP）から舞台までが1画面に収まる位置へ
      await scrollToTop(stage, 150);
      await settle(page, 900);
    },
  },

  visitor: {
    captions: (p) => {
      const name = PET_SPECIES.find((s) => s.id === p.visitorSpeciesId)?.name ?? "だれか";
      return [`${name}が あそびにきた。`, "マイホームに おきゃくさん。", `きょうのおきゃくさんは ${name}。`];
    },
    run: async ({ page, plan }) => {
      const species = PET_SPECIES.find((s) => s.id === plan.visitorSpeciesId);
      if (!species) throw new Error("visitor シーンなのに来訪キャラがいない（prepare-showcase を確認）");
      await open(page, "/home");
      await expect(page.getByRole("heading", { name: "マイホーム" })).toBeVisible();
      const knock = page.getByRole("button", { name: `${species.name}が遊びに来ています。話しかける` });
      await expect(knock).toBeVisible();
      // 話しかけて会話ウィンドウを出す（隅で待っている姿は部屋に被って絵にならない）
      await knock.click();
      await expect(page.getByText(`VISITOR.sys — ${species.name}`)).toBeVisible();
      await settle(page, 1200);
    },
  },

  myhome: {
    captions: () => ["マイホーム、もようがえ中。", "戦利品をかざる。", "うちの部屋。"],
    run: async ({ page }) => {
      await open(page, "/home");
      await expect(page.getByRole("heading", { name: "マイホーム" })).toBeVisible();
      await settle(page, 800);
      // 机（DESKTOP.sav）から撮る日と、家具の並ぶリビング（LIVING.sav）から撮る日
      if (rng("myhome:living").chance(0.5)) {
        await scrollToTop(page.getByText("LIVING ROOM"), 150).catch(() => {});
      }
      await settle(page, 1200);
    },
  },

  genba: {
    captions: () => ["きょうの案件。", "どの現場にしよう。", "案件、入りました。"],
    run: async ({ page }) => {
      await open(page, "/genba");
      await settle(page, 1200);
    },
  },

  "quiz-daily": {
    captions: () => ["今日の一問。", "1日1問だけ。", "きょうの一問、解けた？"],
    run: async ({ page }) => {
      await open(page, "/quiz/daily");
      await expect(page.getByRole("heading", { name: "今日の一問" })).toBeVisible();
      await settle(page, 500);
      await answerSomething(page, "daily:choice");
      await settle(page, 600);
    },
  },

  shop: {
    captions: () => ["おかいもの。", "ENで家具をそろえる。", "きょうのたな。"],
    run: async ({ page }) => {
      await open(page, "/shop");
      await expect(page.getByRole("heading", { name: /SHOP/ })).toBeVisible();
      // 先頭（所持ENと最初の棚）を撮る。中身は日替わりのたな・買った家具・所持ENで日によって変わる
      await settle(page, 1500);
    },
  },

  home: {
    captions: () => ["きょうのステータス。", "今日もログイン。", "コツコツ育つ。"],
    run: async ({ page }) => {
      await open(page, "/");
      await settle(page, 1500);
    },
  },
};

// 本文の末尾（ハッシュタグ・URL）。添付画像の投稿に合わせて説明文は付けない。
// URL の utm_source=x で「X からの流入」を Vercel Analytics で見分ける（docs/analytics.md 3.）
const TAIL = process.env.SNS_TAIL || "#engineer\nhttps://engineer-navigator.jp/?utm_source=x";

test("今日の1枚を撮る", async ({ page, context, loginAs }) => {
  // 全シーンに撮り方があること（plan.ts にシーンを足して、ここを忘れたら気づけるように）
  for (const id of SNS_SCENE_IDS) expect(SCENES[id], `scenes.spec.ts に ${id} の撮り方がない`).toBeTruthy();

  const scene = SCENES[PLAN.scene];
  test.info().annotations.push({ type: "scene", description: `${PLAN.scene} (seed=${SEED})` });
  await loginAs("engineer");
  // 右下の TIPS トーストが写らないよう「今日はもう出した」状態にしておく（src/components/tips-toast.tsx）
  await page.addInitScript(() => {
    try {
      localStorage.setItem(
        "en_tips",
        JSON.stringify({ day: new Date().toISOString().slice(0, 10), count: 99, seen: [] })
      );
    } catch {
      /* noop */
    }
  });
  await scene.run({ page, context, plan: PLAN });

  mkdirSync(OUT_DIR, { recursive: true });
  const file = `${OUT_DIR}/${PLAN.scene}.png`;
  await page.screenshot({ path: file, fullPage: false });
  await test.info().attach("sns-screenshot", { path: file, contentType: "image/png" });

  const caption = rng("caption").pick(scene.captions(PLAN));
  const text = `${caption}\n\n${TAIL}`;
  writeFileSync(
    `${OUT_DIR}/post.json`,
    JSON.stringify(
      { scene: PLAN.scene, seed: SEED, caption, text, file, details: describePlan(PLAN), takenAt: new Date().toISOString() },
      null,
      2
    )
  );
});

/**
 * 見下ろしのダンジョンで、画面に見えている行き先を 1 つ選ぶ（k は 0〜1 の乱数）。見えている出来事と、2 マス以上先の床から。
 * マスの画面の位置は dungeon-stage.tsx が window.__dgn に出している（tests/e2e/smoke.spec.ts と同じ）
 */
async function dungeonCell(page: Page, k: number): Promise<{ x: number; y: number } | null> {
  return page.evaluate((k) => {
    type G = {
      at: [number, number];
      seen: string[];
      cells: string[];
      objects: { x: number; y: number; kind: string }[];
      screenOf: (x: number, y: number) => { x: number; y: number } | null;
    };
    const g = (window as unknown as { __dgn?: G }).__dgn;
    const el = document.querySelector("[data-stage-scene]");
    const cv = el?.getBoundingClientRect();
    if (!g || !el || !cv) return null;
    const seen = new Set(g.seen);
    const inView = (x: number, y: number) => {
      const s = g.screenOf(x, y);
      if (!s) return null;
      const px = cv.left + s.x,
        py = cv.top + s.y;
      // 右上のボタン・左上の地図・舞台に重なる別の物（固定の見出しなど）にかからない所
      const hit = document.elementFromPoint(px, py);
      const ok = !!hit && el.contains(hit) && px > cv.left + 12 && px < cv.right - 12 && py > cv.top + 60 && py < cv.bottom - 12;
      return ok ? { x: px, y: py } : null;
    };
    const out: { x: number; y: number }[] = [];
    g.cells.forEach((row, y) =>
      [...row].forEach((c, x) => {
        if (c !== "." || !seen.has(`${x},${y}`)) return;
        const event = g.objects.some((o) => o.x === x && o.y === y && o.kind !== "OPENED");
        if (!event && Math.abs(x - g.at[0]) + Math.abs(y - g.at[1]) < 2) return;
        const p = inView(x, y);
        if (p) out.push(p);
      }),
    );
    return out.length ? out[Math.floor(k * out.length)] : null;
  }, k);
}
