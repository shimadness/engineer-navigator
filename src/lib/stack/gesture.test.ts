import { describe, expect, it } from "vitest";
import {
  Vox,
  animate,
  analyze,
  blinkAt,
  gesturePose,
  GESTURE_MS,
  GESTURE_RATE,
  pickGesture,
  PYON_UP,
  seedOf,
  SQUASH_LEVELS,
  STACK_STYLE,
  type GestureId,
  type Temper,
} from "./index";

// 決まった並びの乱数（同じテストはいつも同じ結果）
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const IDS = Object.keys(GESTURE_MS) as GestureId[];

function tally(temper: Temper | undefined, n: number, longIdle = false) {
  const r = lcg(42);
  const count: Record<string, number> = { none: 0 };
  for (let i = 0; i < n; i++) {
    const g = pickGesture(temper, r, longIdle) ?? "none";
    count[g] = (count[g] ?? 0) + 1;
  }
  return count;
}

describe("pickGesture", () => {
  it("立ち止まった 3 回に 1 回くらい仕草をする", () => {
    const c = tally(undefined, 6000);
    const rate = 1 - c.none / 6000;
    expect(rate).toBeGreaterThan(GESTURE_RATE - 0.03);
    expect(rate).toBeLessThan(GESTURE_RATE + 0.03);
  });

  it("どの性格でも 6 つの仕草がすべて出る", () => {
    for (const t of ["friendly", "tsun", "shy", "pace", undefined] as const) {
      const c = tally(t, 6000);
      for (const id of IDS) expect(c[id] ?? 0, `${t}:${id}`).toBeGreaterThan(0);
    }
  });

  it("性格で選ばれやすさが変わる", () => {
    const f = tally("friendly", 9000),
      p = tally("pace", 9000),
      s = tally("shy", 9000),
      t = tally("tsun", 9000);
    expect(f.pyon).toBeGreaterThan(p.pyon * 2); // 人なつこい子は ぴょん
    expect(p.utouto).toBeGreaterThan(f.utouto * 2); // マイペースな子は うとうと
    expect(p.nobi).toBeGreaterThan(f.nobi * 2); // … と のび〜
    expect(s.look).toBeGreaterThan(f.look); // はずかしがりは こっちを見る
    expect(t.kyoro).toBeGreaterThan(f.kyoro * 1.5); // ツンは きょろきょろ（見ないふり）
  });

  it("長く止まるときは うとうとしやすい", () => {
    const a = tally("friendly", 9000),
      b = tally("friendly", 9000, true);
    expect(b.utouto).toBeGreaterThan(a.utouto * 2);
  });
});

describe("gesturePose", () => {
  it("どの仕草も、伸び縮みは決まった段だけ・跳ねは PYON_UP まで", () => {
    for (const id of IDS)
      for (let ms = 0; ms <= GESTURE_MS[id]; ms += 20) {
        const p = gesturePose(id, ms);
        expect(SQUASH_LEVELS as readonly number[]).toContain(p.sq);
        expect(p.up).toBeGreaterThanOrEqual(0);
        expect(p.up).toBeLessThanOrEqual(PYON_UP);
        if (p.turn !== null) {
          expect(p.turn).toBeGreaterThanOrEqual(0);
          expect(p.turn).toBeLessThan(STACK_STYLE.dirs);
        }
      }
  });

  it("どの仕草も、終わりはこっちを向いて元の大きさで地面にいる", () => {
    for (const id of IDS) {
      const p = gesturePose(id, GESTURE_MS[id]);
      expect(p, id).toMatchObject({ turn: 0, sq: 1, up: 0 });
    }
  });

  it("ぴょんは跳ねて笑う。のび〜は目をつぶって伸びる", () => {
    const ups = Array.from({ length: 50 }, (_, i) => gesturePose("pyon", (GESTURE_MS.pyon * i) / 50));
    expect(Math.max(...ups.map((p) => p.up))).toBe(PYON_UP);
    expect(ups.some((p) => p.expr === "s")).toBe(true);
    const nobi = gesturePose("nobi", GESTURE_MS.nobi * 0.5);
    expect(nobi.sq).toBeGreaterThan(1);
    expect(nobi.expr).toBe("b");
  });

  it("きょろきょろは左右を見る。くるっとは 8 方向を一周する", () => {
    const kyoro = new Set(Array.from({ length: 60 }, (_, i) => gesturePose("kyoro", (GESTURE_MS.kyoro * i) / 60).turn));
    expect(kyoro).toEqual(new Set([0, 1, STACK_STYLE.dirs - 1]));
    const turns = new Set(Array.from({ length: 200 }, (_, i) => gesturePose("kurutto", (GESTURE_MS.kurutto * i) / 200).turn));
    expect(turns.size).toBe(STACK_STYLE.dirs);
  });

  it("うとうとは目を閉じている時間が長い", () => {
    const n = 100;
    let closed = 0;
    for (let i = 0; i < n; i++) if (gesturePose("utouto", (GESTURE_MS.utouto * i) / n).expr === "b") closed++;
    expect(closed).toBeGreaterThan(n * 0.5);
  });
});

describe("blinkAt", () => {
  const closedAt = (seed: number, from: number, to: number, dt = 0.01) => {
    const out: number[] = [];
    for (let t = from; t < to; t += dt) if (blinkAt(t, seed)) out.push(Math.round(t * 100));
    return out;
  };

  it("目を閉じているのは短い間だけ（全体の 1 割未満）", () => {
    const n = closedAt(seedOf("pet:a"), 0, 60).length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(6000 * 0.1);
  });

  it("子ごとにずれる（同じ部屋の子が一斉に目を閉じない）", () => {
    const a = new Set(closedAt(seedOf("pet:cmrssjezm001bvpaza28cvzfy"), 0, 30));
    const b = closedAt(seedOf("pet:cmrsudqzk0043vpaz9nzxyj4q"), 0, 30);
    const both = b.filter((t) => a.has(t)).length;
    expect(both).toBeLessThan(b.length / 2);
  });

  it("ときどき 2 回続けてまばたきする", () => {
    // 閉じている区間の始まりの間隔に、まばたき 2 つぶんの短い間（< 0.5 秒）がある
    const t = closedAt(seedOf("pet:a"), 0, 120);
    const starts = t.filter((x, i) => i === 0 || x - t[i - 1] > 1);
    const gaps = starts.slice(1).map((x, i) => x - starts[i]);
    expect(gaps.some((g) => g < 50)).toBe(true);
    expect(gaps.some((g) => g > 200)).toBe(true);
  });
});

describe("animate の伸び縮み（仕草の のび・ぴょん）", () => {
  const blob = () => {
    const v = new Vox(8, 6, 10);
    v.box(1, 1, 0, 6, 4, 9, 1);
    return v;
  };
  it("sq で高さが変わり、1 なら変わらない", () => {
    const v = blob(),
      A = analyze(v, false);
    expect(animate(v, A, -1, "n", false).h).toBe(10);
    expect(animate(v, A, -1, "n", false, 1.12).h).toBe(Math.ceil(10 * 1.12));
    expect(animate(v, A, -1, "n", false, 0.88).h).toBe(Math.ceil(10 * 0.88));
  });
});
