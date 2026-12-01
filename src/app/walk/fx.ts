// おさんぽの画面演出（流れ星・虹・犬・鳥・ホタル・ちょうちょ、イベントに応える生き物、なでたときのハート）。
// 内部 320x180 の canvas に描く。2D（walk-canvas.tsx）と 3D（walk-island.tsx の上に重ねる canvas）で共用。

import { W, HORIZON, PATH_TOP, PET_X, PET_FOOT_Y } from "@/lib/walk/world";

/** 画面演出（環境イベント・イベント反応の生き物） */
export type Fx = { kind: string; born: number; x?: number; y?: number };

const RAINBOW = ["#ff6b6b", "#ffb347", "#ffd84d", "#6fbf73", "#5dade2", "#8d84c9"];

/** fx をひとつ描く。false を返したら寿命切れ（呼び出し側が捨てる） */
export function drawFx(
  ctx: CanvasRenderingContext2D,
  f: Fx,
  now: number,
  frame: number,
  /** ペットの足元（画面の点）。生き物の演出はここを中心に出す。省略時は 2D の立ち位置 */
  at: { x: number; y: number } = { x: PET_X, y: PET_FOOT_Y },
): boolean {
  const age = (now - f.born) / 1000;
  const petX = at.x,
    footY = at.y,
    pathTop = at.y - (PET_FOOT_Y - PATH_TOP);

  if (f.kind === "ryuusei" || f.kind === "eisei") {
    const slow = f.kind === "eisei";
    const dur = slow ? 2.6 : 1.4;
    if (age > dur) return false;
    const x = -20 + age * (slow ? 140 : 260);
    const y = 16 + age * (slow ? 8 : 30);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(Math.round(x), Math.round(y), 3, 2);
    for (let t = 1; t <= 4; t++) {
      ctx.fillStyle = `rgba(255,255,255,${0.5 - t * 0.1})`;
      ctx.fillRect(Math.round(x) - t * 5, Math.round(y) - t * (slow ? 0 : 1), 4, 1);
    }
    return true;
  }
  if (f.kind === "niji") {
    const dur = 5;
    if (age > dur) return false;
    const a = Math.min(1, age) * (age > dur - 1 ? dur - age : 1) * 0.55;
    const cx = W / 2;
    const cy = HORIZON + 46;
    ctx.globalAlpha = a;
    RAINBOW.forEach((c, i) => {
      const r = 118 - i * 4;
      ctx.fillStyle = c;
      for (let x = cx - r; x <= cx + r; x += 3) {
        const dy = Math.sqrt(Math.max(0, r * r - (x - cx) * (x - cx)));
        const y = cy - dy;
        if (y < HORIZON + 8) ctx.fillRect(Math.round(x), Math.round(y), 3, 4);
      }
    });
    ctx.globalAlpha = 1;
    return true;
  }
  if (f.kind === "inu") {
    if (age > 6.5) return false;
    const x = W + 20 - age * 66;
    const y = footY - 9;
    const step = frame % 2;
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(Math.round(x) - 1, footY - 1, 16, 2);
    ctx.fillStyle = "#8a5a34";
    ctx.fillRect(Math.round(x), y, 13, 5); // 胴
    ctx.fillRect(Math.round(x) - 4, y - 3, 6, 5); // 顔（進行方向＝左）
    ctx.fillRect(Math.round(x) - 4, y - 5, 2, 3); // 耳
    ctx.fillRect(Math.round(x) + 12, y - 2 + (step ? 1 : 0), 3, 2); // しっぽ
    ctx.fillStyle = "#6e4426";
    ctx.fillRect(Math.round(x) + 1 + step, y + 5, 2, 4);
    ctx.fillRect(Math.round(x) + 9 - step, y + 5, 2, 4);
    ctx.fillStyle = "#12235f";
    ctx.fillRect(Math.round(x) - 3, y - 2, 1, 1); // 目
    return true;
  }
  if (f.kind === "tori") {
    if (age > 7) return false;
    ctx.fillStyle = "#3a4462";
    for (let i = 0; i < 5; i++) {
      const x = W + 30 - age * 58 + i * 15;
      const y = 26 + (i % 2) * 5 + Math.sin(age * 3 + i) * 3;
      const flap = (frame + i) % 2;
      ctx.fillRect(Math.round(x), Math.round(y), 2, 1);
      ctx.fillRect(Math.round(x) - 2, Math.round(y) - flap, 2, 1);
      ctx.fillRect(Math.round(x) + 2, Math.round(y) - flap, 2, 1);
    }
    return true;
  }
  if (f.kind === "hotaru") {
    if (age > 8) return false;
    for (let i = 0; i < 6; i++) {
      const x = 50 + i * 44 + Math.sin(age * 0.9 + i * 2) * 10;
      const y = pathTop - 16 + Math.cos(age * 1.3 + i) * 9;
      if (Math.floor(age * 3 + i) % 3 === 2) continue; // 明滅
      ctx.fillStyle = "rgba(220,255,140,0.25)";
      ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 4, 4);
      ctx.fillStyle = "#d8ff7a";
      ctx.fillRect(Math.round(x), Math.round(y), 2, 2);
    }
    return true;
  }
  if (f.kind === "chou") {
    if (age > 8) return false;
    const colors = ["#ffffff", "#ffd84d", "#f7b2cd"];
    for (let i = 0; i < 3; i++) {
      const x = petX + 16 + Math.sin(age * 1.4 + i * 2.1) * 30;
      const y = pathTop - 22 + Math.cos(age * 1.9 + i) * 10;
      const open = (frame + i) % 2 === 0;
      ctx.fillStyle = colors[i];
      ctx.fillRect(Math.round(x) - (open ? 2 : 1), Math.round(y), open ? 2 : 1, 2);
      ctx.fillRect(Math.round(x) + 1, Math.round(y), open ? 2 : 1, 2);
    }
    return true;
  }
  if (f.kind === "trig-koumori") {
    if (age > 2) return false;
    ctx.fillStyle = "#3a3454";
    for (let i = 0; i < 4; i++) {
      const x = petX + 30 + (i - 1.5) * age * 46;
      const y = pathTop - 26 - age * 46 + (i % 2) * 6;
      const flap = (frame + i) % 2;
      ctx.fillRect(Math.round(x), Math.round(y), 2, 2);
      ctx.fillRect(Math.round(x) - 2, Math.round(y) - flap, 2, 1);
      ctx.fillRect(Math.round(x) + 2, Math.round(y) - flap, 2, 1);
    }
    return true;
  }
  if (f.kind === "trig-hato") {
    if (age > 2.5) return false;
    ctx.fillStyle = "#9aa2b5";
    for (let i = 0; i < 3; i++) {
      const x = petX + 26 + age * 50 + i * 8;
      const y = pathTop - 8 - age * 40 - i * 5;
      const flap = (frame + i) % 2;
      ctx.fillRect(Math.round(x), Math.round(y), 3, 2);
      ctx.fillRect(Math.round(x) - 2, Math.round(y) - flap, 2, 1);
      ctx.fillRect(Math.round(x) + 3, Math.round(y) - flap, 2, 1);
    }
    return true;
  }
  if (f.kind === "hearts") {
    // なでたときのハート（ペットの頭上からふわっと昇って消える）
    if (age > 1.6) return false;
    const ox = f.x ?? petX;
    const oy = f.y ?? footY - 50;
    ctx.globalAlpha = Math.max(0, 1 - age / 1.6);
    for (let i = 0; i < 3; i++) {
      const t = age - i * 0.18;
      if (t < 0) continue;
      const x = Math.round(ox + (i - 1) * 12 + Math.sin(t * 5 + i) * 3);
      const y = Math.round(oy - t * 26 - (i === 1 ? 6 : 0));
      ctx.fillStyle = "#ff5fa2";
      ctx.fillRect(x, y, 2, 2);
      ctx.fillRect(x + 3, y, 2, 2);
      ctx.fillRect(x - 1, y + 1, 7, 2);
      ctx.fillRect(x, y + 3, 5, 1);
      ctx.fillRect(x + 1, y + 4, 3, 1);
      ctx.fillRect(x + 2, y + 5, 1, 1);
      ctx.fillStyle = "#ffd1e6";
      ctx.fillRect(x, y + 1, 1, 1);
    }
    ctx.globalAlpha = 1;
    return true;
  }
  if (f.kind === "trig-batta") {
    if (age > 1.6) return false;
    const x = petX + 28 + age * 70;
    const y = pathTop - 3 - Math.abs(Math.sin(age * 7)) * 13;
    ctx.fillStyle = "#5f9e4a";
    ctx.fillRect(Math.round(x), Math.round(y), 3, 2);
    return true;
  }
  if (f.kind === "trig-gyogun") {
    if (age > 5) return false;
    const colors = ["#ff9a3e", "#ffd75e", "#6fd8c9"];
    for (let i = 0; i < 8; i++) {
      const ang = age * 1.8 + i * 0.785;
      const x = petX + Math.cos(ang) * 34;
      const y = footY - 26 + Math.sin(ang) * 13;
      ctx.fillStyle = colors[i % 3];
      ctx.fillRect(Math.round(x), Math.round(y), 5, 2);
      ctx.fillRect(Math.round(x) + (Math.cos(ang + 1.6) > 0 ? -2 : 5), Math.round(y), 2, 3);
    }
    return true;
  }
  if (f.kind === "trig-kanketsusen") {
    if (age > 2.4) return false;
    const hgt = Math.sin(Math.min(1, age / 0.5) * Math.PI * 0.5) * 46;
    const x = petX + 30;
    ctx.fillStyle = "rgba(223,230,242,0.85)";
    ctx.fillRect(x, Math.round(pathTop - hgt), 5, Math.round(hgt));
    ctx.fillStyle = "rgba(223,230,242,0.55)";
    ctx.fillRect(x - 3, Math.round(pathTop - hgt * 0.7), 3, Math.round(hgt * 0.7));
    ctx.fillRect(x + 5, Math.round(pathTop - hgt * 0.8), 3, Math.round(hgt * 0.8));
    return true;
  }
  // 視覚なしイベント（夕焼け・雷宿り・朝もや）は即おわり
  return false;
}
