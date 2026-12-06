// タップで数マス歩く（見下ろし 3D のダンジョン）。1 マスずつ session.ts の doMove を呼び、
// 出来事・壁・フェーズが変わった所で止める。1 マスずつ move を送るより往復を減らすため（docs/design/dungeon-3d-plan.md の段階 2）。
// 画面（dungeon-stage.tsx）は道を 2 マスずつ送る（歩いている途中のタッチで行き先を変えられるように）。区切って送っても、まとめて送っても結果は同じ。
// 判定は今までの 1 歩（doMove）と同じ。ここで新しい決まりは作らない。

import { doMove, type DiveState } from "./session";
import type { Facing } from "./map";
import type { Rng } from "./battle";

/** 1 回で歩ける歩数の上限（11×11 の迷路の端から端より長い） */
export const MAX_PATH = 24;

export const isFacing = (v: unknown): v is Facing => v === 0 || v === 1 || v === 2 || v === 3;

/**
 * dirs の向きに 1 マスずつ歩く。止まった所までの状態と、歩いたマスの列（今いたマスは含まない）を返す。
 * 途中の何も無いマスで出た一言は、最後のマスで何も出なければ残す（今の「歩いている間は前の表示を残す」と同じ見え方）
 */
export function walkPath(s: DiveState, dirs: Facing[], rng: Rng): { state: DiveState; walked: [number, number][] } {
  let st = s;
  const walked: [number, number][] = [];
  let stroll: DiveState["logs"] = [];
  for (const dir of dirs.slice(0, MAX_PATH)) {
    if (st.phase !== "EXPLORE" || !st.map) break;
    const before = st.map;
    const next = doMove(st, { dir, facing: dir }, rng);
    if (!next.map || (next.map.x === before.x && next.map.y === before.y)) {
      // 壁（サーバーとクライアントの迷路がずれた時だけ起きる）。向きだけ変えて止まる
      st = walked.length ? { ...next, logs: stroll } : next;
      break;
    }
    st = next;
    walked.push([next.map.x, next.map.y]);
    if (st.phase !== "EXPLORE") break;
    if (st.logs.length) stroll = st.logs;
  }
  if (st.phase === "EXPLORE" && !st.logs.length && stroll.length) st = { ...st, logs: stroll };
  return { state: st, walked };
}
