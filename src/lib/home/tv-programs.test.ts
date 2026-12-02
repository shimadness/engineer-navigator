import { describe, expect, it } from "vitest";
import { SCREEN_H, SCREEN_W, TV_COLORS, TV_PROGRAMS, pickProgram, tvEffectFrame } from "./tv-programs";

describe("テレビの番組", () => {
  it("6〜10 種あり、id がかぶらない", () => {
    expect(TV_PROGRAMS.length).toBeGreaterThanOrEqual(6);
    expect(TV_PROGRAMS.length).toBeLessThanOrEqual(10);
    expect(new Set(TV_PROGRAMS.map((p) => p.id)).size).toBe(TV_PROGRAMS.length);
  });

  it.each(TV_PROGRAMS.map((p) => [p.id, p] as const))("%s: どのコマも 15×9 で、決まった色だけ", (_id, p) => {
    for (let f = 0; f < p.frames; f++) {
      const rows = p.draw(f);
      expect(rows).toHaveLength(SCREEN_H);
      for (const r of rows) {
        expect(r).toHaveLength(SCREEN_W);
        for (const ch of r) expect(TV_COLORS).toHaveProperty(ch);
      }
    }
  });

  it.each(TV_PROGRAMS.map((p) => [p.id, p] as const))("%s: ループの中で絵が動く（全部同じコマではない）", (_id, p) => {
    const all = new Set(Array.from({ length: p.frames }, (_, f) => p.draw(f).join("|")));
    expect(all.size).toBeGreaterThan(1);
  });

  it("反応の cue はループの中のコマ", () => {
    for (const p of TV_PROGRAMS) for (const c of p.react?.cue ?? []) expect(c).toBeLessThan(p.frames);
  });

  it("深夜は砂嵐が出やすく、昼は出ない", () => {
    let snow = 0;
    for (let i = 0; i < 200; i++) if (pickProgram(2, () => i / 200).id === "snow") snow++;
    expect(snow).toBeGreaterThan(60);
    for (let i = 0; i < 50; i++) expect(pickProgram(14, () => i / 50).id).not.toBe("snow");
  });

  it("切り替えでは直前の番組を避ける", () => {
    for (let i = 0; i < 50; i++) expect(pickProgram(19, () => i / 50, "music").id).not.toBe("music");
  });

  it("どの時間帯でも何か選べる", () => {
    for (let h = 0; h < 24; h++) expect(pickProgram(h, () => 0.99)).toBeTruthy();
  });

  it("つける・消す動きのコマも 15×9", () => {
    for (const f of [tvEffectFrame("on", 0), tvEffectFrame("on", 2), tvEffectFrame("off", 1)]) {
      expect(f).toHaveLength(SCREEN_H);
      for (const r of f) expect(r).toHaveLength(SCREEN_W);
    }
  });
});
