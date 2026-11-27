// 水晶秘境 (the crystal mine on the sky island's floors 10, 20 … 100, the original's AdventureMine*): what the "mine" part of
// tables/adventure_ui.json holds (pipeline/build_adventure_ui.py, from adventure_mine_data.lua and the server's mine rows)
// and the rules the original client works out itself (AdventureUIModel.getMineRate / getMineLockCount).
import type { AdventureArt } from "./adventuredata";
import type { Msg } from "./shared/proto/codec";

export const MINE_LAYOUT = "adventure/adventure_mine_";
export const MINE_ATLAS = "ui/adventure/adventuremine.json";
export const MINE_MGR_ATLAS = "ui/adventure/adventureminemgr.json";
export const MINE_COMBAT = 30; // BattleConst.Fight_Type.AdventrueMine
export const MINE_FORM = 23; // PartnerConst.Fun_Form.Adventure_Mine: the attack team, saved with 11212 before 20643
export const MINE_DEF_FORM = 96; // PartnerConst.Fun_Form.Adventure_Mine_Def: the heroes left in a mine (20646)

export interface MineRow {
  name: string; star: number; base_items: number[][]; hook_items: number[][]; max_time: number;
  primary_loss: number[][]; senior_loss: number[][]; res_id: string;
}
export interface MineArt {
  const: Record<string, number>;
  floors: Record<string, { name: string; minProduce: number[][] }>;
  boxes: { num: number; items: [number, number][]; effect: string }[];
  attenuation: Record<string, number>;
  unlock: [string, number][][];
  explain: string[];
  mines: Record<string, MineRow>;
  fightEffect: string;
  resultEffect: string;
}

export const mineArt = (art: AdventureArt): MineArt | undefined => (art as AdventureArt & { mine?: MineArt }).mine;
export const isMineFloor = (mine: MineArt | undefined, floor: number) => !!mine?.floors[String(floor)];
export const mineRow = (mine: MineArt, id: number): MineRow | undefined => mine.mines[String(id)];
// AdventureMineItem: res_id "" or missing shows 1001
export const mineIcon = (row: MineRow | undefined) => `ui/adventure/mine_icon/${row?.res_id || "1001"}.webp`;
export const mineConst = (mine: MineArt, key: string, fallback: number) => Number(mine.const[key] ?? fallback);
export const mineFloorName = (mine: MineArt, floor: number) => mine.floors[String(floor)]?.name ?? "公共灵矿1层";

// requestEnterMaxAdventureMine: the highest mine floor the role has reached
export function maxMineFloor(mine: MineArt | undefined, passId: number) {
  let best = 0;
  Object.keys(mine?.floors ?? {}).forEach(key => { const floor = Number(key); if (floor <= passId && floor > best) best = floor; });
  return best;
}

// AdventureMineLayerPanel.setData: the mine floors already reached, highest first
export const reachedMineFloors = (mine: MineArt, passId: number) =>
  Object.keys(mine.floors).map(Number).filter(floor => floor <= passId).sort((a, b) => b - a);

// getMineRate: a mine far below the best floor gives less (data_attenuation_reward by tens of floors). [amount, rate ‰]
export function mineRate(mine: MineArt, passId: number, floor: number, amount: number): [number, number] {
  const dec = mine.attenuation[String(Math.floor((passId - floor) / 10) * 10)];
  if (dec === undefined) return [amount, 0];
  return [Math.floor(amount * (1 - dec / 1000) + 0.5), dec];
}

// getMineLockCount / initMineData: how many mines the role may hold, and why each locked place is locked
export function mineSlots(mine: MineArt, lev: number, vip: number) {
  return mine.unlock.map(cond => {
    const [kind, value] = cond[0] ?? [];
    if (kind === "lev" && lev < value) return { locked: true, text: `达到${value}级解锁` };
    if (kind === "vip" && vip < value) return { locked: true, text: `达到vip${value}解锁` };
    return { locked: false, text: "" };
  });
}
export const mineLockCount = (mine: MineArt, lev: number, vip: number) => mineSlots(mine, lev, vip).filter(slot => !slot.locked).length;

export interface MinePlace { room: number; rid: number; srvId: string; lev: number; name: string; mineId: number; face: number; status: number }
const num = (value: unknown) => Number(value ?? 0) || 0;
export const rows = (value: unknown): Msg[] => Array.isArray(value) ? value as Msg[] : [];

export function readPlaces(msg: Msg): MinePlace[] {
  return rows(msg.list).map(row => ({
    room: num(row.room_id), rid: num(row.rid), srvId: String(row.srv_id ?? ""), lev: num(row.lev), name: String(row.name ?? ""),
    mineId: num(row.mine_id), face: num(row.face), status: num(row.status),
  }));
}

// the place of a mine on the 5 × 5 field (updateMineList: 10 from the sides, five columns, rows of 132 from the top)
export function placeCenter(room: number, width: number, height: number) {
  const pitchX = (width - 20) / 5, pitchY = (height - 132) / 4;
  const col = (room - 1) % 5, row = Math.floor((room - 1) / 5);
  return { x: 10 + pitchX * 0.5 + col * pitchX, y: height - 66 - row * pitchY, col };
}

// TimeTool.GetTimeForFunction / GetTimeFormat: hh:mm:ss
export function mineClock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`;
}
