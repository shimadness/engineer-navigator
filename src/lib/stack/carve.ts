// 4 方向の絵（正面・うしろ・横・上）から立体を削り出す（純ロジック・試作）。
// 正面の PNG を奥へ押し出す charmap.ts / pixels.ts の代わりに、4 枚の絵が「みんな覆う所」だけボクセルを残す（visual hull）。
// やり方は danielwh2/sprite-stacking（MIT）の views_to_slices.py の carve を参考に、このリポの座標・色の約束で書き直した。
//
//   座標は vox.ts と同じ（x = 左→右、y = 奥→手前、z = 下→上）。絵はどれも 1 文字 = 1 ドット、'.' = 空き、'k' = 線
//   front: 正面から（今の PNG）。左右は x のまま
//   back : うしろから。左右が逆（列 = W-1-x）
//   side : 右（+x）から。手前（顔）が左を向く（列 = L-1-y）。左（-x）からの絵 sideL が無ければ、左右対称とみなして使い回す
//   top  : 真上から。手前（顔）が下（行 = y）
//
// 外周の黒ふちは捨てる（線は描画側が引き直す）。中の線（目・口）は、その面にだけ塗る（陰影なし）。
// 色は「その面が向いている絵」から取る: 正面から見える面は正面の絵、横は横の絵、上は上の絵。

import { COLOR, rgbToHex, Vox, type Palette, type RGB } from "./vox";

export type FourViews = {
  front: string[];
  back: string[];
  side: string[];
  top: string[];
  sideL?: string[];
};

export type CarveOpts = {
  /** 文字 → 色。'k' は線 */
  colors: Record<string, RGB>;
  /** 丸く削る: z の 1 段ごとに、横と正面の幅がつくる楕円で切る（段の中にすき間がある所＝足のあいだ などは切らない）。
   *  数字なら超楕円の指数（2 = 楕円、大きいほど角ばる） */
  round?: boolean | number;
  /** 正面以外の面に、同じ仲間の色（濃淡の点描）をちらす。正面の絵の質感に合わせる。省略時 false（ちらすと横・うしろがざらつく。2026-12-01 の見比べ） */
  texture?: boolean;
  /** 目の光（5 番・陰影なし）として扱う文字。省略時は「正面だけにある小さな白」 */
  eyeLight?: string[];
};

type View = "front" | "back" | "side" | "sideL" | "top";
const AXIS: Record<View, [number, number, number]> = {
  front: [0, 1, 0],
  back: [0, -1, 0],
  side: [1, 0, 0],
  sideL: [-1, 0, 0],
  top: [0, 0, 1],
};

/** 絵の形（残すドット）: 色のドットと、外周の黒ふちではない線ドット（触角の棒など） */
export function viewMask(rows: string[]): Uint8Array {
  const H = rows.length,
    W = rows[0]?.length ?? 0;
  const at = (x: number, r: number) => (r >= 0 && r < H && x >= 0 && x < W ? (rows[r][x] ?? ".") : ".");
  const out = new Uint8Array(W * H);
  const q: [number, number][] = [];
  for (let x = -1; x <= W; x++) q.push([x, -1], [x, H]);
  for (let r = 0; r < H; r++) q.push([-1, r], [W, r]);
  const outside = new Set<number>();
  const key = (x: number, r: number) => (r + 1) * (W + 2) + (x + 1);
  while (q.length) {
    const [x, r] = q.pop() as [number, number];
    if (x < -1 || r < -1 || x > W || r > H || outside.has(key(x, r)) || at(x, r) !== ".") continue;
    outside.add(key(x, r));
    q.push([x + 1, r], [x - 1, r], [x, r + 1], [x, r - 1]);
  }
  const isOut = (x: number, r: number) => outside.has(key(x, r));
  const colored = (x: number, r: number) => at(x, r) !== "." && at(x, r) !== "k";
  for (let r = 0; r < H; r++)
    for (let x = 0; x < W; x++) {
      const ch = at(x, r);
      if (ch === ".") continue;
      if (ch !== "k") {
        out[r * W + x] = 1;
        continue;
      }
      const touchesOut = isOut(x + 1, r) || isOut(x - 1, r) || isOut(x, r + 1) || isOut(x, r - 1);
      let touchesColor = false;
      for (let dr = -1; dr <= 1; dr++) for (let dx = -1; dx <= 1; dx++) if (colored(x + dx, r + dr)) touchesColor = true;
      if (!(touchesOut && touchesColor)) out[r * W + x] = 1;
    }
  return out;
}

const SHADE_NEAR = 64;
const isWhite = ([r, g, b]: RGB) => Math.min(r, g, b) > 225;

export function carveFourViews(v: FourViews, o: CarveOpts): { vox: Vox; palette: Palette } {
  const W = v.front[0].length,
    H = v.front.length,
    L = v.side[0].length;
  const sideL = v.sideL ?? v.side.map((s) => [...s].reverse().join(""));
  const dims: [string, string[], number, number][] = [
    ["back", v.back, W, H],
    ["side", v.side, L, H],
    ["sideL", sideL, L, H],
    ["top", v.top, W, L],
  ];
  for (const [name, rows, w, h] of dims)
    if (rows.length !== h || rows.some((s) => s.length !== w)) throw new Error(`${name} の大きさが合わない（${w}×${h} のはず）`);

  // 各ボクセル → 絵の (列, 行)
  const proj: Record<View, (x: number, y: number, z: number) => [number, number]> = {
    front: (x, _y, z) => [x, H - 1 - z],
    back: (x, _y, z) => [W - 1 - x, H - 1 - z],
    side: (_x, y, z) => [L - 1 - y, H - 1 - z],
    sideL: (_x, y, z) => [y, H - 1 - z],
    top: (x, y) => [x, y],
  };
  const rowsOf: Record<View, string[]> = {
    front: v.front,
    back: v.back,
    side: v.side,
    sideL,
    top: v.top,
  };
  const masks = Object.fromEntries((Object.keys(rowsOf) as View[]).map((k) => [k, viewMask(rowsOf[k])])) as Record<
    View,
    Uint8Array
  >;
  const charAt = (view: View, x: number, y: number, z: number) => {
    const [c, r] = proj[view](x, y, z);
    return rowsOf[view][r][c];
  };
  const inMask = (view: View, x: number, y: number, z: number) => {
    const [c, r] = proj[view](x, y, z);
    return !!masks[view][r * rowsOf[view][0].length + c];
  };

  // 1. 削る: 5 枚の絵がみんな覆う所だけ残す
  const occ = new Vox(W, L, H);
  for (let z = 0; z < H; z++)
    for (let y = 0; y < L; y++)
      for (let x = 0; x < W; x++) if ((Object.keys(rowsOf) as View[]).every((k) => inMask(k, x, y, z))) occ.set(x, y, z, 1);

  // 2. 丸く削る（旋盤）: 段ごとに、横の幅（y）× 正面の幅（x）の楕円で切る
  if (o.round) {
    const p = o.round === true ? 2 : o.round;
    for (let z = 0; z < H; z++) {
      const ys: number[] = [],
        xs: number[] = [];
      for (let y = 0; y < L; y++) if (inMask("side", 0, y, z)) ys.push(y);
      for (let x = 0; x < W; x++) if (inMask("front", x, 0, z)) xs.push(x);
      if (!ys.length || !xs.length) continue;
      // 段の中にすき間がある（足のあいだ・触角が 2 本）ときは、別々の柱なので切らない
      if (ys[ys.length - 1] - ys[0] + 1 !== ys.length || xs[xs.length - 1] - xs[0] + 1 !== xs.length) continue;
      const cy = (ys[0] + ys[ys.length - 1]) / 2,
        cx = (xs[0] + xs[xs.length - 1]) / 2;
      const ry = (ys[ys.length - 1] - ys[0]) / 2 + 0.5,
        rx = (xs[xs.length - 1] - xs[0]) / 2 + 0.5;
      for (let y = 0; y < L; y++)
        for (let x = 0; x < W; x++) if (Math.abs((x - cx) / rx) ** p + Math.abs((y - cy) / ry) ** p >= 1) occ.set(x, y, z, 0);
    }
  }

  // 3. 色の番号。k = 線（4）、正面で一番多い色 = 体（1）、目の光（5）、ほかは 8 番から
  const count = new Map<string, number>();
  let total = 0;
  for (const s of v.front)
    for (const ch of s) {
      if (ch === "." || ch === "k") continue;
      count.set(ch, (count.get(ch) ?? 0) + 1);
      total++;
    }
  const used = new Set<string>();
  for (const rows of Object.values(rowsOf)) for (const s of rows) for (const ch of s) if (ch !== "." && ch !== "k") used.add(ch);
  for (const ch of used) if (!o.colors[ch]) throw new Error(`色が決まっていない文字: ${ch}`);
  const byCount = [...used].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
  // 目の光: 正面にしか無い小さな白（ほかの絵にも出る白＝おなか・しま模様は体の色として扱う）
  const elsewhere = new Set<string>();
  for (const k of ["back", "side", "sideL", "top"] as View[]) for (const s of rowsOf[k]) for (const ch of s) elsewhere.add(ch);
  let whites = 0;
  for (const ch of byCount) if (isWhite(o.colors[ch]) && !elsewhere.has(ch)) whites += count.get(ch) ?? 0;
  const eyeLight = new Set(
    o.eyeLight ?? byCount.filter((ch) => isWhite(o.colors[ch]) && !elsewhere.has(ch) && whites <= total * 0.15),
  );
  const index: Record<string, number> = { k: COLOR.line };
  const palette: Palette = [null, null, null, null, o.colors.k ? rgbToHex(o.colors.k) : "#1a1a24"];
  let next = 8;
  for (const ch of byCount) {
    if (ch === byCount[0]) {
      index[ch] = COLOR.body;
      palette[COLOR.body] = rgbToHex(o.colors[ch]);
    } else if (eyeLight.has(ch)) {
      index[ch] = COLOR.eyeLight;
      palette[COLOR.eyeLight] ??= rgbToHex(o.colors[ch]);
    } else {
      index[ch] = next;
      palette[next++] = rgbToHex(o.colors[ch]);
    }
  }
  palette[COLOR.cheek] ??= "#f4a3a8";
  palette[COLOR.mouth] ??= "#c4473f";
  for (let i = 0; i < palette.length; i++) if (palette[i] === undefined) palette[i] = null;
  const flatChar = (ch: string) => ch === "k" || eyeLight.has(ch);

  // 質感: 正面の絵の近い色（同じ仲間）の中から、正面での出やすさに合わせて選ぶ。正面に無い色（描き足した模様）はそのまま
  const groupOf = shadeGroups(
    o.colors,
    [...count.keys()].filter((ch) => !flatChar(ch)),
  );
  const pick = (ch: string, x: number, y: number, z: number) => {
    const g = groupOf.get(ch);
    if (!o.texture || !g || g.length < 2) return ch;
    const w = g.map((c) => count.get(c) ?? 0),
      sum = w.reduce((a, b) => a + b, 0);
    if (!sum) return ch;
    let t = hash(x, y, z) * sum;
    for (let i = 0; i < g.length; i++) if ((t -= w[i]) < 0) return g[i];
    return ch;
  };
  // 線・目の光の奥を埋める色: 正面の絵で、まわり（3 ドット以内）の塗りでない色。無ければ体
  const fillChar = (view: View, x: number, y: number, z: number) => {
    const [c0, r0] = proj[view](x, y, z),
      rows = rowsOf[view];
    for (let rad = 1; rad <= 3; rad++) {
      const n = new Map<string, number>();
      for (let dr = -rad; dr <= rad; dr++)
        for (let dc = -rad; dc <= rad; dc++) {
          const ch = rows[r0 + dr]?.[c0 + dc];
          if (!ch || ch === "." || flatChar(ch)) continue;
          n.set(ch, (n.get(ch) ?? 0) + 1);
        }
      if (n.size) return [...n.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
    return byCount[0];
  };

  // 4. 塗る。外に出ている面は、その面が向いている絵の色。
  //    中は、上の層が細い所で見えるので、正面の色を奥へのばすと帽子のマークなどがうしろ・上から透ける。中の塗り方は下で
  const vox = new Vox(W, L, H);
  /** 目・線の面の奥の色 */
  const under = new Map<number, number>();
  const extreme = (view: View, x: number, y: number, z: number) => {
    const [dx, dy, dz] = AXIS[view];
    for (let i = 1; ; i++) {
      const nx = x + dx * i,
        ny = y + dy * i,
        nz = z + dz * i;
      if (!occ.inside(nx, ny, nz)) return true;
      if (occ.get(nx, ny, nz)) return false;
    }
  };
  for (let z = 0; z < H; z++)
    for (let y = 0; y < L; y++)
      for (let x = 0; x < W; x++) {
        if (!occ.get(x, y, z)) continue;
        const inner = () => {
          const ch = charAt("front", x, y, z);
          return flatChar(ch) ? fillChar("front", x, y, z) : ch;
        };
        if (!occ.surface(x, y, z)) continue;
        const n = normalAt(occ, x, y, z);
        const seen = (Object.keys(AXIS) as View[]).filter((k) => extreme(k, x, y, z));
        let view: View | null = null;
        // 正面の目・口はかならず正面の絵（顔がくずれない）
        if (seen.includes("front") && flatChar(charAt("front", x, y, z))) view = "front";
        else {
          let best = -Infinity;
          for (const k of seen.length ? seen : (Object.keys(AXIS) as View[])) {
            const d = AXIS[k][0] * n[0] + AXIS[k][1] * n[1] + AXIS[k][2] * n[2];
            if (d > best) [best, view] = [d, k];
          }
        }
        if (!view) {
          vox.set(x, y, z, index[inner()]);
          continue;
        }
        let ch = charAt(view, x, y, z);
        if (ch === "k" && !seen.includes(view)) ch = fillChar(view, x, y, z);
        if (flatChar(ch)) {
          vox.set(x, y, z, index[ch], 1);
          under.set(vox.idx(x, y, z), index[fillChar(view, x, y, z)]);
          continue;
        }
        vox.set(x, y, z, index[view === "front" ? ch : pick(ch, x, y, z)]);
      }
  // 中: その列（真上から見て同じ所）の一番上の面の色。スプライトスタッキングでは、中の色は上の層のすきまから「上から見えた色」として出る
  for (let y = 0; y < L; y++)
    for (let x = 0; x < W; x++) {
      let top = -1;
      for (let z = H - 1; z >= 0; z--) {
        if (!occ.get(x, y, z)) {
          top = -1;
          continue;
        }
        if (top < 0) top = vox.idx(x, y, z);
        if (!vox.get(x, y, z)) vox.set(x, y, z, under.get(top) ?? vox.c[top]);
      }
    }
  return { vox, palette };
}

/** まわり半径 2 の詰まり具合から出した面の向き（render.ts の shadeAt と同じ考え方） */
function normalAt(v: Vox, x: number, y: number, z: number): [number, number, number] {
  let nx = 0,
    ny = 0,
    nz = 0;
  for (let dz = -2; dz <= 2; dz++)
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        if ((!dx && !dy && !dz) || !v.get(x + dx, y + dy, z + dz)) continue;
        nx -= dx;
        ny -= dy;
        nz -= dz;
      }
  const n = Math.hypot(nx, ny, nz) || 1;
  return [nx / n, ny / n, nz / n];
}

/** 近い色（陰影の段）を同じ仲間にまとめる。文字 → 仲間の文字の並び */
function shadeGroups(colors: Record<string, RGB>, chars: string[]): Map<string, string[]> {
  const parent = new Map(chars.map((c) => [c, c]));
  const find = (c: string): string => (parent.get(c) === c ? c : find(parent.get(c) as string));
  const dist = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const a of chars)
    for (const b of chars) if (a < b && dist(colors[a], colors[b]) <= SHADE_NEAR) parent.set(find(a), find(b));
  const groups = new Map<string, string[]>();
  for (const c of chars) groups.set(find(c), [...(groups.get(find(c)) ?? []), c]);
  return new Map(chars.map((c) => [c, groups.get(find(c)) as string[]]));
}

/** 0〜1 の決まった乱数（同じ場所はいつも同じ色） */
function hash(x: number, y: number, z: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
