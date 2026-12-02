// PNG で受け取るキャラ（ペット・ダンジョンの敵）の 3D の原本の置き場所。起こすのは scripts/gen-png-vox.ts。
// ペットは支給の PNG の隣に置く（public/pets/<id>/normal.png と model.vox）。

/** ペットの 3D の原本 */
export const petVoxSrc = (speciesId: string) => `/pets/${speciesId}/model.vox`;
/** 敵の 3D の原本（id は PNG の名前。例: mon-typo） */
export const enemyVoxSrc = (id: string) => `/dungeon/vox/${id}.vox`;

/**
 * 手で直した・4 方向の絵から削り出した .vox（PNG から起こし直すと消える）。scripts/gen-png-vox.ts・gen-charmap-vox.ts・gen-alien-vox.ts は
 * --force でもこれを上書きしない。起こし直したいときは、ここから外してから実行する。
 */
export const HAND_MADE_VOX = new Set<string>([
  "/pets/taro-gaeru/model.vox", // 目を頭の上のこぶにした作り直し（2026-12-01）
  // 4 方向の削り出し（scripts/gen-four-view-vox.ts --apply。絵は scripts/four-view/pets.ts）
  "/pets/choco-boy/model.vox",
  "/pets/sushinchu-slime/model.vox",
  "/pets/omusubi-ghost/model.vox",
  "/pets/furuhon-ghost/model.vox",
]);
