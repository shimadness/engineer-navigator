import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bake, parseVox, type Stack } from "@/lib/stack";
import { pickProgram } from "./tv-programs";
import { TV_SCREENS, TV_STAY_MS, createTvGimmick, paintScreen, type GimmickActor, type GimmickTick } from "./furniture-gimmick";

const tvStack = (): Stack => {
  const { vox, palette } = parseVox(readFileSync(path.join(process.cwd(), "public/stack/furniture/tv.vox")));
  return bake(vox, palette);
};

const ID = "furn:tv";
const screenOf = (id: string) => (id === ID ? TV_SCREENS.tv : undefined);
const actor = (): GimmickActor => ({ z: 0, face: 4, sleep: false, until: 0 });
const tick = (resting: [string, GimmickActor][], now: number, smiled: string[] = []): GimmickTick => ({
  now,
  dir: 1,
  dirs: 8,
  resting: new Map(resting.length ? [[ID, resting]] : []),
  smile: (id) => smiled.push(id),
});

describe("テレビの画面", () => {
  it("TV_SCREENS の大きさは今の tv.vox と合っていて、画面は正面の青い所", () => {
    const st = tvStack();
    const s = TV_SCREENS.tv;
    expect({ w: st.w, d: st.d, h: st.h }).toEqual(s.vox);
    // 画面の範囲の正面の列に色がある
    for (let j = 0; j < s.h; j++) {
      const L = st.layers[s.z0 + j]!;
      for (let i = 0; i < s.w; i++) expect(L[s.x0 + i + 1 + st.d * st.lw] >>> 24).toBe(255);
    }
  });

  it("paintScreen は画面の所だけ塗り替え、元の絵は変えない", () => {
    const st = tvStack();
    const s = TV_SCREENS.tv;
    const before = st.layers.map((l) => l?.slice());
    const px = new Uint32Array(s.w * s.h).fill(0xff00ff00);
    const out = paintScreen(st, s, px)!;
    expect(out).not.toBe(st);
    st.layers.forEach((l, z) => expect(l).toEqual(before[z]));
    const top = out.layers[s.z0 + s.h - 1]!;
    expect(top[s.x0 + 1 + st.d * st.lw]).toBe(0xff00ff00);
    // 画面の外（ふち）と、画面より奥の列はそのまま
    expect(out.layers[s.z0 + s.h]).toBe(st.layers[s.z0 + s.h]);
    expect(top[s.x0 + 1 + (st.d - 1) * st.lw]).toBe(st.layers[s.z0 + s.h - 1]![s.x0 + 1 + (st.d - 1) * st.lw]);
  });

  it("大きさが違う絵（作り直した .vox）には貼らない", () => {
    const st = tvStack();
    expect(paintScreen({ ...st, w: st.w + 1 }, TV_SCREENS.tv, new Uint32Array(1))).toBeNull();
  });
});

describe("テレビのギミック", () => {
  it("だれも見ていなければ消えたまま（絵はそのまま）", () => {
    const g = createTvGimmick(screenOf, { hour: () => 14, rnd: () => 0.3 });
    g.tick(tick([], 0));
    expect(g.skin(ID, tvStack(), 0)).toBeNull();
  });

  it("前で休む子が来るとつき、番組が流れ、その子はしばらく前から動かない", () => {
    const g = createTvGimmick(screenOf, { hour: () => 14, rnd: () => 0.3 });
    const st = tvStack();
    const a = actor();
    g.tick(tick([["pet:a", a]], 1000));
    expect(a.until).toBeGreaterThanOrEqual(1000 + TV_STAY_MS[0]);
    // つける動き → 番組
    expect(g.skin(ID, st, 1000)).not.toBeNull();
    const f1 = g.skin(ID, st, 2000);
    const f2 = g.skin(ID, st, 2600);
    expect(f1).not.toBeNull();
    expect(f2).not.toBe(f1);
    // 同じコマは同じ絵（毎コマ作り直さない）
    expect(g.skin(ID, st, 2000)).toBe(f1);
  });

  it("帰ったら消える（しぼむ動きのあとは元の絵）", () => {
    const g = createTvGimmick(screenOf, { hour: () => 14, rnd: () => 0.3 });
    const st = tvStack();
    g.tick(tick([["pet:a", actor()]], 0));
    g.tick(tick([], 5000));
    expect(g.skin(ID, st, 5000)).not.toBeNull();
    expect(g.skin(ID, st, 6000)).toBeNull();
  });

  it("しばらくすると番組が切り替わる", () => {
    let r = 0;
    const g = createTvGimmick(screenOf, { hour: () => 19, rnd: () => ((r = (r * 7 + 3) % 10), r / 10) });
    const a = actor();
    const seen = new Set<string>();
    for (let t = 0; t < 120000; t += 500) {
      a.until = t + 1e6;
      g.tick(tick([["pet:a", a]], t));
      seen.add(g.program(ID)!);
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });

  it("タップでつき、もう一度タップで番組が変わる。テレビでない物は反応しない", () => {
    const g = createTvGimmick(screenOf, { hour: () => 14, rnd: Math.random });
    const st = tvStack();
    expect(g.tap("furn:sofa", 0)).toBe(false);
    expect(g.tap(ID, 0)).toBe(true);
    g.tick(tick([], 10));
    expect(g.skin(ID, st, 2000)).not.toBeNull();
    expect(g.tap(ID, 3000)).toBe(true);
    g.tick(tick([], 3010));
    expect(g.skin(ID, st, 3050)).not.toBeNull();
    // だれも見ていなければ、しばらくして消える
    g.tick(tick([], 3000 + 25000));
    expect(g.skin(ID, st, 3000 + 27000)).toBeNull();
  });

  /** 最初にその番組が選ばれる乱数（ほかの乱数は 0.99 = 反応は起きる側に倒さない） */
  const firstPick = (hour: number, id: string) => {
    for (let i = 0; i < 1000; i++) {
      const v = i / 1000;
      if (pickProgram(hour, () => v).id === id) return v;
    }
    throw new Error(id);
  };

  it("深夜の砂嵐では、見ている子がこっちを向いてうとうとする。番組が変わると起きて向きを戻す", () => {
    const v = firstPick(2, "snow");
    let n = 0;
    const g = createTvGimmick(screenOf, { hour: () => 2, rnd: () => (n++ === 0 ? v : 0) });
    const a = actor();
    a.until = 1e9;
    for (let t = 0; t <= 5000; t += 100) g.tick(tick([["pet:a", a]], t));
    expect(g.program(ID)).toBe("snow");
    expect(a.sleep).toBe(true);
    expect(a.face).toBe(7); // dir 1 のとき、こっちを向く
    // 切り替えて、うとうとしない番組になったら起きる
    let woke = false;
    for (let t = 5000; t <= 60000 && !woke; t += 100) {
      g.tick(tick([["pet:a", a]], t));
      woke = g.program(ID) !== "snow" && g.program(ID) !== "news";
    }
    expect(woke).toBe(true);
    expect(a.sleep).toBe(false);
    expect(a.face).toBe(4);
  });

  it("サッカーのゴールで、見ている子がその場でぴょんと跳ねる（向きは変えない）", () => {
    const v = firstPick(15, "sports");
    let n = 0;
    // 1 回目（番組選び）だけ v、あとの乱数は 0（反応する・長さは最短）
    const g = createTvGimmick(screenOf, { hour: () => 15, rnd: () => (n++ === 0 ? v : 0) });
    const a = actor();
    a.until = 1e9;
    let maxZ = 0;
    for (let t = 0; t < 6000; t += 30) {
      g.tick(tick([["pet:a", a]], t));
      expect(g.program(ID)).toBe("sports");
      maxZ = Math.max(maxZ, a.z);
    }
    expect(maxZ).toBeGreaterThan(0);
    expect(a.face).toBe(4);
  });

  it("アニメの決めポーズで、見ている子が振り向いて笑う", () => {
    const v = firstPick(17, "anime");
    let n = 0;
    const g = createTvGimmick(screenOf, { hour: () => 17, rnd: () => (n++ === 0 ? v : 0) });
    const a = actor();
    a.until = 1e9;
    const smiled: string[] = [];
    for (let t = 0; t < 4000; t += 30) g.tick(tick([["pet:a", a]], t, smiled));
    expect(smiled).toContain("pet:a");
  });
});
