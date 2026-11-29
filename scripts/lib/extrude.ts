// 正面のドット絵（文字マップ）を、箱庭に置く物の 3D（ボクセル）に押し出す共通の部品。
// 使う所: scripts/gen-furniture-vox.ts（おかいもの家具）・scripts/gen-gadget-vox.ts（デスクのガジェット）
//
//   box:  正面の絵を奥行き D でまっすぐ押し出す。線（k）は正面だけ、奥は近くの色で埋める（横から見て紺の板にならないように）
//         profile を渡すと、行と列ごとに「奥行きのどこにあるか」を変えられる（ソファの背もたれ・机の脚など）
//   flat: 絵を床（や机）に寝かせる（絵の上 → 奥、下 → 手前）。厚み t

import { Vox } from "../../src/lib/stack";

/** 何も無い行・列を切り落とす */
export const trim = (rows: string[]) => {
  const used = rows.filter((r) => /[^.]/.test(r));
  let l = 99,
    r = -1;
  for (const s of used) {
    l = Math.min(l, s.search(/[^.]/));
    r = Math.max(r, s.length - 1 - [...s].reverse().join("").search(/[^.]/));
  }
  return used.map((s) => s.slice(l, r + 1));
};

/** 文字マップを s 倍に（端数は最近傍） */
export const scaleRows = (rows: string[], s: number) => {
  const W = Math.round(rows[0].length * s),
    H = Math.round(rows.length * s);
  return Array.from({ length: H }, (_, y) =>
    Array.from({ length: W }, (_, x) => rows[Math.min(rows.length - 1, Math.floor(y / s))][Math.min(rows[0].length - 1, Math.floor(x / s))]).join(""),
  );
};

/** 絵の中の位置（fx = 左 0〜右 1、fi = 上 0〜下 1）と文字 → 奥行きのどこにあるか（0 = 奥、1 = 手前）の区間 */
export type ProfileAt = (fx: number, fi: number, ch: string) => [number, number][];

export function boxExtrude(rows: string[], colors: Record<string, number>, D: number, at?: ProfileAt): Vox {
  const H = rows.length,
    W = rows[0].length;
  const v = new Vox(W, D, H);
  const cell = (x: number, i: number) => rows[i]?.[x] ?? ".";
  const behind = (x: number, i: number) => {
    for (let r = 1; r < Math.max(W, H); r++)
      for (const [dx, di] of [
        [0, -r],
        [-r, 0],
        [r, 0],
        [0, r],
      ]) {
        const c = cell(x + dx, i + di);
        if (c !== "." && c !== "k") return c;
      }
    return "k";
  };
  rows.forEach((r, i) =>
    [...r].forEach((ch, x) => {
      if (ch === ".") return;
      const z = H - 1 - i;
      const ranges = at ? at((x + 0.5) / W, (i + 0.5) / H, ch) : [[0, 1] as [number, number]];
      for (const [a, b] of ranges) {
        const y0 = Math.round(a * (D - 1)),
          y1 = Math.round(b * (D - 1));
        for (let y = y0; y <= y1; y++) v.set(x, y, z, colors[y === y1 || ch !== "k" ? ch : behind(x, i)]);
        // 正面（一番手前）以外の線は近くの色で埋める
        if (ch === "k") for (let y = y0; y < y1; y++) v.set(x, y, z, colors[behind(x, i)]);
      }
    }),
  );
  return v;
}

/** 絵を寝かせる（絵の上 → 奥、下 → 手前）。上の面に絵、下は同じ色で厚み t */
export function flatLay(rows: string[], colors: Record<string, number>, t = 1): Vox {
  const H = rows.length,
    W = rows[0].length;
  const v = new Vox(W, H, t);
  rows.forEach((r, y) => [...r].forEach((ch, x) => ch !== "." && v.box(x, y, 0, x, y, t - 1, colors[ch])));
  return v;
}
