// The design size and geometry shared by the battle scenes.
export const W = 720;
export const H = 1280;
export const FAR_Y = 736, GROUND_Y = 40;

// The ranks are six grid units apart. Leave one standing fighter's height between
// neighbouring ranks, and keep the front feet clear of the raised centre navigation icon.
export const BATTLE_RANK_GAP = 192;
export function battleCellY(y: number): number {
  return 21 * H / 80 + (y - 21) * BATTLE_RANK_GAP / 6;
}

export function battleTerrain(width: number, height: number) {
  const scale = Math.min(width / W, height / H);
  const cover = Math.max(scale, height / (FAR_Y + 760 - 114));
  const base = -114 * cover;
  const front = 206 * scale + (height - H * scale) * .15;
  const ground = front - battleCellY(15) * scale;
  return { scale, ground, cover, base };
}

// what the original shows before anything has been passed (max_dun_id 0)
export const FIRST_STAGE = 10010;

// The battle map of a chapter. Only the first chapter's map (10008, data_drama_world_info) is in the release, so every chapter fights on it
// for now; when the other maps are packed this is the one place that maps a chapter to its picture.
export function chapterMap(_chapterId: number): number {
  return 10008;
}
