// Loading the main city: right after 10192 the real client asks for its data with 10300 and then a fixed run of requests
// (testdata/captures/original-2026-10-26/login-main-city.jsonl). The server answers each, plus a few pushes of its own. Everything
// is kept by command in Session.last; this module only asks in the real order and then reads the answers out.
import type { Msg } from "./proto/codec.ts";
import type { Session } from "./session.ts";
import type { Step } from "./login.ts";

// [command, payload]; same order and payloads as the capture, up to the hero detail request 11026 (which names specific heroes)
export const MAIN_CITY_REQUESTS: ReadonlyArray<readonly [number, Msg?]> = [
  [10300], [31103], [31108], [31109], [31120], [31116], [23200], [27902], [10925, { id: 615 }], [10925, { id: 616 }], [16601], [21100],
  [13300], [10330], [10907], [10303], [14100], [10922], [10924], [10500], [24100], [24120], [20063], [10501], [10502],
  [16603, { bid: 991008 }], [16602], [13311], [10503], [11025], [20600], [20601], [20604], [20634], [10906], [10380], [24905], [24900]
];

const H5_CITY_BADGE_READS = [10800, 10400, 16400, 20300, 25810, 13008, 10926, 23800];

export interface City {
  role: Msg | undefined;      // 10301
  assets: Msg | undefined;    // 10302
  drama: Msg | undefined;     // 13000, main-line progress
  partners: Msg[];            // 11025
  heroBag: Msg | undefined;   // 11025 itself: sort_type, num (the bag's capacity), buy_num
  quests: Msg[];              // 10403
  items: Msg[];               // 10500, the item bag (props, shards, special, elf items by their sub type)
  equips: Msg[];              // 10501, the equipment bag
  icons: number[];            // ids of the activity icons the server says are open (10922–10925)
  frames: { cmd: number; fields: number }[]; // every command that answered
}

export async function loadMainCity(session: Session, step: Step, finish = () => session.quiet()): Promise<City> {
  const name = `拉取主城数据（10300 起共 ${MAIN_CITY_REQUESTS.length} 个请求）`;
  step(name, "doing");
  let disconnected: Error | undefined;
  let icons: number[] = [];
  const stop = [session.onDisconnect(error => { disconnected = error; }),
    ...[10922, 10924].map(cmd => session.on(cmd, msg => { icons = applyIconStatuses(icons, (msg.act_list as Msg[]) ?? []); })),
    ...[10923, 10925].map(cmd => session.on(cmd, msg => { icons = applyIconStatuses(icons, [msg]); }))];
  try {
    for (let index = 0; index < MAIN_CITY_REQUESTS.length; index++) {
      const [cmd, msg] = MAIN_CITY_REQUESTS[index];
      if (disconnected) throw disconnected;
      session.send(cmd, msg ?? {});
      if ((index + 1) % 8 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (disconnected) throw disconnected;
    await finish();
    const city = { ...readCity(session.last), icons };
    if (!city.role) throw new Error("服务器没有推送角色信息 10301");
    step(name, "done", `收到 ${city.frames.length} 种回复；英雄 ${city.partners.length}，任务 ${city.quests.length}`);
    return city;
  } catch (e) {
    console.error(`${name}: ${(e as Error).stack ?? e}`);
    step(name, "fail", (e as Error).message);
    throw e;
  } finally {
    stop.forEach(unsubscribe => unsubscribe());
  }
}

export async function loadH5City(session: Session, refreshing = false): Promise<City> {
  // The gateway dispatches a connection's requests in order. The final badge reply
  // follows the main-city pushes, so unrelated later pushes need not hold up the UI.
  const finish = async () => {
    await Promise.all((refreshing ? H5_CITY_BADGE_READS : [10800]).map(cmd => session.request(cmd, {}, cmd)));
  };
  const [, city] = await Promise.all([session.waitFor(10302), loadMainCity(session, () => {}, finish)]);
  return { ...readCity(session.last), icons: city.icons };
}

export function readCity(last: ReadonlyMap<number, Msg>): City {
  return {
    role: last.get(10301),
    assets: last.get(10302),
    drama: last.get(13000),
    partners: (last.get(11025)?.partners as Msg[] | undefined) ?? [],
    heroBag: last.get(11025),
    quests: (last.get(10403)?.quest_list as Msg[] | undefined) ?? [],
    items: (last.get(10500)?.item_list as Msg[] | undefined) ?? [],
    equips: (last.get(10501)?.item_list as Msg[] | undefined) ?? [],
    icons: openIcons(last),
    // Array.from, not [...last.entries()]: Creator down-levels spread of an iterator into something that yields undefined
    frames: Array.from(last, ([cmd, m]) => ({ cmd, fields: Object.keys(m).length })).sort((a, b) => a.cmd - b.cmd)
  };
}

export function applyIconStatuses(open: readonly number[], rows: readonly Msg[]): number[] {
  const ids = new Set(open);
  rows.forEach(row => {
    const id = Number(row.id), status = Number(row.status);
    if (!Number.isInteger(id) || id <= 0) return;
    if (status === 0) ids.delete(id);
    else if (status > 0) ids.add(id);
  });
  return Array.from(ids);
}

function openIcons(last: ReadonlyMap<number, Msg>): number[] {
  return [10922, 10924].reduce((open: number[], cmd) => applyIconStatuses(open, (last.get(cmd)?.act_list as Msg[]) ?? []), []);
}
