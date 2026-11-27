// The sky island adventure (空岛冒险, the original's AdventureController): what tables/adventure_ui.json holds (made by
// pipeline/build_adventure_ui.py from the original adventure_data.lua and the server's event table) and how the server's
// 206xx messages are read.
import { loadJson } from "./cdn";
import type { Msg } from "./shared/proto/codec";

export const ADVENTURE_UI = "tables/adventure_ui.json";
export const ADVENTURE_LAYOUT = "adventure/adventure_";
export const ADVENTURE_ATLAS = "ui/adventure/adventurewindow.json";
export const ADVENTURE_COMBAT = 6; // BattleConst.Fight_Type.Adventrue

export interface AdventureEvent {
  evt_type: number; res_id: [number, string][] | null; desc: string; box_show_item: number[][] | null; lose: number[][] | null;
  base_items: number[][] | null; power: number; face: number; shadow: number; effect_str: string; handle_type: unknown;
  unit_id: number; effect: unknown;
}
export interface AdventureUnit { group: string; head: number; camp: number; lev: number }
export interface AdventureNpcOption { evt_id: number; id: number; lable_desc: string; msg: string; num: number; lose: number[][] }
export interface AdventureArt {
  events: Record<string, AdventureEvent>;
  units: Record<string, AdventureUnit>;
  answers: Record<string, string>;
  options: Record<string, { a: string; b: string; c: string; d: string }>;
  npc: Record<string, AdventureNpcOption[][]>;
  skills: { id: number; name: string; desc: string; max_num: number }[];
  roundRewards: { id: number; count: number; items: [number, number][] }[];
  buffs: Record<string, { desc: string; num: number; buffs: number[][] }>;
  explain: string[];
  floors: Record<string, string>;
  maps: Record<string, number>;
  const: Record<string, unknown>;
  battleRes: number[];
  enterEffect: string;
  boxEffect: string;
}

let art: Promise<AdventureArt> | undefined;
export const adventureArt = () => art ??= loadJson<AdventureArt>(ADVENTURE_UI);

// AdventureEvent.EventType
export const EVT = {
  buff: 1, boss: 2, guess: 3, box: 4, mon: 5, npc: 6, answer: 7, next: 9, effect: 10, block: 11, freebox: 12, npcTalk: 13,
  shop: 14, mysterious: 15, init: 16, mon1: 17, mon2: 18, mon3: 19, skill: 20,
} as const;
export const isMonster = (type: number) => type === EVT.boss || type === EVT.mon || type === EVT.mon1 || type === EVT.mon2 || type === EVT.mon3;

// AdventureConst.status
export const ROOM = { lock: 0, canOpen: 1, open: 2, over: 3 } as const;
export const GRID = 5;
export const DOOR_ROOM = 13;

export interface AdventureRoom { id: number; status: number; evt: number; res: number }
export interface AdventureBase {
  floor: number; passId: number; passNum: number; room: number; boss: boolean; allFinish: boolean; mapId: number; start: number; end: number;
}
export interface AdventureHero { partner_id: number; bid: number; lev: number; star: number; power: number; hp: number; nowHp: number; break_lev?: number }

export const rows = (value: unknown): Msg[] => Array.isArray(value) ? value as Msg[] : [];
const num = (value: unknown) => Number(value ?? 0) || 0;

export function readBase(msg: Msg): AdventureBase {
  return {
    floor: num(msg.current_id || msg.id), passId: num(msg.pass_id), passNum: num(msg.pass_num), room: num(msg.room),
    boss: num(msg.is_kill_boss) === 1, allFinish: num(msg.is_all_finish) === 1, mapId: num(msg.map_id),
    start: num(msg.start_time), end: num(msg.end_time),
  };
}

const readRoom = (row: Msg): AdventureRoom => ({ id: num(row.id), status: num(row.status), evt: num(row.evt_id), res: num(row.res_id) });

// 20602 sends the whole floor, 20603 the rooms that changed
export function readRooms(msg: Msg): Map<number, AdventureRoom> {
  return new Map(rows(msg.room_list).map(row => readRoom(row)).filter(room => room.id > 0).map(room => [room.id, room]));
}
export function mergeRooms(rooms: Map<number, AdventureRoom>, msg: Msg): Map<number, AdventureRoom> {
  const next = new Map(rooms);
  rows(msg.room_list).forEach(row => {
    const room = readRoom(row);
    if (room.id > 0) next.set(room.id, room);
  });
  return next;
}

export function readHeroes(msg: Msg): AdventureHero[] {
  return rows(msg.partners).map(row => ({
    partner_id: num(row.partner_id), bid: num(row.bid), lev: num(row.lev), star: num(row.star), power: num(row.power),
    break_lev: num(row.break_lev), hp: Math.max(1, num(row.hp)), nowHp: Math.max(0, num(row.now_hp)),
  }));
}

export interface AdventureSkill { bid: number; num: number; useCount: number }
export const readSkills = (msg: Msg): AdventureSkill[] =>
  rows(msg.skill_list).map(row => ({ bid: num(row.bid), num: num(row.num), useCount: num(row.use_count) }));

// The round box button (AdventureMainWindow.updateBoxTeskList): 1 when a box can be taken, 2 when all are taken, else the
// next target count.
export function boxState(art: AdventureArt, msg: Msg | undefined) {
  const kills = num(msg?.kill_mon), list = rows(msg?.list);
  const status = list.some(row => num(row.status) === 1) ? 1 : list.length && list.every(row => num(row.status) !== 0) ? 2 : 0;
  const next = art.roundRewards.find(row => row.count > kills) ?? art.roundRewards[art.roundRewards.length - 1];
  return { kills, status, target: next?.count ?? 0 };
}

export const eventOf = (art: AdventureArt, evt: number): AdventureEvent | undefined => evt ? art.events[String(evt)] : undefined;
export const floorName = (art: AdventureArt, floor: number) => art.floors[String(floor)] ?? `空岛冒险${floor}层`;
export const battleMap = (art: AdventureArt, floor: number) => art.battleRes[Math.max(0, Math.min(art.battleRes.length - 1, floor - 1))] ?? 10014;
// the room shows its event picture or model unless it is over (AdventureCellItem.updateEvtInfo)
export const showsEvent = (room: AdventureRoom, event: AdventureEvent | undefined) => !!event && (room.status !== ROOM.over ||
  event.evt_type === EVT.init || event.evt_type === EVT.next || event.evt_type === EVT.block || event.evt_type === EVT.shop);
// the tile picture covers a room until it is revealed (status 0/1), except the mysterious man's
export const showsTile = (room: AdventureRoom, event: AdventureEvent | undefined) =>
  room.status !== ROOM.open && room.status !== ROOM.over && event?.evt_type !== EVT.mysterious;
// the grid of AdventureMainWindow (CommonScrollViewLayout: start_x 10, start_y 118 from the bottom, 142 × 126 cells, spacing -1)
// (centre of a room from the container's lower left; room 1 is the top left)
export function cellCenter(id: number) {
  const row = Math.floor((id - 1) / GRID), col = (id - 1) % GRID;
  return { x: 10 + col * 141 + 71, y: 118 + (GRID - 1 - row) * 125 + 63 };
}

export function formatClock(seconds: number) {
  const left = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(left / 3600))}:${pad(Math.floor(left / 60) % 60)}:${pad(left % 60)}`;
}
