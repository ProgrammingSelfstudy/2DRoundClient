// The numbers every page shares: the design size and the campaign's fixed points.
export const W = 720;
export const H = 1280;
export const ROLE_LAYER_Y = 300;
export const FAR_Y = 736, GROUND_Y = 40;

export function hookFieldSize(width: number, height: number) {
  return { scale: Math.min(width / W, height / H), ground: height * ROLE_LAYER_Y / H };
}

// Forest 10008 has a 760-unit backdrop and a 114-unit transparent foreground edge.
// Put the middle rank (cell 21) on the dirt path at y=560 in the foreground artwork.
export function campaignTerrain(width: number, height: number) {
  const { scale } = hookFieldSize(width, height);
  const cover = Math.max(1, height / (FAR_Y + 760 - 114));
  const base = -114 * cover;
  const ground = base + (GROUND_Y + 560) * cover - 21 * H / 80 * scale;
  return { scale, ground, cover, base };
}

// what the original shows before anything has been passed (max_dun_id 0)
export const FIRST_STAGE = 10010;

// The battle map of a chapter. Only the first chapter's map (10008, data_drama_world_info) is in the release, so every chapter fights on it
// for now; when the other maps are packed this is the one place that maps a chapter to its picture.
export function chapterMap(_chapterId: number): number {
  return 10008;
}
