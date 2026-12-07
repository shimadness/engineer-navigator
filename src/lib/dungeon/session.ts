// 探索の状態機械（松）。コマンドのたびにサーバーがここを回して次の状態を作る。
//
// 【設計の芯】
//  - 判定は全部サーバー。クライアントはコマンド名しか送らない（改ざん耐性）。
//  - HPは潜行のあいだ持ち越す。だから緊張は「この戦闘に勝てるか」ではなく
//    「まだ進めるか、ここで引き返すか」になる＝判断がゲーム性の核。
//  - **敗走しても戦利品は持ち帰れる**。手ぶらで終わる体験を構造的に無くすため
//    （初回の潜行が面白くない最大の原因が「48.9%が手ぶら」だった）。
//  - 初回の潜行は宝箱を確定で出す。「持ち帰る楽しさ」を必ず1回は体験させる。
//  - 戦闘は「問いに答えて倒す」。問いの選定はDBが要るので session-actions が行い、
//    ここは askQuestion で受け取った問いを状態に載せて、正誤の結果を解決するだけ。

import {
  MONSTERS,
  TRAPS,
  RESTS,
  GADGETS,
  MIMIC_RATE,
  type Rarity,
} from "./content";
import { FOODS, rollFood, foodById, type FoodId } from "@/lib/pets/foods";
import {
  generateFloor,
  isOpen,
  markSeen,
  findEvent,
  cellKey,
  DIRS,
  type CellKind,
  type Facing,
  type FloorMap,
} from "./map";
import {
  foeStats,
  resolveAnswer,
  resolveTurn,
  type BattleCommand,
  type BattleLog,
  type Fighter,
  type Foe,
  type PendingQuestion,
  type Rng,
  type TurnResult,
} from "./battle";

/** 1回の潜行で進める最大の階数（1階=迷路1つ・8〜12手。日課として重くなりすぎない上限） */
export const MAX_FLOORS = 5;
/** 階段を降りるごとに深くなる深度 */
export const DESCEND_DEPTH = 2;
/** ボスが現れうる最小の深度。育ちきっていなくても山場に会えるよう浅めに置く */
export const BOSS_MIN_DEPTH = 5;
/** 階ごとにボスが階段の前に立つ確率 */
const BOSS_RATE = 0.4;
const FOOD_DROP_RATE = 0.5;
/** この深度より浅い雑魚戦は、一定確率で ○×高速ラウンドになる */
export const RAPID_MAX_DEPTH = 4;
const RAPID_RATE = 0.5;
/** どうぐ（ごはん）1つの回復量は最大HPのこの割合 */
const HEAL_RATIO = 0.3;

export type Phase =
  | "INTRO" // 出発（次へ で最初の階へ）
  | "EXPLORE" // 迷路を歩いている（move 待ち）
  | "EVENT" // イベントの結果を読んでいる（次へ で探索に戻る）
  | "BATTLE" // 戦闘中（コマンド待ち）
  | "CHOICE" // 階段で: 降りる／まだ探索／帰る
  | "END"; // 決着

export type DiveState = {
  floor: number; // 何階ぶん進んだか（MAX_FLOORSで打ち止め）
  depth: number; // 到達深度
  baseDepth: number;
  hp: number;
  maxHp: number;
  sp: number;
  maxSp: number;
  atk: number;
  def: number;
  shieldLeft: number; // 週報の盾（敗走を1回だけ無効化）
  charms: number; // 知恵の護符（AIメンターに相談した日に持てる・HP全快）
  items: FoodId[]; // 潜行中に使えるごはん
  gotGadgets: string[];
  gotFoods: string[];
  foe: Foe | null;
  /** いまの階の迷路（一人称探索）。INTRO/END では null のことがある */
  map: FloorMap | null;
  /** この潜行で出した問い（"bank:<id>" / "riddle:<id>"）。同じ問いは二度出さない */
  askedIds: string[];
  /** 直前に出した歩行中の一言（同じ文を続けない） */
  lastStroll?: number;
  /** 直前に遭遇した敵（同じ敵を続けない） */
  lastFoeId?: string;
  phase: Phase;
  /** 直前に起きたことの表示用ログ */
  logs: BattleLog[];
  /** 決着の種類 */
  ending: "escaped" | "defeated" | "cleared" | "limit" | null;
  bossDefeated: boolean;
  firstDive: boolean;
};

export type Choice = "descend" | "stay" | "leave";
export type Move = { dir: Facing; facing: Facing };

/**
 * 潜行の初期状態を作る。
 * 初回の潜行には「はじめての盾」を1枚渡す — 敗走しても終わりではないと
 * 最初に体験してもらうため（初対面でいきなり負けて終わると印象が悪い）。
 */
export function createDiveState(params: {
  baseDepth: number;
  stats: { maxHp: number; maxSp: number; atk: number; def: number };
  hasReportShield: boolean;
  firstDive: boolean;
  items: FoodId[];
  /** したく（その日の活動）で得た知恵の護符 */
  charms?: number;
}): DiveState {
  return {
    floor: 0,
    depth: params.baseDepth,
    baseDepth: params.baseDepth,
    hp: params.stats.maxHp,
    maxHp: params.stats.maxHp,
    sp: 0,
    maxSp: params.stats.maxSp,
    atk: params.stats.atk,
    def: params.stats.def,
    shieldLeft: (params.hasReportShield ? 1 : 0) + (params.firstDive ? 1 : 0),
    charms: params.charms ?? 0,
    items: params.items,
    gotGadgets: [],
    gotFoods: [],
    foe: null,
    map: null,
    askedIds: [],
    phase: "INTRO",
    logs: [],
    ending: null,
    bossDefeated: false,
    firstDive: params.firstDive,
  };
}

// ---------------------------------------------------------------------------
// イベント生成
// ---------------------------------------------------------------------------

function pick<T extends { weight?: number }>(list: T[], rng: Rng): T {
  const total = list.reduce((s, i) => s + (i.weight ?? 1), 0);
  let r = rng() * total;
  for (const i of list) {
    r -= i.weight ?? 1;
    if (r <= 0) return i;
  }
  return list[list.length - 1];
}

function rollGadget(depth: number, rng: Rng) {
  const pool = GADGETS.filter((g) => !g.retired && !g.minGeneration);
  const base: Record<Rarity, number> = { N: 60, R: 30, SR: 9, SSR: 2, UR: 0.4 };
  const boost = Math.min(2.5, 1 + depth * 0.08);
  const weighted = pool.map((g) => ({
    ...g,
    weight: base[g.rarity] * (g.rarity === "N" ? 1 : boost),
  }));
  return pick(weighted, rng);
}

/**
 * 次の階へ。迷路を生成して探索（EXPLORE）に入る。
 * イベントはマスに事前配置され、踏んだ時に resolveCell が解決する。
 */
export function enterFloor(s: DiveState, rng: Rng): DiveState {
  const st = { ...s, logs: [] as BattleLog[] };
  st.floor += 1;

  // ボス: 一定より深く、まだ倒していなければ階段の前に立つ
  const bossPool = MONSTERS.filter((m) => m.boss && !m.retired);
  const boss =
    st.depth >= BOSS_MIN_DEPTH && !st.bossDefeated && bossPool.length > 0 && rng() < BOSS_RATE;

  st.map = generateFloor({ rng, boss, firstDive: st.firstDive && st.floor === 1 });
  st.foe = null;
  st.phase = "EXPLORE";
  st.logs = [
    {
      text:
        st.floor === 1
          ? `地下${st.depth}階。たいまつに火をつけた。階段を探そう。`
          : `暗い階段を降りた。地下${st.depth}階。`,
    },
  ];
  return st;
}

/** 歩いている時のフレーバー（イベントの無いマス）。たまにしか出さない */
export const STROLL_LINES = [
  "石の床が続いている。",
  "遠くで水の落ちる音がする。",
  "たいまつが小さく揺れた。",
  "壁に古いコメントが刻まれている。「// TODO: あとで直す」",
  "足元にセミコロンが落ちていた。",
  "どこかでファンの音がする。",
  "風が通った。この先に空間がある。",
  "壁の苔が「deprecated」の形に見える。",
  "足音がひとつ多い気がした。気のせいだ。",
  "床に古いログが散らばっている。読めない。",
  "遠くで扉の閉まる音。",
  "たいまつの油が減ってきた。",
];
/** 一言が出る確率。毎歩出すと「一歩ごとにイベント」に感じる */
const STROLL_RATE = 0.22;

/**
 * 迷路を1マス進む。壁なら何も起きない。
 * イベントのあるマスに入ったら解決して phase を進める（階段なら CHOICE）。
 */
export function doMove(s: DiveState, move: Move, rng: Rng): DiveState {
  if (s.phase !== "EXPLORE" || !s.map) return s;
  const [dx, dy] = DIRS[move.dir];
  const nx = s.map.x + dx;
  const ny = s.map.y + dy;
  if (!isOpen(s.map, nx, ny)) {
    return { ...s, map: { ...s.map, facing: move.facing }, logs: [{ text: "壁だ。" }] };
  }
  let map = markSeen({ ...s.map, x: nx, y: ny, facing: move.facing }, nx, ny);
  const st: DiveState = { ...s, map, logs: [] };
  const ev = findEvent(map, nx, ny);
  if (!ev) {
    // 何も無いマス。基本は黙って歩く（logs が空ならUIは前の表示を残す）
    if (rng() < STROLL_RATE) {
      let i = Math.floor(rng() * STROLL_LINES.length);
      if (i === s.lastStroll) i = (i + 1) % STROLL_LINES.length;
      st.lastStroll = i;
      st.logs = [{ text: STROLL_LINES[i] }];
    }
    return st;
  }
  if (ev === "STAIRS") {
    st.phase = "CHOICE";
    st.logs = [{ text: "下へ続く階段だ。" }];
    return st;
  }
  // 解決したイベントは消す
  const events = { ...map.events };
  delete events[cellKey(nx, ny)];
  map = { ...map, events };
  if (ev === "TREASURE") map = { ...map, opened: [...(map.opened ?? []), cellKey(nx, ny)] };
  return resolveCell({ ...st, map }, ev, rng);
}

/** マスのイベントを解決する。戦闘なら phase=BATTLE で止まる */
export function resolveCell(s: DiveState, kind: CellKind, rng: Rng): DiveState {
  const st = { ...s, logs: [] as BattleLog[] };

  if (kind === "BOSS") {
    const bossPool = MONSTERS.filter((m) => m.boss && !m.retired);
    // ボスの minDepth は深い階を想定した値なので、そこに届かない浅い潜行では
    // 「いちばん浅いボス」を出す（育ちきっていない人が山場に一度も会えないのを防ぐ）
    const eligible = bossPool.filter((m) => m.minDepth <= st.depth);
    const boss = eligible.length
      ? pick(eligible.map((m) => ({ ...m, weight: m.weight ?? 1 })), rng)
      : [...bossPool].sort((a, b) => a.minDepth - b.minDepth)[0];
    if (!boss) return resolveCell(st, "ENCOUNTER", rng);
    const fs = foeStats(st.depth, true);
    st.foe = {
      id: boss.id,
      name: boss.name,
      sprite: boss.sprite,
      boss: true,
      hp: fs.maxHp,
      maxHp: fs.maxHp,
      atk: fs.atk,
      def: fs.def,
    };
    st.phase = "BATTLE";
    st.logs = [{ text: boss.encounter, fx: "charge" }];
    return st;
  }

  if (kind === "ENCOUNTER") {
    // 同じ敵の連続は避ける（浅い階は候補が少なく、続くと単調に見える）
    const all = MONSTERS.filter((m) => !m.boss && !m.retired && m.minDepth <= st.depth);
    const pool = all.length > 1 ? all.filter((m) => m.id !== st.lastFoeId) : all;
    const mon = pick(pool.map((m) => ({ ...m, weight: m.weight ?? 1 })), rng);
    st.lastFoeId = mon.id;
    const fs = foeStats(st.depth, false);
    const rapid = st.depth < RAPID_MAX_DEPTH && rng() < RAPID_RATE;
    st.foe = {
      id: mon.id,
      name: mon.name,
      sprite: mon.sprite,
      boss: false,
      hp: fs.maxHp,
      maxHp: fs.maxHp,
      atk: fs.atk,
      def: fs.def,
      ...(rapid ? { rapid: true } : {}),
    };
    st.phase = "BATTLE";
    st.logs = [{ text: mon.encounter }];
    if (rapid) st.logs.push({ text: "○×で たたみかけてくる！" });
    return st;
  }

  if (kind === "TREASURE") {
    // 初回の最初の宝箱はミミックにしない（必ず何か持ち帰れる体験をさせる）
    const guaranteed = st.firstDive && st.gotGadgets.length === 0;
    if (!guaranteed && rng() < MIMIC_RATE) {
      st.logs = [
        { text: "宝箱を見つけた！開けてみると…", chest: { stage: "found" } },
        {
          text: "空っぽだ。「304 Not Modified」の文字だけが浮かんで消えた。",
          fx: "miss",
          chest: { stage: "open" },
        },
      ];
    } else {
      const g = rollGadget(st.depth, rng);
      st.gotGadgets = [...st.gotGadgets, g.id];
      const food = rng() < FOOD_DROP_RATE ? rollFood(st.depth, false) : null;
      st.logs = [
        { text: "宝箱を見つけた！開けてみると…", chest: { stage: "found" } },
        {
          text: `「${g.name}」を手に入れた！（${g.rarity}）`,
          fx: "heal",
          chest: {
            stage: "open",
            gadget: { name: g.name, sprite: g.sprite ?? `cat-${g.category}`, rarity: g.rarity, flavor: g.flavor },
          },
        },
      ];
      if (food) {
        st.gotFoods = [...st.gotFoods, food.id];
        st.items = [...st.items, food.id as FoodId];
        st.logs.push({ text: `すみに「${food.name}」も入っていた。`, fx: "heal" });
      }
    }
    st.phase = "EVENT";
    return st;
  }

  if (kind === "TRAP") {
    const trap = pick(
      TRAPS.filter((t) => !t.retired).map((t) => ({ ...t, weight: 1 })),
      rng
    );
    // 罠は「避けられる」ことがある。避けられなければHPを削る
    if (rng() < 0.35) {
      st.logs = [{ text: "……いやな よかんが する。" }, { text: trap.avoid, fx: "guard" }];
    } else {
      const dmg = Math.max(3, Math.round(st.maxHp * 0.12));
      st.hp = Math.max(1, st.hp - dmg);
      st.logs = [
        { text: "……いやな よかんが する。" },
        { text: trap.hit, fx: "hit", damage: dmg, target: "hero" },
      ];
    }
    st.phase = "EVENT";
    return st;
  }

  // REST
  const rest = pick(
    RESTS.filter((r) => !r.retired).map((r) => ({ ...r, weight: 1 })),
    rng
  );
  const heal = Math.round(st.maxHp * 0.25);
  const before = st.hp;
  st.hp = Math.min(st.maxHp, st.hp + heal);
  st.sp = Math.min(st.maxSp, st.sp + 1);
  st.logs = [
    { text: rest.text },
    { text: `HPが ${st.hp - before} かいふくした。`, fx: "heal", damage: st.hp - before, target: "hero" },
  ];
  st.phase = "EVENT";
  return st;
}

// ---------------------------------------------------------------------------
// コマンドの解決
// ---------------------------------------------------------------------------

/** 問いを状態に載せる（選定は session-actions が行う） */
export function askQuestion(s: DiveState, q: PendingQuestion): DiveState {
  if (!s.foe) return s;
  const key = `${q.source}:${q.id}`;
  return {
    ...s,
    foe: { ...s.foe, question: q },
    askedIds: s.askedIds.includes(key) ? s.askedIds : [...s.askedIds, key],
  };
}

/** 戦闘中の問いに答えられる状態か（問いが載っていない BATTLE は問いを選ぶ必要がある） */
export function needsQuestion(s: DiveState): boolean {
  return s.phase === "BATTLE" && !!s.foe && !s.foe.question;
}

function heroOf(st: DiveState): Fighter {
  return { name: "きみ", hp: st.hp, maxHp: st.maxHp, atk: st.atk, def: st.def };
}

/** 1ターンの結果を潜行の状態に反映する（勝敗・盾・戦利品・逃走） */
function applyTurn(s: DiveState, r: TurnResult, rng: Rng): DiveState {
  const st = { ...s };
  if (!st.foe) return st;
  st.hp = r.hero.hp;
  st.sp = r.sp;
  st.foe = r.foe;
  st.logs = r.logs;
  if (r.usedCharm) st.charms = Math.max(0, st.charms - 1);
  if (r.usedItem) {
    const i = st.items.indexOf(r.usedItem as FoodId);
    if (i >= 0) st.items.splice(i, 1);
    // 使ったぶんは持ち帰らない
    const j = st.gotFoods.indexOf(r.usedItem);
    if (j >= 0) st.gotFoods.splice(j, 1);
  }

  if (r.outcome === "win") {
    if (st.foe.boss) {
      st.bossDefeated = true;
      // ボスは大きな戦利品
      const g = rollGadget(st.depth + 4, rng);
      st.gotGadgets.push(g.id);
      const food = rollFood(st.depth, true);
      if (food) st.gotFoods.push(food.id);
      st.logs.push({ text: `ボスの宝から「${g.name}」を手に入れた！`, fx: "heal" });
      if (food) st.logs.push({ text: `「${food.name}」も見つけた。`, fx: "heal" });
    }
    st.foe = null;
    st.phase = "EVENT";
    return st;
  }

  if (r.outcome === "fled") {
    st.foe = null;
    st.depth = Math.max(1, st.depth - 1);
    st.phase = "EVENT";
    return st;
  }

  if (r.outcome === "lose") {
    if (st.shieldLeft > 0) {
      // 週報の盾: 一度だけ踏みとどまる
      st.shieldLeft -= 1;
      st.hp = Math.max(1, Math.round(st.maxHp * 0.35));
      st.foe = null;
      st.phase = "EVENT";
      st.logs.push({ text: "週報の盾が光った！ ぎりぎりで踏みとどまった。", fx: "guard" });
      return st;
    }
    // 敗走。ただし**戦利品は持ち帰れる**
    st.foe = null;
    st.phase = "END";
    st.ending = "defeated";
    return st;
  }

  // 続行。問いが片付いたなら外す（次の問いは session-actions が選ぶ）
  if (r.questionDone) st.foe = { ...st.foe, question: undefined };
  return st;
}

/**
 * 問いへの解答。正誤は呼び出し側（正解を知っているサーバー）が判定して渡す。
 * note は解説（正誤どちらでも、結果の直後に出す＝学びの瞬間を戦闘の中に置く）。
 */
export function doAnswer(
  s: DiveState,
  params: { correct: boolean; elapsedMs: number; note?: string | null },
  rng: Rng
): DiveState {
  if (!s.foe || s.phase !== "BATTLE" || !s.foe.question) return s;
  const r = resolveAnswer({
    hero: heroOf(s),
    foe: s.foe,
    sp: s.sp,
    correct: params.correct,
    elapsedMs: params.elapsedMs,
    rng,
  });
  if (params.note) {
    // 結果の一言（正解/まちがい）の直後に解説を挟む
    r.logs.splice(1, 0, { text: params.note });
  }
  return applyTurn(s, r, rng);
}

/** 解答以外の戦闘コマンド1回ぶん。決着したら phase を進める */
export function doBattle(
  s: DiveState,
  command: BattleCommand,
  rng: Rng,
  opts: { hintHide?: number[] } = {}
): DiveState {
  if (!s.foe || s.phase !== "BATTLE") return s;

  // どうぐは持っているごはんの先頭を使う
  const itemId = s.items[0];
  const def = itemId ? foodById(itemId) : null;
  const r = resolveTurn({
    hero: heroOf(s),
    foe: s.foe,
    sp: s.sp,
    command,
    rng,
    canFlee: !s.foe.boss,
    charms: s.charms,
    hintHide: opts.hintHide,
    item: def
      ? { id: def.id, name: def.name, heal: Math.round(s.maxHp * HEAL_RATIO) }
      : undefined,
  });
  return applyTurn(s, r, rng);
}

/**
 * 決着の締めの一言。ENDに遷移するときは必ずこれを出す。
 * 以前はログを空にしたままENDへ入る経路があり、メッセージ欄が空白のまま
 * 終わっていた（引き返した時は逆に直前のログがもう一度再生されていた）。
 */
function closingLogs(ending: NonNullable<DiveState["ending"]>): BattleLog[] {
  if (ending === "cleared") {
    return [{ text: "ボスを たおした！ むねを はって 帰ろう。", fx: "heal" }];
  }
  if (ending === "escaped") {
    return [{ text: "きょうは ここで 引き返す。ぶじが いちばん。" }];
  }
  return [{ text: "きょう すすめるのは ここまで。また こんど。" }];
}

/** 階段で: 降りる／まだ探索する／帰る。「帰る」は探索中いつでも選べる */
export function doChoice(s: DiveState, choice: Choice, rng: Rng): DiveState {
  let st = { ...s };
  if (choice === "leave") {
    if (st.phase !== "CHOICE" && st.phase !== "EXPLORE") return st;
    st.phase = "END";
    st.ending = st.bossDefeated ? "cleared" : "escaped";
    st.logs = closingLogs(st.ending);
    return st;
  }
  if (st.phase !== "CHOICE") return st;
  if (choice === "stay") {
    st.phase = "EXPLORE";
    st.logs = [{ text: "階段は あとにして、もう少し見てまわる。" }];
    return st;
  }
  // descend
  if (st.floor >= MAX_FLOORS) {
    st.phase = "END";
    st.ending = st.bossDefeated ? "cleared" : "limit";
    st.logs = closingLogs(st.ending);
    return st;
  }
  st.depth += DESCEND_DEPTH;
  st = enterFloor(st, rng);
  return st;
}

/**
 * 潜行の締め。何も持ち帰れなかった場合だけ、帰り道でひとつ拾わせる。
 * 「潜ったのに手ぶら」は潜る面白さが伝わらない最大の原因だったので、
 * 宝箱の当たり外れは残しつつ、最悪のケースだけを構造で潰す。
 */
export function finishDive(s: DiveState): DiveState {
  if (s.gotGadgets.length > 0 || s.gotFoods.length > 0) return s;
  const consolation = FOODS.find((f) => f.id === "onigiri") ?? FOODS[0];
  return {
    ...s,
    gotFoods: [...s.gotFoods, consolation.id],
    logs: [
      ...s.logs,
      {
        text: `帰り道、入口に「${consolation.name}」が落ちていた。持って帰ろう。`,
        fx: "heal",
      },
    ],
  };
}

/**
 * イベントを読み終えた → 探索に戻る。
 * ボスを倒しても探索は終わらない。「どこまで行くかは、きみが決める」ので、
 * 帰るかどうかも本人の選択に委ねる（探索中いつでも「帰る」が選べる）。
 * ボスを倒した潜行は、どの形で帰っても ending=cleared（ボス撃破の勲章）になる。
 */
export function doNext(s: DiveState): DiveState {
  const st = { ...s, logs: [] as BattleLog[] };
  if (!st.map) return st;
  st.phase = "EXPLORE";
  return st;
}

/**
 * 結果を読んでいる（EVENT）ところで、歩く・帰るが来た → 先に探索へ戻す（「つぎへ」は押さなくてよい）。
 * 結果の出来事はもう解決済みなので、戻すだけで何も起きない。EVENT でなければそのまま
 */
export function resumeFromEvent(s: DiveState): DiveState {
  return s.phase === "EVENT" && s.map ? doNext(s) : s;
}
