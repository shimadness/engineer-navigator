// .vox（またはコードで作ったボクセル）を「元の形」にして、歩き・まばたき・笑顔のコマを作る（純ロジック）。
// 足 = 2番の色で下のほうにあるボクセル（legs のキャラだけ）。足がなければ、歩くときは縮んだり伸びたりする。
// 目と口 = 顔の正面に出ている 4/5/7 番のかたまり（上の2つが目、口は目の下で目の幅の中）。目が1つのキャラは表情を変えない。

import { Vox, COLOR, isFacePaint, type Palette } from "./vox";
import { bake, type Stack } from "./render";

export type Expr = "n" | "b" | "s"; // ふつう / まばたき / 笑顔
/** -1 = 立ち、0〜3 = 歩きのコマ */
export type Step = -1 | 0 | 1 | 2 | 3;

type Comp = { cells: [number, number][]; x0: number; x1: number; z0: number; z1: number; cx: number; cz: number };
export type FaceInfo = { legTop: number; eyes: [Comp, Comp] | null; mouth: Comp | null };

export function analyze(v: Vox, legs = true): FaceInfo {
  let legTop = -1,
    front = 0;
  for (let z = 0; z < v.h; z++)
    for (let y = 0; y < v.d; y++)
      for (let x = 0; x < v.w; x++) {
        const c = v.get(x, y, z);
        if (!c) continue;
        if (legs && c === COLOR.sub && z < v.h * 0.4) legTop = Math.max(legTop, z);
        front = Math.max(front, y);
      }
  const cell = new Set<string>();
  for (let z = legTop + 1; z < v.h; z++)
    for (let x = 0; x < v.w; x++) {
      const y = v.front(x, z);
      if (y < 0) continue;
      const c = v.get(x, y, z);
      if ((c === COLOR.line || c === COLOR.eyeLight || c === COLOR.mouth) && y >= front - 3) cell.add(`${x},${z}`);
    }
  // かたまり（diag = 斜めもつながりとみなすか）
  const compsOf = (diag: boolean, set: Set<string> = cell): Comp[] => {
    const comps: Comp[] = [],
      seen = new Set<string>();
    for (const k of set) {
      if (seen.has(k)) continue;
      const cells: [number, number][] = [],
        q = [k];
      seen.add(k);
      while (q.length) {
        const cur = q.pop() as string;
        const [x, z] = cur.split(",").map(Number);
        cells.push([x, z]);
        for (let dx = -1; dx <= 1; dx++)
          for (let dz = -1; dz <= 1; dz++) {
            if (!diag && dx && dz) continue;
            const n = `${x + dx},${z + dz}`;
            if (set.has(n) && !seen.has(n)) {
              seen.add(n);
              q.push(n);
            }
          }
      }
      const xs = cells.map((c) => c[0]),
        zs = cells.map((c) => c[1]);
      comps.push({
        cells,
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        z0: Math.min(...zs),
        z1: Math.max(...zs),
        cx: xs.reduce((a, b) => a + b, 0) / xs.length,
        cz: zs.reduce((a, b) => a + b, 0) / zs.length,
      });
    }
    return comps.sort((a, b) => b.cz - a.cz);
  };
  // 目は黒目（線の色）を含むかたまり。白だけのかたまり（帽子の水玉・光）を目にすると、帽子がまばたきする
  const hasLine = (c: Comp) => c.cells.some(([x, z]) => v.get(x, v.front(x, z), z) === COLOR.line);
  // 同じ高さで左右に離れた 2 つ。いくつもあるときは、目の光（白）があるほう → 大きいほう（眉・触角の付け根の点より目）→ 上。
  // 下のほう（高さの 3 割より下）は足なので目にしない
  const pairOf = (cs: Comp[]): { eyes: [Comp, Comp]; score: number } | null => {
    let best: [Comp, Comp] | null = null,
      score = -1;
    for (let i = 0; i < cs.length; i++)
      for (let j = i + 1; j < cs.length; j++) {
        const [a, b] = [cs[i], cs[j]];
        if (Math.abs(a.cz - b.cz) > 1.5 || Math.abs(a.cx - b.cx) < 3 || Math.min(a.cz, b.cz) < v.h * 0.3) continue;
        const lit = (c: Comp) => c.cells.some(([x, z]) => v.get(x, v.front(x, z), z) === COLOR.eyeLight);
        const s = (lit(a) && lit(b) ? 1000 : 0) + Math.min(a.cells.length, b.cells.length);
        if (s > score) [best, score] = [[a, b], s];
      }
    return best ? { eyes: best, score } : null;
  };
  const find = (cs: Comp[]) => pairOf(cs.filter(hasLine)) ?? pairOf(cs);
  let comps = compsOf(true),
    hit = find(comps);
  // 光のある目の組が見つからないとき（目と口が斜めにつながって 1 つになっている宇宙人など）は、斜めを切って探し直す
  if (!hit || hit.score < 1000) {
    const c4 = compsOf(false),
      h4 = find(c4);
    if (h4 && h4.score >= 1000) [comps, hit] = [c4, h4];
  }
  const eyes = hit?.eyes ?? null;
  return { legTop, eyes, mouth: eyes ? mouthOf(eyes) : null };

  /** 口 = 目の下で、目の幅（左の目の左はし〜右の目の右はし）の中にあるもの。
   *  画面のふち・あごの線のように目より広い線は口にしない（笑うとふち全体が口の色になる） */
  function mouthOf(e: [Comp, Comp]): Comp | null {
    const [l, r] = e[0].cx < e[1].cx ? e : [e[1], e[0]];
    const x0 = l.x0,
      x1 = r.x1,
      gap = r.cx - l.cx,
      mid = (l.cx + r.cx) / 2;
    const zTop = Math.min(l.z0, r.z0) - 1,
      zBot = zTop - Math.round(gap);
    const eyeH = Math.max(l.z1 - l.z0, r.z1 - r.z0) + 1;
    const mine = new Set(e.flatMap((c) => c.cells.map(([x, z]) => `${x},${z}`)));
    const area = new Set<string>();
    for (const k of cell) {
      const [x, z] = k.split(",").map(Number);
      if (x >= x0 && x <= x1 && z <= zTop && z >= zBot && !mine.has(k)) area.add(k);
    }
    // 目の幅いっぱいに続く行は、ふち・あごの線なので外す
    for (let z = zBot; z <= zTop; z++) {
      let full = true;
      for (let x = x0; x <= x1 && full; x++) full = area.has(`${x},${z}`);
      if (full) for (let x = x0; x <= x1; x++) area.delete(`${x},${z}`);
    }
    // 白だけ（歯・おなか）は口にしない。下のほう（足）も口にしない。目と目のあいだにあるもの
    const ok = compsOf(true, area).filter(
      (c) =>
        c.cells.some(([x, z]) => {
          const col = v.get(x, v.front(x, z), z);
          return col === COLOR.line || col === COLOR.mouth;
        }) &&
        c.cz >= v.h * 0.2 &&
        Math.abs(c.cx - mid) < gap / 2,
    );
    if (!ok.length) return null;
    // 一番上（目に近い）もの。同じ高さに並んだかけら（波線の口）はまとめる
    const top = ok[0];
    const parts = ok.filter((c) => c.z0 <= top.z1 && c.z1 >= top.z0);
    const zMax = Math.max(...parts.map((c) => c.z1)),
      zMin = zMax - Math.max(2, eyeH) + 1; // 口の高さは目くらいまで（下に続くあごの線は入れない）
    const cells = parts.flatMap((c) => c.cells).filter(([, z]) => z >= zMin);
    const xs = cells.map((c) => c[0]),
      zs = cells.map((c) => c[1]);
    return {
      cells,
      x0: Math.min(...xs),
      x1: Math.max(...xs),
      z0: Math.min(...zs),
      z1: Math.max(...zs),
      cx: xs.reduce((a, b) => a + b, 0) / xs.length,
      cz: zs.reduce((a, b) => a + b, 0) / zs.length,
    };
  }
}

/** 顔の範囲（目・口・ほっぺ）を1枚の平らな面にそろえる。丸い面のままだと列ごとに高さがずれて目が崩れる */
export function flattenFace(v: Vox, A: FaceInfo): Vox {
  if (!A.eyes) return v;
  const [e0, e1] = A.eyes;
  const zLo = (A.mouth ? A.mouth.z0 : Math.min(e0.z0, e1.z0)) - 1,
    zHi = Math.max(e0.z1, e1.z1) + 1;
  let xLo = Math.min(e0.x0, e1.x0) - 1,
    xHi = Math.max(e0.x1, e1.x1) + 1;
  for (let z = zLo; z <= zHi; z++)
    for (let x = 0; x < v.w; x++) {
      const y = v.front(x, z);
      if (y >= 0 && v.get(x, y, z) === COLOR.cheek) {
        xLo = Math.min(xLo, x);
        xHi = Math.max(xHi, x);
      }
    }
  let yF = 0;
  for (let z = zLo; z <= zHi; z++) for (let x = xLo; x <= xHi; x++) yF = Math.max(yF, v.front(x, z));
  for (let z = zLo; z <= zHi; z++)
    for (let x = xLo; x <= xHi; x++) {
      const y = v.front(x, z);
      if (y < 0 || yF - y > 3) continue;
      if (y === yF) continue;
      const i = v.idx(x, y, z),
        c = v.c[i],
        f = v.f[i];
      // 塗り（目・口・模様）は一番手前にだけ置き、前に出した分は奥の体の色で埋める。
      // 塗りの色のまま伸ばすと、輪郭近くの目や線が横から見て棒・縦じまに見える
      // 塗りかどうか: 顔の色（4〜7）か、すぐ奥と色がちがう（正面だけの模様）
      const back = y > 0 ? v.get(x, y - 1, z) : 0;
      const under = back && back !== c ? (isFacePaint(back) ? COLOR.body : back) : f ? COLOR.body : c;
      for (let yy = y; yy < yF; yy++) v.set(x, yy, z, under, 0);
      v.set(x, yF, z, c, f);
    }
  return v;
}

function paintExpr(o: Vox, A: FaceInfo, expr: Expr, bob: number) {
  const cx = o.w / 2;
  if (A.eyes && expr !== "n") {
    for (const e of A.eyes) {
      for (const [x, z] of e.cells) o.paint(x, z + bob, COLOR.body, 0);
      const zm = e.z0 + ((e.z1 - e.z0) >> 1) + bob;
      if (expr === "b") {
        for (let x = e.x0; x <= e.x1; x++) o.paint(x, zm, COLOR.line);
      } else {
        const xs: number[] = [];
        for (let x = e.x0; x <= e.x1; x++) xs.push(x);
        while (xs.length < 3) {
          if (e.cx < cx) xs.unshift(xs[0] - 1);
          else xs.push(xs[xs.length - 1] + 1);
        }
        const m = (xs.length - 1) / 2;
        xs.forEach((x, i) => o.paint(x, Math.max(zm, zm + 1 - Math.round(Math.abs(i - m))), COLOR.line));
      }
    }
  }
  if (A.mouth && expr === "s") {
    const mo = A.mouth;
    for (const [x, z] of mo.cells) o.paint(x, z + bob, COLOR.mouth);
    o.paint(mo.x0 - 1, mo.z1 + 1 + bob, COLOR.line);
    o.paint(mo.x1 + 1, mo.z1 + 1 + bob, COLOR.line);
  }
  return o;
}

/** 高さ方向に sq 倍する（1 未満で縮む・1 より大きいと伸びる） */
function stretchZ(o: Vox, sq: number): Vox {
  if (sq === 1) return o;
  const r = new Vox(o.w, o.d, Math.ceil(o.h * sq)),
    L = o.w * o.d;
  for (let z = 0; z < r.h; z++) {
    const zs = Math.floor((z + 0.5) / sq);
    if (zs >= o.h) break;
    r.c.set(o.c.subarray(zs * L, zs * L + L), z * L);
    r.f.set(o.f.subarray(zs * L, zs * L + L), z * L);
  }
  return r;
}

/** sq = 仕草の伸び縮み（立っているときの のび・ぴょん。1 = そのまま） */
export function animate(v: Vox, A: FaceInfo, step: Step, expr: Expr, legs: boolean, sq = 1): Vox {
  if (!legs || A.legTop < 0) {
    // 足のないキャラ：表情を描いてから、高さ方向に縮める／伸ばす（ぽよん）
    const o = paintExpr(v.clone(), A, expr, 0);
    const walk = step === 0 || step === 2 ? 0.88 : step === 1 || step === 3 ? 1.08 : 1;
    return stretchZ(o, walk * sq);
  }
  const bob = step === 1 || step === 3 ? 1 : 0,
    sw = step === 0 ? 1 : step === 2 ? -1 : 0,
    cx = v.w / 2;
  const o = new Vox(v.w, v.d + 4, v.h + 1);
  for (let z = 0; z < v.h; z++)
    for (let y = 0; y < v.d; y++)
      for (let x = 0; x < v.w; x++) {
        const c = v.get(x, y, z);
        if (!c) continue;
        const fl = v.f[v.idx(x, y, z)];
        if (c === COLOR.sub && z <= A.legTop) {
          const dy = (x + 0.5 < cx ? 1 : -1) * 2 * sw;
          o.set(x, y + 2 + dy, z, c, fl);
          if (bob && z === A.legTop) o.set(x, y + 2 + dy, z + 1, c, fl);
        } else o.set(x, y + 2, z + bob, c, fl);
      }
  return stretchZ(paintExpr(o, A, expr, bob), sq);
}

/** 表示用に整えたキャラ。コマ（Stack）は使うときに作ってキャッシュする */
export type Model = {
  vox: Vox;
  palette: Palette;
  legs: boolean;
  face: FaceInfo;
  stacks: Map<string, Stack>;
};

export function prepareModel(vox: Vox, palette: Palette, opts: { legs?: boolean; flatten?: boolean } = {}): Model {
  const legs = opts.legs ?? true;
  for (let i = 0; i < vox.c.length; i++) if (isFacePaint(vox.c[i])) vox.f[i] = 1;
  if (opts.flatten !== false) flattenFace(vox, analyze(vox, legs));
  return { vox, palette, legs, face: analyze(vox, legs), stacks: new Map() };
}

/** パレットを一部差し替えた色違い（1=体・2=サブ色など）を作るときは palette を渡す */
const palKeys = new WeakMap<Palette, string>();
const palKey = (p: Palette) => {
  let k = palKeys.get(p);
  if (k === undefined) {
    k = p.join(",");
    palKeys.set(p, k);
  }
  return k;
};

export function modelStack(m: Model, step: Step = -1, expr: Expr = "n", palette: Palette = m.palette, sq = 1): Stack {
  const key = `${step}|${expr}|${palKey(palette)}|${sq}`;
  let st = m.stacks.get(key);
  if (!st) {
    st = bake(animate(m.vox, m.face, step, expr, m.legs, sq), palette);
    m.stacks.set(key, st);
  }
  return st;
}
