// 見下ろし 3D のダンジョン（/dungeon）の撮影・録画・重さの計測。docs/design/dungeon-3d-plan.md の確認用。
// 開発 DB に触らないよう、E2E と同じ作りの別 DB で立てた dev サーバーに向ける:
//   E2E_DATABASE_URL=postgresql://navi:navi@localhost:5433/engineer_navigator_dgn3d_e2e npx tsx tests/e2e/prepare-db.ts
//   DATABASE_URL=<同じ> DEV_LOGIN_ENABLED=true NEXT_DIST_DIR=.next-e2e ANTHROPIC_API_KEY= npx next dev -p 3123
//   OUT=<出力先> npx tsx scripts/dungeon-3d-capture.ts [shots|perf]
// 潜行はその DB の中で 1 回使う（進行中の潜行があればその続きから）。

import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.BASE ?? "http://localhost:3123";
const OUT = process.env.OUT ?? "tmp/dungeon-3d";
mkdirSync(OUT, { recursive: true });

type Kind = "pc" | "sp";
const VIEW = {
  pc: { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 },
  sp: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
} as const;

async function open(browser: Browser, kind: Kind, video = false): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({
    ...VIEW[kind],
    ...(video ? { recordVideo: { dir: join(OUT, "_video"), size: VIEW[kind].viewport } } : {}),
  });
  await ctx.addCookies([{ name: "dev-user", value: "engineer@sysnavi.co.jp", url: BASE }]);
  // tsx（esbuild）が page.evaluate に渡す関数の中に __name(...) を差し込むので、ページ側に何もしない __name を置く
  await ctx.addInitScript("window.__name = (f) => f;");
  await ctx.addInitScript(() => {
    // TIPS のトースト（右下）が十字ボタンにかぶらないよう、きょうはもう出したことにする
    localStorage.setItem("en_tips", JSON.stringify({ day: new Date().toISOString().slice(0, 10), count: 99, seen: [] }));
    // 1 コマの仕事の時間（requestAnimationFrame の中で使った時間）を測る
    const w = window as unknown as { __perf: number[] };
    w.__perf = [];
    const orig = window.requestAnimationFrame.bind(window);
    let frame = -1,
      work = 0;
    window.requestAnimationFrame = (cb) =>
      orig((t) => {
        if (t !== frame) {
          if (frame >= 0) w.__perf.push(work);
          frame = t;
          work = 0;
        }
        const s0 = performance.now();
        cb(t);
        work += performance.now() - s0;
      });
  });
  const page = await ctx.newPage();
  return { ctx, page };
}

async function closeWithVideo(ctx: BrowserContext, page: Page, name: string) {
  const v = page.video();
  await ctx.close();
  if (v) renameSync(await v.path(), join(OUT, `${name}.webm`));
}

async function closeGuide(page: Page) {
  const dialog = page.getByRole("dialog", { name: "はじめかたガイド" });
  try {
    await dialog.waitFor({ state: "visible", timeout: 3000 });
    await dialog.getByRole("button", { name: /閉じる|スキップ/ }).first().click();
    await dialog.waitFor({ state: "hidden" });
  } catch {
    // 出ていなければ何もしない
  }
}

const logBox = (page: Page) => page.locator("div.max-h-\\[150px\\]");

/** 探索に戻るまで、文字送り・つぎへ・問い（いちばん上の答え）を進める */
async function toExplore(page: Page, max = 40) {
  const up = page.getByRole("button", { name: "上へ" });
  for (let i = 0; i < max; i++) {
    if (await up.isVisible()) return true;
    const next = page.getByRole("button", { name: "▶ つぎへ" });
    const choice = page.locator("button.text-left:not([disabled])").first();
    if (await choice.isVisible()) await choice.click();
    else if (await next.isVisible()) await next.click();
    else if (await page.getByRole("button", { name: "とじる" }).isVisible()) return false;
    else if (await logBox(page).isVisible()) await logBox(page).click();
    else await page.waitForTimeout(700); // 問いの切り替わり中など、押せる物が無い間は待つ
    await page.waitForTimeout(500);
  }
  return up.isVisible();
}

/** 潜る（続きがあれば続きから）→ 探索に入るまで */
async function startDive(page: Page) {
  await page.goto(`${BASE}/dungeon`);
  await closeGuide(page);
  const dive = page.getByRole("button", { name: /潜る/ });
  const stage = page.locator("[data-stage-scene]");
  await dive.or(stage).first().waitFor();
  if (await dive.isVisible()) await dive.click();
  await stage.waitFor();
  await toExplore(page);
  await stage.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
}

/** 見えている行き先の画面の位置（events = 出来事を先に／floor = 何も無い床だけ／explore = 階段か、まだ見ていない所の手前） */
async function target(page: Page, mode: "events" | "floor" | "explore") {
  return page.evaluate((mode) => {
    type G = {
      at: [number, number];
      seen: string[];
      cells: string[];
      objects: { x: number; y: number; kind: string }[];
      screenOf: (x: number, y: number) => { x: number; y: number } | null;
    };
    const g = (window as unknown as { __dgn?: G }).__dgn;
    const cv = document.querySelector("[data-stage-scene]")?.getBoundingClientRect();
    if (!g || !cv) return null;
    const seen = new Set(g.seen);
    const ev = new Set(g.objects.filter((o) => o.kind !== "OPENED").map((o) => `${o.x},${o.y}`));
    const inView = (x: number, y: number) => {
      const s = g.screenOf(x, y);
      if (!s) return null;
      const px = cv.left + s.x,
        py = cv.top + s.y;
      return px > cv.left + 12 && px < cv.right - 12 && py > cv.top + 60 && py < cv.bottom - 12 ? { x: px, y: py } : null;
    };
    if (mode === "explore") {
      const st = g.objects.find((o) => o.kind === "STAIRS" && seen.has(`${o.x},${o.y}`));
      const sp = st && inView(st.x, st.y);
      if (sp) return sp;
      // まだ見ていないマスの隣の床（近い順）
      let best: { x: number; y: number } | null = null,
        near = Infinity;
      g.cells.forEach((row, y) =>
        [...row].forEach((c, x) => {
          const k = `${x},${y}`;
          if (c !== "." || !seen.has(k) || (x === g.at[0] && y === g.at[1])) return;
          const frontier = [
            [0, -1],
            [1, 0],
            [0, 1],
            [-1, 0],
          ].some(([dx, dy]) => g.cells[y + dy]?.[x + dx] === "." && !seen.has(`${x + dx},${y + dy}`));
          if (!frontier) return;
          const d = Math.abs(x - g.at[0]) + Math.abs(y - g.at[1]);
          const p = d < near ? inView(x, y) : null;
          if (p) [best, near] = [p, d];
        }),
      );
      if (best) return best;
    }
    if (mode === "events")
      for (const k of ev) {
        const [x, y] = k.split(",").map(Number);
        if (!seen.has(k) || (x === g.at[0] && y === g.at[1])) continue;
        const p = inView(x, y);
        if (p) return p;
      }
    let best: { x: number; y: number } | null = null,
      far = 0;
    g.cells.forEach((row, y) =>
      [...row].forEach((c, x) => {
        const k = `${x},${y}`;
        if (c !== "." || !seen.has(k) || ev.has(k)) return;
        const d = Math.abs(x - g.at[0]) + Math.abs(y - g.at[1]);
        const p = d > far ? inView(x, y) : null;
        if (p) [best, far] = [p, d];
      }),
    );
    return best;
  }, mode);
}

async function tap(page: Page, kind: Kind, p: { x: number; y: number }) {
  if (kind === "sp") await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

// ---------------------------------------------------------------------------
// 撮影: はじめ → タップで歩く → 回す → 出来事（宝箱・戦闘）→ 十字ボタン
// ---------------------------------------------------------------------------
async function shots(browser: Browser, kind: Kind) {
  const { ctx, page } = await open(browser, kind, true);
  await startDive(page);
  await page.screenshot({ path: join(OUT, `dungeon-3d-${kind}.png`) });
  let battle = false;
  for (let i = 0; i < 8; i++) {
    const t = await target(page, i % 2 ? "events" : "floor");
    if (!t) break;
    await tap(page, kind, t);
    await page.waitForTimeout(1800);
    if (i === 1) {
      await page.getByRole("button", { name: "右に回す" }).click();
      await page.waitForTimeout(700);
      await page.screenshot({ path: join(OUT, `dungeon-3d-${kind}-turn.png`) });
    }
    if (await page.getByRole("button", { name: /パス/ }).isVisible()) {
      await page.waitForTimeout(800);
      await page.screenshot({ path: join(OUT, `dungeon-3d-${kind}-battle.png`) });
      battle = true;
    }
    if (!(await toExplore(page))) break;
    if (battle) break;
  }
  for (const label of ["上へ", "右へ", "下へ", "左へ"]) {
    if (!(await page.getByRole("button", { name: label }).isVisible())) break;
    await page.getByRole("button", { name: label }).click();
    await page.waitForTimeout(900);
    await toExplore(page, 10);
  }
  await page.screenshot({ path: join(OUT, `dungeon-3d-${kind}-end.png`) });
  await closeWithVideo(ctx, page, `dungeon-3d-${kind}`);
}

// ---------------------------------------------------------------------------
// 重さ: CPU を遅くして（古いスマホの見立て）、止まっている・歩く・回すの 1 コマの仕事を測る
// ---------------------------------------------------------------------------
async function perf(browser: Browser) {
  const rows: string[] = [];
  const stat = (xs: number[]) => {
    const v = xs.slice().sort((a, b) => a - b);
    if (!v.length) return "-";
    const avg = v.reduce((a, b) => a + b, 0) / v.length;
    return `${avg.toFixed(1)} / ${v[Math.floor(v.length * 0.95)].toFixed(1)} / ${v[v.length - 1].toFixed(1)}`;
  };
  const take = (page: Page) =>
    page.evaluate(() => {
      const w = window as unknown as { __perf: number[] };
      const out = w.__perf.slice();
      w.__perf.length = 0;
      return out;
    });
  for (const kind of ["pc", "sp"] as Kind[])
    for (const rate of [1, 4, 6]) {
      const { ctx, page } = await open(browser, kind);
      await startDive(page);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
      // 開いてすぐ（先に焼く仕事が終わる前）に回したときと、手が空いたあとに回したとき。▶ の click の中で描き直しまで同期に走る
      await page.reload();
      await page.locator("[data-stage-scene]").waitFor();
      await page.locator("[data-stage-scene]").scrollIntoViewIfNeeded();
      await page.waitForTimeout(2500 * rate);
      await take(page);
      await page.waitForTimeout(2000);
      const idle = await take(page);
      const turnMs = await page.evaluate(async () => {
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="右に回す"]')!;
        const out: number[] = [];
        for (let i = 0; i < 4; i++) {
          const t0 = performance.now();
          btn.click();
          out.push(performance.now() - t0);
          await new Promise((r) => setTimeout(r, 200));
        }
        return out;
      });
      await take(page);
      await cdp.send("Performance.enable");
      const busy = async () =>
        ((await cdp.send("Performance.getMetrics")) as { metrics: { name: string; value: number }[] }).metrics.find(
          (m) => m.name === "TaskDuration",
        )!.value;
      // 歩く: 何も無い床を 3 回タップ（1 回で数マス）
      const b0 = await busy(),
        w0 = Date.now();
      for (let i = 0; i < 3; i++) {
        const t = await target(page, "floor");
        if (!t) break;
        await tap(page, kind, t);
        await page.waitForTimeout(1500 * Math.min(rate, 2));
        if (!(await toExplore(page, 20))) break;
      }
      const walking = await take(page);
      const busyPct = (((await busy()) - b0) * 1000 * 100) / (Date.now() - w0);
      const avgMax = (xs: number[]) => `${(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(0)} / ${Math.max(...xs).toFixed(0)}`;
      rows.push(`| ${kind} | ×${rate} | ${stat(idle)} | ${stat(walking)} | ${avgMax(turnMs)} | ${busyPct.toFixed(0)}% |`);
      await ctx.close();
    }
  console.log(
    [
      "1 コマの仕事の時間（ms。平均 / 95% / 最大）。予算は 16.7ms（60fps）。回す 1 回は ▶ を押してから描き終わるまで（ms。平均 / 最大。4 回とも初めての向き）",
      "",
      "| 画面 | CPU | 止まっている | 歩いている | 回す | 歩く間のメインスレッド使用率 |",
      "|---|---|---|---|---|---|",
      ...rows,
    ].join("\n"),
  );
}

// ---------------------------------------------------------------------------
// 降りる: 階段まで探して、降りる（階段へ寄りながら暗転 → 次の階が丸く明ける）
// ---------------------------------------------------------------------------
async function descend(browser: Browser, kind: Kind) {
  const { ctx, page } = await open(browser, kind, true);
  await startDive(page);
  const down = page.getByRole("button", { name: /降りる/ });
  for (let i = 0; i < 40 && !(await down.isVisible()); i++) {
    const t = (await target(page, "explore")) ?? (await target(page, "floor"));
    if (t) await tap(page, kind, t);
    await page.waitForTimeout(1500);
    if (await page.getByRole("button", { name: /パス/ }).isVisible()) {
      await page.screenshot({ path: join(OUT, `dungeon-3d-${kind}-battle.png`) });
    }
    if (await down.isVisible()) break;
    if (!(await toExplore(page))) {
      await page.screenshot({ path: join(OUT, `dungeon-3d-${kind}-stuck.png`) });
      break;
    }
  }
  if (await down.isVisible()) {
    await page.screenshot({ path: join(OUT, `dungeon-3d-${kind}-stairs.png`) });
    await down.click();
    await page.waitForTimeout(450);
    await page.screenshot({ path: join(OUT, `dungeon-3d-${kind}-descend.png`) });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(OUT, `dungeon-3d-${kind}-floor2.png`) });
  }
  await closeWithVideo(ctx, page, `dungeon-3d-${kind}-descend`);
}

// ---------------------------------------------------------------------------
// 演出: 宝箱・影に向かって歩き、着いた前後を舞台だけ連写する（fx/<回>-<コマ>.png）。影 → 正体・箱がガタつく → 開くの確認用
// ---------------------------------------------------------------------------
async function fx(browser: Browser, kind: Kind) {
  const { ctx, page } = await open(browser, kind, true);
  await startDive(page);
  const dir = join(OUT, "fx");
  mkdirSync(dir, { recursive: true });
  const stage = page.locator("[data-stage-scene]");
  const want = new Set((process.env.FX ?? "TREASURE,ENCOUNTER,BOSS").split(","));
  for (let i = 0; i < Number(process.env.FX_TRIES ?? 12) && want.size; i++) {
    const t = await page.evaluate((kinds) => {
      type G = {
        at: [number, number];
        seen: string[];
        objects: { x: number; y: number; kind: string }[];
        screenOf: (x: number, y: number) => { x: number; y: number } | null;
      };
      const g = (window as unknown as { __dgn?: G }).__dgn;
      const cv = document.querySelector("[data-stage-scene]")?.getBoundingClientRect();
      if (!g || !cv) return null;
      const o = g.objects
        .filter((o) => kinds.includes(o.kind) && g.seen.includes(`${o.x},${o.y}`))
        .sort((a, b) => Math.abs(a.x - g.at[0]) + Math.abs(a.y - g.at[1]) - (Math.abs(b.x - g.at[0]) + Math.abs(b.y - g.at[1])))[0];
      const s = o && g.screenOf(o.x, o.y);
      if (!o || !s) return null;
      const x = cv.left + s.x,
        y = cv.top + s.y - 4;
      // 画面の外（舞台の外・上のボタンの所）は狙わない
      return x > cv.left + 12 && x < cv.right - 12 && y > cv.top + 60 && y < cv.bottom - 12 ? { x, y, kind: o.kind } : null;
    }, [...want]);
    if (!t) {
      const f = (await target(page, "explore")) ?? (await target(page, "floor"));
      if (!f) break;
      await tap(page, kind, f);
      if (want.has("TRAP")) {
        // 罠は見えないので、歩くたびに撮って、踏んでいた回だけ残す
        const shots: Buffer[] = [];
        for (let k = 0; k < 20; k++) {
          shots.push(await stage.screenshot());
          await page.waitForTimeout(60);
        }
        if (await page.getByText("いやな よかん").isVisible()) {
          want.delete("TRAP");
          shots.forEach((b, k) => writeFileSync(join(dir, `${kind}-TRAP-${String(k).padStart(2, "0")}.png`), b));
        }
      } else await page.waitForTimeout(1500);
      // 階段に着いたら降りて、次の階で探す
      const down = page.getByRole("button", { name: /降りる/ });
      if (await down.isVisible()) {
        await down.click();
        await page.waitForTimeout(3500);
      }
      if (!(await toExplore(page))) break;
      continue;
    }
    want.delete(t.kind);
    await tap(page, kind, t);
    for (let k = 0; k < 24; k++) {
      await stage.screenshot({ path: join(dir, `${kind}-${t.kind}-${String(k).padStart(2, "0")}.png`) });
      await page.waitForTimeout(90);
    }
    if (!(await toExplore(page))) break;
  }
  await closeWithVideo(ctx, page, `dungeon-3d-${kind}-fx`);
}

async function main() {
  const what = process.argv[2] ?? "shots";
  const browser = await chromium.launch();
  try {
    if (what === "shots") for (const k of (process.env.KIND ?? "pc,sp").split(",") as Kind[]) await shots(browser, k);
    if (what === "perf") await perf(browser);
    if (what === "fx") for (const k of (process.env.KIND ?? "pc").split(",") as Kind[]) await fx(browser, k);
    if (what === "descend") for (const k of (process.env.KIND ?? "pc").split(",") as Kind[]) await descend(browser, k);
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
