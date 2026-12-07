import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "./env";

// 初回訪問時の「はじめかたガイド」モーダルが出ていたら閉じる。
// 閉じるとサーバーに記録され以降は自動表示されないが、テストの実行順に
// 依存しないよう対話系テストは毎回これを通す。
async function closeTutorialIfShown(page: Page) {
  const dialog = page.getByRole("dialog", { name: "はじめかたガイド" });
  try {
    await dialog.waitFor({ state: "visible", timeout: 3000 });
    await dialog.getByRole("button", { name: "閉じる" }).click();
    await dialog.waitFor({ state: "hidden" });
  } catch {
    // 表示されなければ（記録済みなら）何もしない
  }
}

// リリース前スモーク: 主要導線が生きていることを最短で確認する。
// DBは global-setup が毎回リセットするので、各テストはseed直後の状態を前提にできる。
// （デモユーザーは過去8週の週報あり・今週は未提出、seedクイズあり）

test("ホーム: デモユーザーでヒーローとプレイヤーカードが出る @mobile", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /ぜんぶ経験値になる/ })
  ).toBeVisible();
  await expect(page.getByText("エンジニア デモ").first()).toBeVisible();
});

test("ホームの島の家 → リビング → 島へ戻る @mobile", async ({ page }) => {
  await page.goto("/");
  await closeTutorialIfShown(page);
  // 画面では家をタップ。キーボードの入口（同じ動き）で入る
  await page.getByRole("link", { name: "家に入る" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/home/);
  await expect(page.getByRole("heading", { name: "マイホーム" })).toBeVisible();
  // 着いたら URL から「どこから来たか」が消える
  await expect.poll(() => new URL(page.url()).search).toBe("");
  await page.getByRole("link", { name: "← 島へ" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.getByRole("link", { name: "家に入る" })).toBeAttached();
  await expect.poll(() => new URL(page.url()).search).toBe("");
});

test("週報: 入力→自動保存→提出でリザルトが出る（AI解析FAILEDでも提出成功が仕様）", async ({
  page,
}) => {
  await page.goto("/report");
  await closeTutorialIfShown(page);
  await page.getByText("☀️ 好調").click();
  await page.getByText("ちょうどいい").click();
  await page
    .locator('textarea[name="didText"]')
    .fill("E2Eスモーク: APIの結合テストを完了した");

  // 自動保存の表示を待つ = フォームがハイドレート済みであることの確認を兼ねる
  await expect(page.getByText("SAVED ✓（自動保存）")).toBeVisible();

  await page.getByRole("button", { name: /ていしゅつ/ }).click();
  await expect(page.getByRole("dialog", { name: "提出リザルト" })).toBeVisible({
    timeout: 30_000,
  });
});

// 音声入力の導線が環境判定で「黙って消える」事故の回帰テスト。
// エンジンが使えない環境でもボタンは残り、押すと理由が出るのが仕様。
test("週報インタビュー: 音声入力ボタンが必ず出る @mobile", async ({ page }) => {
  await page.goto("/report?mode=interview");
  await closeTutorialIfShown(page);
  await expect(page.getByRole("button", { name: "音声入力" })).toBeVisible();
});

test("今日の一問: 選択肢を選ぶと正誤フィードバックが出る", async ({
  page,
}) => {
  await page.goto("/quiz/daily");
  await closeTutorialIfShown(page);
  await expect(
    page.getByRole("heading", { name: "今日の一問" })
  ).toBeVisible();

  // 四択の先頭（A）を選択 → サーバー採点の結果表示を待つ
  const firstChoice = page.locator("button.w-full").first();
  await expect(firstChoice).toBeVisible();
  await firstChoice.click();
  await expect(page.getByText(/◎ 正解！|✕ 不正解/)).toBeVisible();
});

test("スキルマップ: ページが表示される @mobile", async ({ page }) => {
  await page.goto("/skills");
  await expect(
    page.getByRole("heading", { name: "スキルマップ" })
  ).toBeVisible();
});

test("ウェルカム: 公開ページが表示される @mobile", async ({ page }) => {
  await page.goto("/welcome");
  await expect(
    page.getByRole("heading", { name: /ぜんぶ経験値になる/ })
  ).toBeVisible();
});

// ダンジョン（見下ろしの迷路を歩く＋問いに答えて倒す）: 潜行が始まり、迷路を歩けることを確認する。
// 最初の一歩の先は抽選（初回は入口の隣が宝箱で確定）なので、数手進めたあとは
// 「十字キー か 問いのパス か とじる」のどれかが見えればよい、という緩い確認に留める。
test("ダンジョン: 潜行が始まり、迷路を歩くと何かが起きる", async ({ page }) => {
  await page.goto("/dungeon");
  await closeTutorialIfShown(page);
  await page.getByRole("button", { name: /潜る/ }).click();
  await expect(page.getByText(/地下\d+階/).first()).toBeVisible();

  // メッセージはクリックで送る。十字ボタン（上へ）が出るまで送り続ける
  const up = page.getByRole("button", { name: "上へ" });
  const log = page.locator("div.max-h-\\[150px\\]");
  for (let i = 0; i < 8 && !(await up.isVisible()); i++) {
    await log.click();
    await page.waitForTimeout(300);
  }
  await expect(up).toBeVisible();
  // 見下ろし 3D の舞台（一人称は ?fp でしばらく残している）
  await expect(page.locator("[data-stage-scene]")).toBeVisible();

  // 見えている行き先（出来事を先に）をタップして歩く。出来事のマスで止まる
  const anyNext = page
    .getByRole("button", { name: /パス/ })
    .or(page.getByRole("button", { name: "とじる" }));
  const atOf = () => page.evaluate(() => (window as unknown as { __dgn?: { at: [number, number] } }).__dgn?.at);
  const start = await atOf();
  for (let i = 0; i < 6 && (await up.isVisible()); i++) {
    const t = await dungeonTarget(page);
    if (!t) break;
    await page.mouse.click(t.x, t.y);
    await page.waitForTimeout(1500);
  }
  for (let i = 0; i < 8 && !(await anyNext.or(up).first().isVisible()); i++) {
    await log.click();
    await page.waitForTimeout(300);
  }
  await expect(anyNext.or(up).first()).toBeVisible();
  // 歩けた（タップした所へ動いた）
  expect(await atOf()).not.toEqual(start);
});

// スマホで舞台をタッチすると、そこまで自動で歩く。道の途中の罠（見えない出来事）を踏んだら、その先は歩かずに止まる。
// 迷路は前のテストの潜行の続き（無ければ潜る）。罠の置き場所を決めるため、E2E 用 DB の潜行の状態を書き換える
test.describe("スマホ", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  test("ダンジョン: タッチした所へ自動で歩き、途中の罠で止まる", async ({ page }) => {
    await page.goto("/dungeon");
    await closeTutorialIfShown(page);
    const dive = page.getByRole("button", { name: /潜る/ });
    const stage = page.locator("[data-stage-scene]");
    await expect(dive.or(stage).first()).toBeVisible();
    if (await dive.isVisible()) await dive.click();
    await expect(stage).toBeVisible();

    const db = new Client({ connectionString: E2E_DATABASE_URL });
    await db.connect();
    try {
      const { rows } = await db.query(
        `select r.id, r.state from "DungeonRun" r join "User" u on u.id = r."userId"
         where u.email = 'engineer@sysnavi.co.jp' and r.status = 'ACTIVE' order by r."createdAt" desc limit 1`,
      );
      expect(rows.length).toBe(1);
      const { id, state } = rows[0];
      const plan = trapPlan(state.map.cells);
      expect(plan).not.toBeNull();
      const { from, path, trap } = plan!;
      // 出来事は罠だけ・迷路は全部見えている・探索中に戻す
      const all = state.map.cells.flatMap((r: string, y: number) => [...r].map((_, x) => `${x},${y}`));
      const next = {
        ...state,
        phase: "EXPLORE",
        foe: null,
        logs: [],
        map: { ...state.map, x: from[0], y: from[1], seen: all, events: { [trap.join(",")]: "TRAP" } },
      };
      await db.query(`update "DungeonRun" set state = $1 where id = $2`, [next, id]);

      await page.reload();
      await expect(stage).toBeVisible();
      await expect(page.getByRole("button", { name: "上へ" })).toBeVisible();
      await stage.scrollIntoViewIfNeeded();
      const goal = path.at(-1)!;
      const p = await page.evaluate(([x, y]) => {
        const g = (window as unknown as { __dgn?: { screenOf: (x: number, y: number) => { x: number; y: number } | null } }).__dgn;
        const cv = document.querySelector("[data-stage-scene]")!.getBoundingClientRect();
        const s = g?.screenOf(x, y);
        return s ? { x: cv.left + s.x, y: cv.top + s.y } : null;
      }, goal);
      expect(p).not.toBeNull();
      await page.touchscreen.tap(p!.x, p!.y);

      // 罠のマスで止まり、出来事の文が出る（行き先までは歩かない）
      await expect(page.locator("div.max-h-\\[150px\\]").getByText(/./).first()).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { __dgn?: { at: number[]; walking: boolean } }).__dgn), { timeout: 10_000 })
        .toMatchObject({ at: trap, walking: false });
      const after = (await db.query(`select state from "DungeonRun" where id = $1`, [id])).rows[0]?.state;
      if (after) {
        // 罠で上の階へ戻されることもある（そのときは迷路ごと替わる）
        if (after.floor === state.floor) expect([after.map.x, after.map.y]).toEqual(trap);
        expect(after.phase).not.toBe("EXPLORE");
      }
    } finally {
      await db.end();
    }
  });

  // 結果（罠の文）が出ている間にマップをタッチしたら、結果を閉じてそのまま歩き出す（「つぎへ」は無い。1 回で歩く）
  test("ダンジョン: 結果が出ている間にマップをタッチすると、そのまま歩き出す", async ({ page }) => {
    await page.goto("/dungeon");
    await closeTutorialIfShown(page);
    const dive = page.getByRole("button", { name: /潜る/ });
    const stage = page.locator("[data-stage-scene]");
    await expect(dive.or(stage).first()).toBeVisible();
    if (await dive.isVisible()) await dive.click();
    await expect(stage).toBeVisible();

    const db = new Client({ connectionString: E2E_DATABASE_URL });
    await db.connect();
    try {
      const { rows } = await db.query(
        `select r.id, r.state from "DungeonRun" r join "User" u on u.id = r."userId"
         where u.email = 'engineer@sysnavi.co.jp' and r.status = 'ACTIVE' order by r."createdAt" desc limit 1`,
      );
      expect(rows.length).toBe(1);
      const { id, state } = rows[0];
      const plan = trapPlan(state.map.cells);
      expect(plan).not.toBeNull();
      const { from, path, trap } = plan!;
      const all = state.map.cells.flatMap((r: string, y: number) => [...r].map((_, x) => `${x},${y}`));
      await db.query(`update "DungeonRun" set state = $1 where id = $2`, [
        {
          ...state,
          phase: "EXPLORE",
          foe: null,
          logs: [],
          hp: state.maxHp,
          map: { ...state.map, x: from[0], y: from[1], seen: all, events: { [trap.join(",")]: "TRAP" } },
        },
        id,
      ]);
      await page.reload();
      await expect(stage).toBeVisible();
      await stage.scrollIntoViewIfNeeded();
      const goal = path.at(-1)!;
      const dgn = () => page.evaluate(() => (window as unknown as { __dgn?: { at: number[]; walking: boolean } }).__dgn);
      const tapCell = async ([x, y]: number[]) => {
        const p = await page.evaluate(([x, y]) => {
          const g = (window as unknown as { __dgn?: { screenOf: (x: number, y: number) => { x: number; y: number } | null } }).__dgn;
          const cv = document.querySelector("[data-stage-scene]")!.getBoundingClientRect();
          const s = g?.screenOf(x, y);
          return s ? { x: cv.left + s.x, y: cv.top + s.y } : null;
        }, [x, y]);
        expect(p).not.toBeNull();
        await page.touchscreen.tap(p!.x, p!.y);
      };

      // 罠で止まり、結果を読んでいるところ（文が出ている）
      await tapCell(goal);
      await expect(page.locator('[data-phase="EVENT"]')).toBeVisible();
      await expect.poll(dgn, { timeout: 10_000 }).toMatchObject({ at: trap, walking: false });
      const log = page.locator("div.max-h-\\[150px\\]");
      await expect(log.getByText(/./).first()).toBeVisible();
      await page.waitForTimeout(300); // 罠で跳ねる・揺れるのが落ち着くまで（画面の位置を読むため）

      // 結果が出ている間に行き先をタッチ → 1 回で歩き出し、行き先まで着く
      await tapCell(goal);
      await expect.poll(dgn, { timeout: 10_000 }).toMatchObject({ at: goal, walking: false });
      await expect(page.locator('[data-phase="EXPLORE"]')).toBeVisible();
      // 結果の文は消さずに残っている（文字送りの途中で押しても、残りを最後まで出して残す）
      await expect(log).toContainText("いやな よかんが する。");
      const after = (await db.query(`select state from "DungeonRun" where id = $1`, [id])).rows[0]?.state;
      expect(after.phase).toBe("EXPLORE");
      expect([after.map.x, after.map.y]).toEqual(goal);
    } finally {
      await db.end();
    }
  });
});

// 一人称（/dungeon?fp）はしばらく残している（docs/design/dungeon-3d-plan.md の決定 6）。残している間に壊れないよう、
// 一人称の舞台が出て、操作（すすむ・問いのパス）のどれかが出ることだけ見る。前のテストの潜行の続きのこともある
test("ダンジョン: ?fp で一人称の迷路が出る", async ({ page }) => {
  await page.goto("/dungeon?fp");
  await closeTutorialIfShown(page);
  const dive = page.getByRole("button", { name: /潜る/ });
  const view = page.getByLabel("迷宮の一人称ビュー");
  await expect(dive.or(view).first()).toBeVisible();
  if (await dive.isVisible()) await dive.click();
  const any = page
    .getByRole("button", { name: "進む" })
    .or(page.getByRole("button", { name: /パス/ }));
  const log = page.locator("div.max-h-\\[150px\\]");
  for (let i = 0; i < 8 && !(await any.first().isVisible()); i++) {
    await log.click();
    await page.waitForTimeout(300);
  }
  await expect(view).toBeVisible();
  await expect(any.first()).toBeVisible();
  await expect(page.locator("[data-stage-scene]")).toHaveCount(0);
});

// ゲスト開放機能（GUEST_ALLOWED_APPS）の回帰テスト。ダンジョンのサーバーアクションが
// 登録限定ガード（requireFullAccountUser）を通していて、ゲストだと画面ごと
// 「うまく読み込めませんでした」になっていた（2026-07〜09 気づかれずに放置）。
test("ゲスト: ためしてみる→ダンジョンで潜行が始まる", async ({ page, context, baseURL }) => {
  // 存在しないdevユーザーを指せば未ログイン扱いになる（デモユーザーに落ちない）
  await context.addCookies([{ name: "dev-user", value: "nobody@e2e.invalid", url: baseURL! }]);
  await page.goto("/welcome");
  await page.getByRole("button", { name: /ためしてみる/ }).click();
  await page.waitForURL(/\/home/);

  // ホームの「げんばの味見」タイル → はじめかたガイドが体験ステップで開く
  await page.goto("/");
  await closeTutorialIfShown(page);
  const tile = page.getByRole("button", { name: "げんばの味見" });
  await tile.scrollIntoViewIfNeeded();
  await tile.click();
  const guide = page.getByRole("dialog", { name: "はじめかたガイド" });
  await expect(guide).toBeVisible();
  await expect(guide.getByRole("heading", { name: "げんばを体験" })).toBeVisible();
  await guide.getByRole("button", { name: "閉じる" }).click();

  await page.goto("/dungeon");
  await closeTutorialIfShown(page);
  await page.getByRole("button", { name: /潜る/ }).click();
  await expect(page.getByText(/地下\d+階/).first()).toBeVisible();
});

/**
 * 見下ろし 3D のダンジョンで、舞台の中に見えている行き先を 1 つ選んで画面の位置を返す（無ければ null）。
 * 見えている出来事（宝箱・影・たき火・階段）を先に、無ければ今いる所からいちばん遠い見えている床。
 * dungeon-stage.tsx が window.__dgn にマスの画面の位置を出している
 */
async function dungeonTarget(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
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
    const inView = (x: number, y: number) => {
      const s = g.screenOf(x, y);
      if (!s) return null;
      const px = cv.left + s.x,
        py = cv.top + s.y;
      // 右上のボタン・左上の地図にかからない所
      return px > cv.left + 12 && px < cv.right - 12 && py > cv.top + 60 && py < cv.bottom - 12 ? { x: px, y: py } : null;
    };
    for (const o of g.objects) {
      if (o.kind === "OPENED" || !seen.has(`${o.x},${o.y}`) || (o.x === g.at[0] && o.y === g.at[1])) continue;
      const p = inView(o.x, o.y);
      if (p) return p;
    }
    let best: { x: number; y: number } | null = null,
      far = 0;
    g.cells.forEach((row, y) =>
      [...row].forEach((c, x) => {
        if (c !== "." || !seen.has(`${x},${y}`)) return;
        const d = Math.abs(x - g.at[0]) + Math.abs(y - g.at[1]);
        const p = d > far ? inView(x, y) : null;
        if (p) [best, far] = [p, d];
      }),
    );
    return best;
  });
}

/**
 * 罠を置く場所: 迷路の中で、出発のマス → 行き先が 4〜5 歩で、3 歩目が「通るしかない」マス（そこを塞ぐと行き先へ行けない）。
 * スマホの舞台に入るよう、行き先は出発から横 2・縦 3 マス以内
 */
function trapPlan(cells: string[]): { from: [number, number]; path: [number, number][]; trap: [number, number] } | null {
  const open = (x: number, y: number) => cells[y]?.[x] === ".";
  const bfs = (from: [number, number], block?: string) => {
    const prev = new Map<string, string>([[from.join(","), ""]]);
    const q = [from];
    while (q.length) {
      const [x, y] = q.shift()!;
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        const k = `${x + dx},${y + dy}`;
        if (!open(x + dx, y + dy) || prev.has(k) || k === block) continue;
        prev.set(k, `${x},${y}`);
        q.push([x + dx, y + dy]);
      }
    }
    return prev;
  };
  for (let y = 0; y < cells.length; y++)
    for (let x = 0; x < cells.length; x++) {
      if (!open(x, y)) continue;
      const prev = bfs([x, y]);
      for (const [k] of prev) {
        const [tx, ty] = k.split(",").map(Number);
        if (Math.abs(tx - x) > 2 || Math.abs(ty - y) > 3) continue;
        const path: [number, number][] = [];
        for (let c = k; c && c !== `${x},${y}`; c = prev.get(c)!) path.unshift(c.split(",").map(Number) as [number, number]);
        if (path.length < 4 || path.length > 5) continue;
        const trap = path[2];
        if (!bfs([x, y], trap.join(",")).has(k)) return { from: [x, y], path, trap };
      }
    }
  return null;
}
