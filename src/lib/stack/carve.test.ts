import { describe, expect, it } from "vitest";
import { carveFourViews, viewMask } from "./carve";
import { COLOR, type RGB } from "./vox";

const COLORS: Record<string, RGB> = { k: [26, 26, 30], g: [120, 200, 100], w: [250, 250, 250], b: [60, 80, 200], y: [230, 180, 40] };
// 5×5 の箱（外周は黒ふち）。正面だけ目（k）と光（w）、うしろは青い模様（b）
const FRONT = ["kkkkkkk", "kgggggk", "kwkgkwk", "kgggggk", "kgggggk", "kgggggk", "kkkkkkk"];
const BACK = ["kkkkkkk", "kgggggk", "kgggggk", "kgbbbgk", "kgggggk", "kgggggk", "kkkkkkk"];
const SIDE = ["kkkkkk", "kggggk", "kggggk", "kggggk", "kggggk", "kggggk", "kkkkkk"];
const TOP = ["kkkkkkk", "kgggggk", "kgggggk", "kgggggk", "kgggggk", "kkkkkkk"];

const count = (c: Uint8Array, i: number) => c.reduce((a, v) => a + +(v === i), 0);

describe("4 方向の絵から削り出す", () => {
  it("外周の黒ふちは形に入れない（中の線は残す）", () => {
    const m = viewMask(FRONT);
    expect(m.reduce((a, b) => a + b, 0)).toBe(25);
  });

  it("4 枚とも覆う所だけ残る（箱なら 幅×奥行き×高さ）", () => {
    const { vox } = carveFourViews({ front: FRONT, back: BACK, side: SIDE, top: TOP }, { colors: COLORS });
    expect([vox.w, vox.d, vox.h]).toEqual([7, 6, 7]);
    expect(vox.count()).toBe(5 * 4 * 5);
  });

  it("上の絵が丸ければ丸く削れる（角が落ちる）", () => {
    const round = ["..kkk..", ".kgggk.", "kgggggk", "kgggggk", ".kgggk.", "..kkk.."];
    const { vox } = carveFourViews({ front: FRONT, back: BACK, side: SIDE, top: round }, { colors: COLORS });
    expect(vox.get(1, 1, 3)).toBe(0);
    expect(vox.get(3, 2, 3)).not.toBe(0);
  });

  it("正面の目は正面にだけ。うしろの模様はうしろにだけ（中にのびて透けない）", () => {
    const { vox, palette } = carveFourViews({ front: FRONT, back: BACK, side: SIDE, top: TOP }, { colors: COLORS });
    const blue = palette.indexOf("#3c50c8");
    for (let z = 0; z < vox.h; z++)
      for (let x = 0; x < vox.w; x++)
        for (let y = 0; y < vox.d; y++) {
          const c = vox.get(x, y, z);
          if (c === COLOR.line || c === COLOR.eyeLight) expect(y, `${x},${y},${z}`).toBe(vox.front(x, z));
          if (c === blue) expect(y, `${x},${y},${z}`).toBe(1);
        }
    expect(count(vox.c, COLOR.eyeLight)).toBe(2);
    expect(count(vox.c, blue)).toBe(3);
  });

  it("中は一番近い面の色でうまる（正面のマークを奥へのばさない）", () => {
    // 正面のまん中に黄色いマーク。スプライトスタッキングでは中の色が上から見えることがあるので、奥へのびてはいけない
    const front = ["kkkkkkk", "kgggggk", "kgggggk", "kggyggk", "kgggggk", "kgggggk", "kkkkkkk"];
    const { vox, palette } = carveFourViews({ front, back: BACK, side: SIDE, top: TOP }, { colors: COLORS });
    const yellow = palette.indexOf("#e6b428");
    expect(count(vox.c, yellow)).toBe(1);
  });

  it("丸く削ると、段ごとに楕円で切る。足のあいだのすき間がある段は切らない", () => {
    const front = ["kkkkkkk", "kgggggk", "kgggggk", "kgggggk", "kgkkkgk", "kgk.kgk", "kkk.kkk"];
    const back = front.map((s) => [...s].reverse().join(""));
    const { vox } = carveFourViews({ front, back, side: SIDE, top: TOP }, { colors: COLORS, round: true });
    // 胴（すき間なし）は角が落ちる
    expect(vox.get(1, 1, 5)).toBe(0);
    // 足の段（x = 1 と 5 が別々の柱）は角も残る
    expect(vox.get(1, 1, 1)).not.toBe(0);
  });

  it("大きさが合わない絵はとめる", () => {
    expect(() => carveFourViews({ front: FRONT, back: BACK, side: SIDE, top: TOP.slice(1) }, { colors: COLORS })).toThrow(/top/);
  });
});
