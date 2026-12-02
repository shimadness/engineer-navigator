import { describe, expect, it } from "vitest";
import { PERSONA_SHEETS, renderPersona } from "./persona";
import { PET_SPECIES } from "./species";
import { buildTalkSystem } from "./talk-prompt";

describe("キャラ設定シート", () => {
  it("全種にシートがある", () => {
    for (const s of PET_SPECIES) expect(PERSONA_SHEETS[s.id], s.id).toBeDefined();
    expect(Object.keys(PERSONA_SHEETS).length).toBe(PET_SPECIES.length);
  });

  it("なかまは実在の種族で、自分ではなく、2〜3体", () => {
    const ids = new Set(PET_SPECIES.map((s) => s.id));
    for (const [id, sheet] of Object.entries(PERSONA_SHEETS)) {
      const friends = Object.keys(sheet.friends);
      expect(friends.length, id).toBeGreaterThanOrEqual(2);
      expect(friends.length, id).toBeLessThanOrEqual(3);
      for (const f of friends) {
        expect(ids.has(f), `${id} → ${f}`).toBe(true);
        expect(f).not.toBe(id);
      }
    }
  });

  it("家にいるなかまは呼び名つきで、いない友だちは「おさんぽで会った」に出る", () => {
    const text = renderPersona("choco-slime", [
      { speciesId: "melon-hyozaurus", name: "メロン" },
      { speciesId: "taro-gaeru", name: "タローガエル" },
    ])!;
    expect(text).toContain("メロンヒョーザウルス（呼び名「メロン」）: 冷たいのを");
    expect(text).toContain("タローガエル: ふつうに仲よし");
    expect(text).toMatch(/おさんぽで会ったことがある子[\s\S]*チョコボーイ/);
    expect(text).not.toMatch(/同じ家のなかま[\s\S]*チョコボーイ[\s\S]*おさんぽ/);
  });

  it("全種・なかま全員でも、足す文字数はおさえめ（プロンプト肥大の防止）", () => {
    const everyone = PET_SPECIES.map((s) => ({ speciesId: s.id, name: s.name }));
    for (const s of PET_SPECIES) {
      expect(renderPersona(s.id, everyone)!.length, s.id).toBeLessThan(900);
    }
  });

  it("persona なしなら キャラ設定の欄は出ない（前の状態に戻せる）", () => {
    const base = {
      petName: "チョコスライム",
      speciesName: "チョコスライム",
      aiPersona: "チョコレートのスライム。",
      stance: "normal" as const,
      context: "あなたの名前: チョコスライム",
    };
    expect(buildTalkSystem({ ...base, persona: null })).not.toContain("キャラ設定");
    expect(
      buildTalkSystem({ ...base, persona: renderPersona("choco-slime") })
    ).toContain("## キャラ設定の使い方");
  });
});
