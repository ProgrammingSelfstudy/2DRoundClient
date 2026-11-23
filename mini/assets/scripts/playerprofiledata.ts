import { hasFile, loadJson } from "./cdn";

export const PROFILE_DATA = "tables/player_profile_ui.json";
export const ROLE_INFO = "roleinfo/";
export const SPACE = "ui/rolepersonalspace/rolepersonalspace.json";
export const FACE = "ui/face/face.json";

export type DecorTab = 1 | 2 | 3 | 4 | 5;
export type SpaceTab = 1 | 2 | 3 | 4;
export interface ProfileTitle { id: number; desc: string; hidden: boolean; art: string; attrs: [string, number][]; exp: number; loss: [number, number][] }
export interface ProfileFrame { id: number; name: string; offset: number; art: string }
export interface ProfileModel { id: number; name: string; bid: number; star: number; level: number; model: string }
export interface ProfileBadge { id: number; name: string; group: number; category: string; hidden: boolean; art: string }
export interface ProfileData {
  titles: Record<number, ProfileTitle>;
  frames: Record<number, ProfileFrame>;
  backdrops: Record<number, string>;
  models: ProfileModel[];
  badges: Record<number, ProfileBadge>;
  ranks: { min: number; name: string; art: string }[];
  attrs: Record<string, string>;
  percentAttrs: string[];
  growth: Record<number, string>;
  limits: { honor: LevelLimit; growth: LevelLimit; board: LevelLimit; length: number };
}
interface LevelLimit { val: number; desc: string }

let data: Promise<ProfileData> | undefined;
export function profileData() {
  if (!hasFile(PROFILE_DATA)) return Promise.resolve(undefined);
  data ??= loadJson<ProfileData>(PROFILE_DATA).catch(err => { data = undefined; throw err; });
  return data;
}
