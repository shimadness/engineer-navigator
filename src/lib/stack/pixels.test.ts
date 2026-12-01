import { describe, expect, it } from "vitest";
import { pixelsToCharMap, charMapImageToVox } from "./pixels";
import { COLOR, packRgba, type RGB } from "./vox";

// 文字マップ → 拡大した PNG 相当のピクセル（1 ドット = dot×dot）
function blowUp(rows: string[], colors: Record<string, RGB>, dot: number, pad = 0) {
  const W = (rows[0].length + pad * 2) * dot,
    H = (rows.length + pad * 2) * dot;
  const px = new Uint32Array(W * H);
  rows.forEach((s, r) =>
    [...s].forEach((ch, c) => {
      if (ch === ".") return;
      for (let y = 0; y < dot; y++)
        for (let x = 0; x < dot; x++) px[((r + pad) * dot + y) * W + (c + pad) * dot + x] = packRgba(colors[ch]);
    }),
  );
  return { px, w: W, h: H };
}

const SLIME = ["..kkkk..", ".kggggk.", "kgkggkgk", "kgggwggk", "kggggggk", ".kkkkkk."];
const COLORS: Record<string, RGB> = { k: [26, 26, 30], g: [120, 200, 100], w: [250, 250, 250] };

describe("ドット絵の PNG → 文字マップ", () => {
  it("1 ドットの大きさを見つけて元の文字マップに戻す（まわりの空きは落とす）", () => {
    const { px, w, h } = blowUp(SLIME, COLORS, 24, 2);
    const img = pixelsToCharMap(px, w, h);
    expect(img.dot).toBe(24);
    expect(img.rows.length).toBe(SLIME.length);
    expect(img.rows.map((s) => s.replace(/[^.k]/g, "x"))).toEqual(SLIME.map((s) => s.replace(/[^.k]/g, "x")));
  });

  it("一番多い色が体、小さい白は目の光（正面だけ）、黒は線", () => {
    const { px, w, h } = blowUp(SLIME, COLORS, 12);
    const { vox, palette } = charMapImageToVox(pixelsToCharMap(px, w, h));
    expect(palette[COLOR.body]).toBe("#78c864");
    expect(palette[COLOR.eyeLight]).toBe("#fafafa");
    expect(palette[COLOR.line]).toBe("#1a1a1e");
    // 白は正面の面にだけある
    let white = 0;
    for (let i = 0; i < vox.c.length; i++) if (vox.c[i] === COLOR.eyeLight) white++;
    expect(white).toBe(1);
  });

  it("線の色だけの絵（点線のおばけ）は、内側を淡い体で埋めて立体にする", () => {
    const rows = ["k.k.k.k", "......." , "k.k.k.k", ".......", "k.k.k.k"];
    const { px, w, h } = blowUp(rows, COLORS, 6);
    const { vox, palette } = charMapImageToVox(pixelsToCharMap(px, w, h));
    expect(palette[COLOR.body]).toBeTruthy();
    let body = 0;
    for (let i = 0; i < vox.c.length; i++) if (vox.c[i] === COLOR.body) body++;
    expect(body).toBeGreaterThan(10);
  });

  it("白目が濃淡 2 色の白でも、両方とも正面だけに塗る（横・うしろに白い筋が出ない）", () => {
    // 体の輪郭に接する白目（カエルの目のように頭のはしにある）
    const rows = ["kkkkkkkk", "kwvggvwk", "kgkggkgk", "kggggggk", "kggggggk", "kkkkkkkk"];
    const { px, w, h } = blowUp(rows, { ...COLORS, v: [238, 238, 238] }, 8);
    const { vox } = charMapImageToVox(pixelsToCharMap(px, w, h));
    const front = (x: number, z: number) => vox.front(x, z);
    for (let z = 0; z < vox.h; z++)
      for (let x = 0; x < vox.w; x++)
        for (let y = 0; y < front(x, z); y++) expect(vox.get(x, y, z), `${x},${y},${z}`).not.toBe(COLOR.eyeLight);
  });

  it("輪郭に届かない内側の模様（おなか・画面）は正面だけ。うしろからは体の色", () => {
    const rows = ["kkkkkkkk", "kggggggk", "kgsssggk", "kgsssggk", "kggggggk", "kkkkkkkk"];
    const { px, w, h } = blowUp(rows, { ...COLORS, s: [90, 160, 230] }, 8);
    const { vox, palette } = charMapImageToVox(pixelsToCharMap(px, w, h));
    const sIdx = palette.indexOf("#5aa0e6");
    expect(sIdx).toBeGreaterThan(0);
    // うしろ（y = 0 側）から見た一番奥の色に模様は出ない
    for (let z = 0; z < vox.h; z++)
      for (let x = 0; x < vox.w; x++) {
        let y = 0;
        while (y < vox.d && !vox.get(x, y, z)) y++;
        if (y < vox.d) expect(vox.get(x, y, z)).not.toBe(sIdx);
      }
  });

  it("笑顔の口・ほっぺの色は、絵に無くても決めておく（灰色の口にならない）", () => {
    const { px, w, h } = blowUp(SLIME, COLORS, 12);
    const { palette } = charMapImageToVox(pixelsToCharMap(px, w, h));
    expect(palette[COLOR.mouth]).toMatch(/^#/);
    expect(palette[COLOR.cheek]).toMatch(/^#/);
  });
});

describe("点描の陰影と小さな模様", () => {
  it("体の陰影（近い色の点描）は押し出しのまま。うしろにも同じ陰影が出る", () => {
    // 体 g と少し暗い h の市松。h は輪郭に届かないかたまりもあるが、g と同じ仲間なので正面だけにしない
    const rows = ["kkkkkkkk", "kghghghk", "khghghgk", "kghghghk", "khghghgk", "kkkkkkkk"];
    const { px, w, h } = blowUp(rows, { ...COLORS, g: [120, 200, 100], h: [100, 180, 84] }, 8);
    const { vox, palette } = charMapImageToVox(pixelsToCharMap(px, w, h));
    const hIdx = palette.indexOf("#64b454");
    let back = 0;
    for (let z = 0; z < vox.h; z++)
      for (let x = 0; x < vox.w; x++) {
        let y = 0;
        while (y < vox.d && !vox.get(x, y, z)) y++;
        if (y < vox.d && vox.get(x, y, z) === hIdx) back++;
      }
    expect(back).toBeGreaterThan(0);
  });
  it("輪郭ぎわの小さなほっぺ（体に囲まれた点）は正面だけ", () => {
    const rows = ["kkkkkkkkkk", "kggggggggk", "kgkggggkgk", "kggggggggk", "krggggggrk", "kggggggggk", "kkkkkkkkkk"];
    const { px, w, h } = blowUp(rows, { ...COLORS, r: [220, 64, 58] }, 8);
    const { vox, palette } = charMapImageToVox(pixelsToCharMap(px, w, h));
    const rIdx = palette.indexOf("#dc403a");
    expect(rIdx).toBeGreaterThan(0);
    for (let z = 0; z < vox.h; z++)
      for (let x = 0; x < vox.w; x++) {
        let y = 0;
        while (y < vox.d && !vox.get(x, y, z)) y++;
        if (y < vox.d) expect(vox.get(x, y, z)).not.toBe(rIdx);
      }
  });
});
