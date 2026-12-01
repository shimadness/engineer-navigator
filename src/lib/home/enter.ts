// ホームの島の家 ⇔ マイホームのリビングの行き来（純ロジック）。画面は island-stage.tsx（島）と living-scene.tsx（部屋）。
//   島の家をタップ → 家に寄って丸く暗転 → /home のリビング（島で向いていた向きのまま・丸く明ける）
//   リビングの「← 島へ」→ 手前へ寄って暗転 → ホームの島（家の前に主役が立っている・家から引いて明ける）
// 向きと「どこから来たか」は URL の from・dir で渡す（着いたら URL から消す）。方針: docs/design/myhome-3d-plan.md の 4

/** リビングの最初の向き（斜め見下ろし。島の正面から入ったときもこの向き） */
export const LIVING_START_DIR = 1;
const DIRS = 8;

/** URL の dir（0〜7 の整数）。それ以外は null */
export function parseDir(v: string | string[] | undefined): number | null {
  if (typeof v !== "string" || !/^[0-7]$/.test(v)) return null;
  return Number(v);
}

/** 島の向き → 部屋の向き。島を回していなければ（0）部屋は斜め（LIVING_START_DIR）。回した分だけ部屋も回っている */
export const roomDirFromIsland = (d: number) => (((d + LIVING_START_DIR) % DIRS) + DIRS) % DIRS;
/** 部屋の向き → 島の向き（roomDirFromIsland の逆） */
export const islandDirFromRoom = (d: number) => (((d - LIVING_START_DIR) % DIRS) + DIRS) % DIRS;

/** 島の家から入る先（リビングまでスクロールする） */
export const enterHomeHref = (islandDir: number) => `/home?from=island&dir=${islandDir}#living`;
/** リビングから島へ戻る先 */
export const backToIslandHref = (roomDir: number) => `/?from=home&dir=${islandDirFromRoom(roomDir)}`;

/** 着いた先で URL から消す（開き直しても暗転から始まらないように） */
export const ARRIVE_CLEAN = { home: "/home#living", island: "/" } as const;

/** 部屋の出入り口（手前の壁＝描かない壁のまん中）。入るときはここから引き、出るときはここへ寄る */
export const roomDoor = (room: { d: number }, groundZ: number) => ({ x: 0, y: room.d / 2 - 4, z: groundZ + 6 });

/** searchParams → 着いたときの情報（来ていなければ null） */
export function arrivalFrom(
  sp: Record<string, string | string[] | undefined>,
  from: "island" | "home",
): { dir: number } | null {
  if (sp.from !== from) return null;
  return { dir: parseDir(sp.dir) ?? 0 };
}
