"use client";

// おさんぽの 3D（島を一周する）。島の並べ方は src/lib/walk/island3d.ts、描画はホーム・マイホームと同じ StageScene。
// 2D（walk-canvas.tsx）と同じ区間の決まり（world.ts の biomeForSeg / propsForSegment）で歩く:
//   区間 1 つ = 島 1 周。区間の中の出会い（猫・自販機・宝箱…）は道の脇に立っていて、そこで立ち止まってひとこと。
//   一周して道しるべに戻ると、丸く暗転して次の島へ（3D の島がまだ無いビオームは飛ばす）。
// 足あとが一周の道に残るので、どこまで歩いたかが見て分かる。
// 天気の粒と、流れ星・鳥・ハートなどの演出は、2D と同じ 320x180 の絵を上に重ねて描く（fx.ts）。
// ただし通りすがりの犬だけは、重ねた絵だと島の外や木の上を横切ってしまうので、3D の犬が島の道を歩いてすれ違う（island3d.ts の passerAt）。

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StageScene, type StageControl } from "@/components/stage-scene";
import type { StageItem, StageLayout } from "@/lib/home/stage";
import type { Temper } from "@/lib/stack/gesture";
import {
  W,
  H,
  AMBIENT_EVENTS,
  FORCED_WEATHER,
  INDOOR_BIOMES,
  BIOME_LEN,
  biomeForSeg,
  drawWeather,
  findSegOf,
  hash,
  propsForSegment,
  setUnlockedBiomes,
  skyBands,
  type BiomeId,
} from "@/lib/walk/world";
import {
  AFTER_EVENT,
  ISLAND_3D,
  ISLE_GROUND_Z,
  WALK_SPEED_3D,
  genWalkVox,
  islandLayout,
  passerAt,
  routeAt,
} from "@/lib/walk/island3d";
import { faceOf } from "@/lib/stack/scene";
import type { TimeBucket, WeatherBucket } from "@/lib/walk/mutter";
import { isStatic } from "@/components/stack-sprite";
import { drawFx, type Fx } from "./fx";

const EVENT_PAUSE_MS = 4800;
const PET_PAUSE_MS = 2600;
const AMBIENT_FIRST_MS = 45000;
const AMBIENT_GAP_MS = 100000;
/** 通りすがりの犬が、ペットとの道のりがこれより近づいたら立ち止まって ひとこと */
const PASSER_NEAR = 14;
/** 生き物のイベントは動きで応える（2D と同じ） */
const TRIG = ["koumori", "hato", "batta", "gyogun", "kanketsusen"];

/** 3D の島があるか */
export function hasIsland(b: BiomeId | null | undefined) {
  return !!b && !!ISLAND_3D[b];
}

/** seg から先で、3D の島がある最初の区間 */
function builtFrom(seg: number) {
  for (let s = seg; s < seg + 400; s++) if (hasIsland(biomeForSeg(s))) return s;
  return seg;
}

/** 6 段の空（2D と同じ段々の空） */
const bandsCss = (bands: string[]) =>
  `linear-gradient(${bands.map((c, i) => `${c} ${((i * 100) / bands.length).toFixed(1)}% ${(((i + 1) * 100) / bands.length).toFixed(1)}%`).join(",")})`;

export function WalkIsland(props: {
  /** ペットの 3D（.vox） */
  petVox: string;
  petName: string;
  /** 性格（立ち止まったときの仕草の選びやすさ） */
  temper?: Temper;
  /** なでた回数（連番）。変わるたびに立ち止まって笑顔＋ハート */
  pettedAt: number;
  onPet: () => void;
  time: TimeBucket;
  weather: WeatherBucket;
  speedMul: number;
  unlocked?: BiomeId[];
  startBiome?: BiomeId | null;
  onBiomeChange?: (b: BiomeId) => void;
  onEvent?: (line: string, item?: string) => void;
  mutter: { text: string; special: boolean } | null;
}) {
  const propsRef = useRef(props);
  useEffect(() => {
    propsRef.current = props;
  });
  // 区間（＝島）。巡回順は開くたびに変わる（world.ts の WORLD_SEED）ので、決めるのはマウントしてから（SSR とずれないように）
  const [seg, setSeg] = useState<number | null>(null);
  const [startDir, setStartDir] = useState(1);
  const [intro, setIntro] = useState<{ x: number; y: number; z: number } | undefined>(undefined);
  const [opened, setOpened] = useState<string[]>([]);
  // 通りすがりの犬が島に出ているか（出ていない間は描かない。位置は毎コマ control.place で動かす）
  const [dogOn, setDogOn] = useState(false);
  const [at0] = useState(() => {
    if (typeof window === "undefined") return 0;
    const v = Number(new URLSearchParams(window.location.search).get("at"));
    return Number.isFinite(v) && v > 0 && v < 1 ? v : 0;
  });
  useEffect(() => {
    setUnlockedBiomes(propsRef.current.unlocked ?? []);
    const want =
      (new URLSearchParams(window.location.search).get("biome") as BiomeId | null) ?? propsRef.current.startBiome ?? null;
    const s = want && hasIsland(want) ? findSegOf(want) : null;
    setSeg(s ?? builtFrom(0));
  }, []);

  const lay = useMemo(() => {
    if (seg == null) return null;
    const b = biomeForSeg(seg);
    return islandLayout(b, propsForSegment(seg), seg * BIOME_LEN, BIOME_LEN);
  }, [seg]);

  useEffect(() => {
    if (lay) propsRef.current.onBiomeChange?.(lay.biome);
  }, [lay]);

  const ctl = useRef<StageControl>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);
  const skyRef = useRef<HTMLCanvasElement>(null);

  const layout = useMemo<StageLayout | null>(() => {
    if (!lay) return null;
    const pet: StageItem = {
      id: "pet",
      src: props.petVox,
      x: lay.route[0].x,
      y: lay.route[0].y,
      actor: true,
      shadow: 5,
      temper: props.temper,
      route: { pts: lay.route, speed: WALK_SPEED_3D * props.speedMul, start: at0 * lay.lapLen },
    };
    const sky = lay.sky ?? skyBands(props.time, lay.biome);
    return {
      ground: lay.ground,
      groundZ: ISLE_GROUND_Z,
      pitch: 0.55,
      portraitPitch: 0.62,
      centerY: 0.5,
      fitWidth: 150,
      startDir,
      follow: "pet",
      // 島が画面に収まらない狭い画面（スマホ）では、主役を強めに追う
      followK: window.innerWidth < 640 ? 0.8 : 0.4,
      trail: { id: "pet", color: lay.foot },
      sky: bandsCss(sky),
      items: [
        ...lay.items.map((it) => (opened.includes(it.id) && AFTER_EVENT[it.src] ? { ...it, src: AFTER_EVENT[it.src] } : it)),
        { id: "dog", src: "gen:wp:dog", x: 0, y: 0, shadow: 3, hidden: !dogOn },
        pet,
      ],
    };
  }, [lay, props.petVox, props.temper, props.speedMul, props.time, startDir, opened, at0, dogOn]);

  // ---- 歩いた道のりを見て、出会い・一周・演出を進める ----
  useEffect(() => {
    if (!lay) return;
    let raf = 0;
    const done = new Set<string>();
    let leaving = false;
    let lastPetted = propsRef.current.pettedAt;
    // 吹き出しの高さ: 歩きの上下（一歩ごとの跳ね）は拾わず、島を回るときのゆっくりした動きにだけついていく
    let footY = -1,
      headH = 0,
      narrow = false;
    // ?ambient=<id> で最初の環境イベントをすぐ・その種類に（見た目の確認・撮影用）
    const forceAmbient = new URLSearchParams(window.location.search).get("ambient");
    let nextAmbientAt = performance.now() + (forceAmbient ? 1500 : AMBIENT_FIRST_MS + Math.random() * 30000);
    /** 通りすがりの犬（島の道を向こうから歩いてくる）。from = 現れたときのペットの道のり */
    let dog: { from: number; t0: number; line: string; pause: boolean; met: boolean } | null = null;
    const fx: Fx[] = [];
    const still = isStatic();
    const g = fxRef.current?.getContext("2d") ?? null;
    const gw = skyRef.current?.getContext("2d") ?? null;

    /** ペットの足元（枠の中の px）と、上に重ねた 320x180 の絵の中の点 */
    const petAt = () => {
      const s = ctl.current?.screenOf("pet");
      const box = boxRef.current?.getBoundingClientRect(),
        wrap = wrapRef.current?.getBoundingClientRect();
      if (!s || !box || !wrap) return null;
      return {
        s,
        fx: {
          x: Math.round(((box.left + s.x - wrap.left) / wrap.width) * W),
          y: Math.round(((box.top + s.y - wrap.top) / wrap.height) * H),
        },
      };
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const p = propsRef.current;
      const c = ctl.current;
      const d = c?.progress("pet");
      const pa = petAt();
      // 吹き出し・「なでてみる」の位置（ペットについて回る）
      if (pa && boxRef.current) {
        boxRef.current.style.setProperty("--pet-x", `${pa.s.x}px`);
        footY = footY < 0 || Math.abs(pa.s.y - footY) > 40 ? pa.s.y : footY + (pa.s.y - footY) * 0.06;
        headH = Math.max(headH, pa.s.h); // 一番高いとき（跳ねた頭）にそろえる
        boxRef.current.style.setProperty("--pet-y", `${Math.round(footY)}px`);
        // 吹き出しが上で切れないよう、頭の位置は上から 92px より上にしない
        const top = Math.max(92, Math.round(footY - headH));
        boxRef.current.style.setProperty("--pet-top", `${top}px`);
        // 吹き出しが上の段（◀ ▶）の高さまで来るときは、ボタンの左で折り返す（境目で行き来しないよう幅を持たせる）
        narrow = narrow ? top < 182 : top < 166;
        boxRef.current.style.setProperty("--bubble-r", narrow ? "100px" : "12px");
      }
      // なでられた: 立ち止まって笑顔＋ハート
      if (p.pettedAt !== lastPetted) {
        lastPetted = p.pettedAt;
        c?.smile("pet");
        c?.hold("pet", PET_PAUSE_MS);
        if (pa) fx.push({ kind: "hearts", born: now, x: pa.fx.x + 14, y: pa.fx.y - Math.round((pa.s.h / (boxRef.current?.clientHeight || 1)) * H) + 6 });
      }
      if (c && d != null && !leaving) {
        // 出会い: 道の脇の小物の手前で立ち止まって ひとこと（拾い物はサーバーで付与）
        for (const ev of lay.events) {
          if (done.has(ev.id + ev.s) || d < ev.s - 2 || d > ev.s + 30) continue;
          done.add(ev.id + ev.s);
          c.hold("pet", EVENT_PAUSE_MS);
          p.onEvent?.(ev.event.lines[hash(Math.round(ev.s) + (seg ?? 0) * BIOME_LEN) % ev.event.lines.length], ev.event.item);
          if (TRIG.includes(ev.event.id)) fx.push({ kind: `trig-${ev.event.id}`, born: now });
          const it = lay.items.find((i) => i.id === ev.id);
          if (it && AFTER_EVENT[it.src]) setOpened((o) => [...o, ev.id]);
        }
        // 環境イベント（流れ星・虹・犬・鳥・ホタル・ちょうちょ…）。2D と同じ間隔・同じ条件
        if (!still && now > nextAmbientAt) {
          nextAmbientAt = now + AMBIENT_GAP_MS + Math.random() * 80000;
          const cands = AMBIENT_EVENTS.filter(
            (ev) =>
              ev.biomes.includes(lay.biome) &&
              (!ev.time || ev.time.includes(p.time)) &&
              (!ev.weather || ev.weather.includes(p.weather)),
          );
          const forced = forceAmbient ? cands.find((e) => e.id === forceAmbient) : undefined;
          if (cands.length > 0) {
            const ev = forced ?? cands[hash(now | 0) % cands.length];
            const line = ev.lines[hash((now | 0) * 7) % ev.lines.length];
            if (ev.id === "inu") {
              // 犬は 3D の島の道を歩かせる（2D の重ね絵だと島の外・木の上を横切ってしまう）。ひとことは すれ違うときに
              if (!dog) {
                dog = { from: d, t0: now, line, pause: !!ev.pause, met: false };
                setDogOn(true);
              }
            } else {
              p.onEvent?.(line);
              if (ev.pause) c.hold("pet", EVENT_PAUSE_MS);
              fx.push({ kind: ev.id, born: now });
            }
          }
        }
        // 通りすがりの犬: 道を逆向きに歩いて、ペットの横をすれ違う
        if (dog) {
          const q = passerAt(lay.route, dog.from, (now - dog.t0) / 1000);
          if (q.gone) {
            dog = null;
            c.place("dog", null);
            setDogOn(false);
          } else {
            c.place("dog", { x: q.x, y: q.y, face: faceOf(q.dx, q.dy), lift: Math.floor(now / 130) % 2 });
            if (!dog.met && Math.abs(q.s - d) < PASSER_NEAR) {
              dog.met = true;
              p.onEvent?.(dog.line);
              if (dog.pause) c.hold("pet", EVENT_PAUSE_MS);
            }
          }
        }
        // 一周した: 道しるべの前で丸く暗転 → 次の島へ
        if (d >= lay.lapLen) {
          leaving = true;
          c.hold("pet", 60000);
          const st = routeAt(lay.route, 0);
          const dir = c.dir();
          void c.fly({ x: st.x, y: st.y, z: ISLE_GROUND_Z + 8 }, "in").then(() => {
            setStartDir(dir);
            setIntro({ x: st.x, y: st.y, z: ISLE_GROUND_Z + 8 });
            setOpened([]);
            setDogOn(false);
            setSeg((s) => builtFrom((s ?? 0) + 1));
          });
        }
      }
      // 上に重ねる絵: 天気の粒（屋内では降らせない。雪山は雪）と演出
      if (g && gw) {
        g.clearRect(0, 0, W, H);
        gw.clearRect(0, 0, W, H);
        const frame = still ? 0 : Math.floor(now / 160);
        for (let i = fx.length - 1; i >= 0; i--) if (!drawFx(g, fx[i], now, frame, pa?.fx)) fx.splice(i, 1);
        if (!INDOOR_BIOMES.has(lay.biome)) drawWeather(gw, FORCED_WEATHER[lay.biome] ?? p.weather, still ? 0 : now);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lay, seg]);

  const tapPet = useCallback((id: string) => {
    if (id === "pet") propsRef.current.onPet();
  }, []);

  const m = props.mutter;
  return (
    <div ref={boxRef} className="absolute inset-0 [--bubble-r:12px] [--pet-top:40%] [--pet-x:50%] [--pet-y:70%]">
      {layout && (
        <div className="absolute inset-0">
        <StageScene
          key={seg ?? -1}
          ref={ctl}
          layout={layout}
          gen={genWalkVox}
          intro={intro}
          onActorTap={tapPet}
          className="h-full w-full"
        />
        </div>
      )}
      {/* 天気の粒（吹き出しの奥）と演出（ハート・生き物。吹き出しの手前）。2D と同じ 320x180 の絵。スマホの 4:3 では左右を切り落とす */}
      <div ref={wrapRef} className="pointer-events-none absolute inset-y-0 -left-[16.667%] w-[133.334%] sm:left-0 sm:w-full">
        <canvas ref={skyRef} width={W} height={H} className="absolute inset-0 h-full w-full" style={{ imageRendering: "pixelated" }} aria-hidden />
      </div>
      <div className="pointer-events-none absolute inset-y-0 -left-[16.667%] z-[2] w-[133.334%] sm:left-0 sm:w-full">
        <canvas ref={fxRef} width={W} height={H} className="absolute inset-0 h-full w-full" style={{ imageRendering: "pixelated" }} aria-hidden />
      </div>

      {/* キーボード・読み上げ用（指ではペットを直接タップする） */}
      <button
        type="button"
        onClick={props.onPet}
        className="sr-only focus:not-sr-only focus:absolute focus:bottom-2 focus:left-2 focus:z-30 focus:rounded focus:border-2 focus:border-line8 focus:bg-win focus:px-2 focus:text-[12px]"
      >
        {props.petName}を なでる
      </button>
      {props.pettedAt === 0 && (
        <span className="pointer-events-none absolute left-[var(--pet-x)] top-[calc(var(--pet-y)+6px)] z-10 -translate-x-1/2 whitespace-nowrap rounded border-2 border-line8 bg-win/90 px-1.5 font-pixel text-[9.5px] tracking-wide text-royal2">
          👆 なでてみる
        </span>
      )}

      {/* つぶやき窓（ペットの頭の上に、しっぽ付きで。ペットについて回る。回すボタンより奥） */}
      {m && (
        <div className="pointer-events-none absolute inset-0 z-[1]">
          {/* 幅は決めておく（ペットが横に動いても折り返しが変わって吹き出しの高さが跳ねないように） */}
          <div className="absolute bottom-[calc(100%-var(--pet-top)+10px)] left-[clamp(12px,calc(var(--pet-x)-44px),calc(100%-var(--bubble-r)-var(--bw)))] w-[var(--bw)] [--bw:min(18rem,calc(100%-12px-var(--bubble-r)))]">
            <div
              className={`relative w-fit max-w-full rounded-lg border-[2.5px] px-3 py-1.5 text-[13px] leading-snug shadow-hard-sm ${
                m.special ? "border-pinkhot bg-quotebg" : "border-line8 bg-win"
              }`}
            >
              <span className="font-pixel text-[10px] tracking-wide text-royal2">
                {props.petName}
                {m.special && <span className="ml-1 text-pinkhot">✨</span>}
              </span>
              <p className="mt-0.5 font-bold">{m.text}</p>
            </div>
          </div>
          <span
            className={`absolute bottom-[calc(100%-var(--pet-top)+4.5px)] left-[calc(var(--pet-x)-6px)] h-3 w-3 rotate-45 border-b-[2.5px] border-r-[2.5px] ${
              m.special ? "border-pinkhot bg-quotebg" : "border-line8 bg-win"
            }`}
          />
        </div>
      )}
    </div>
  );
}

