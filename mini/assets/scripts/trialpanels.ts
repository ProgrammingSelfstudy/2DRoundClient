import type { Msg } from "./shared/proto/codec";

export const trialSections = {
  "peak-predictions": { kind: 1, title: "巅峰竞猜" },
  territory: { kind: 2, title: "领地挑战" },
  king: { kind: 3, title: "王者赛" },
  legend: { kind: 4, title: "传奇挑战" },
  talents: { kind: 5, title: "英雄天赋" },
  artifacts: { kind: 6, title: "战技" },
  "guild-redbags": { kind: 7, title: "公会红包" },
} as const;
export type TrialSection = keyof typeof trialSections;
export function isTrialSection(target: string): target is TrialSection {
  return Object.prototype.hasOwnProperty.call(trialSections, target);
}

export interface TrialControl {
  id: string;
  name: string;
  run(): void;
  disabled?: boolean;
  primary?: boolean;
}
interface TrialRow { id: string; title: string; detail?: string; buttons?: TrialControl[] }
export interface TrialPanel {
  summary: string;
  detail?: string;
  controls?: TrialControl[];
  rows?: TrialRow[];
  empty?: string;
}

export interface TrialPanelActions {
  select(id: number): void;
  changeTab(): void;
  slot(pos: number): void;
  heroPicker(items: { id: number; name: string; star: number }[], selected: number): void;
  prepare(kind: number): void;
  submit(target: number, choice?: number, season?: number): void;
  request(command: number, body: Msg, confirm?: string): void;
  territory(id: number, stage: number): void;
  replay(id: number): void;
  order(product: number, name: string, cents: number): void;
  goGuild(): void;
}

const timeFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});
const when = (seconds: number) => timeFormat.format(seconds * 1000);
const qty = (n: number) => n.toLocaleString("zh-CN");
type Cost = { name: string; count: number };
const costText = (cost: Cost[] = []) => cost.map(c => `${c.name} × ${qty(c.count)}`).join("、");
const watch = (replay: number, a: TrialPanelActions): TrialControl => ({ id: "replay", name: "看录像", run: () => a.replay(replay) });

type ForecastMatch = { round: number; closes: number; a: Fighter; b: Fighter; winner: number; pick: number; replay: number };
type Fighter = { name: string; power: number };
type Forecast = { season: number; opens: number; first: number; now: number; matches: ForecastMatch[]; previous: ForecastMatch[] };

function forecast(s: Forecast, a: TrialPanelActions, prior: boolean): TrialPanel {
  const matches = prior ? s.previous : s.matches;
  const picks = matches.filter(m => m.pick > 0).length;
  const correct = matches.filter(m => m.winner > 0 && m.pick === m.winner).length;
  return {
    summary: matches.length ? `已选 ${picks}/14 场　猜中 ${correct}/14 场` : `本周 ${when(s.opens)} 开放竞猜`,
    detail: "每场截止前可修改选择。全部猜中可领取进阶历练奖励。",
    controls: s.previous.length ? [{ id: "history", name: prior ? "本周赛程" : "上周赛果", run: a.changeTab }] : [],
    empty: s.now < s.opens ? "周日 19:00 开放。赛程使用本服巅峰赛的报名阵容。" :
      s.now < s.first ? "至少两位不同账号的玩家报名后生成赛程。" : "本周报名人数不足，未安排竞猜。",
    rows: matches.map(m => {
      const closed = m.closes <= s.now;
      const label = m.winner ? (m.pick === m.winner ? "猜中" : m.pick ? "未猜中" : "未竞猜") : closed ? "结算中" : `${when(m.closes)} 截止`;
      const sides = [m.a, m.b].map((p, i) => {
        const result = m.winner === i + 1 ? " 胜" : "";
        return `${p.name}${result} · ${qty(p.power)}`;
      });
      return {
        id: `round_${m.round}`, title: `第 ${m.round} 场　${label}`,
        detail: closed ? sides.join(" / ") + (m.pick ? `\n已选 ${m.pick === 1 ? m.a.name : m.b.name}` : "") : sides.join(" / "),
        buttons: closed ? (m.replay ? [watch(m.replay, a)] : []) : [m.a, m.b].map((side, i) => ({
          id: `pick_${i + 1}`, name: (m.pick === i + 1 ? "已选 " : "选 ") + side.name,
          primary: m.pick === i + 1, disabled: m.pick === i + 1, run: () => a.submit(m.round, i + 1, s.season),
        })),
      };
    }),
  };
}

type Territory = {
  attempts: number; closes: number; role: number; top3: number; top10: number;
  rankings: { rid: number; rank: number; name: string; score: number }[];
  bases: { id: number; name: string; stage: number; requires: [number, number][] | null }[];
};
const camps: Record<number, string> = { 1: "海贼新星", 2: "草帽联盟", 3: "强者", 4: "海军", 5: "传奇" };

function territory(s: Territory, a: TrialPanelActions, rank: boolean): TrialPanel {
  const own = s.rankings.find(r => r.rid === s.role);
  return {
    summary: rank ? (own ? `本周第 ${own.rank} 名 · ${own.score} 分` : "本周尚未上榜") : `可挑战 ${s.attempts} 次`,
    detail: rank ? `前十 ${s.top10}/3 次　前三 ${s.top3}/3 次　${when(s.closes)} 结算` :
      "每种领地只取本周最高通关层数，合计排名。同分按达成先后排列。",
    controls: [
      { id: "ranks", name: rank ? "今日关卡" : "每周排名", run: a.changeTab },
      { id: "formation", name: "编辑出战阵容", run: () => a.prepare(0) },
    ],
    empty: rank ? "还没有玩家取得通关积分。" : "今天没有开放的领地。",
    rows: rank ? s.rankings.map(r => ({
      id: `rank_${r.rid}`, title: `${r.rank}. ${r.name}${r.rid === s.role ? "（自己）" : ""}`, detail: `${r.score} 分`,
    })) : s.bases.map(b => ({
      id: `territory_${b.id}`, title: `${b.name} · 第 ${b.stage} 层`,
      detail: b.requires?.map(([camp, count]) => `${camps[camp] ?? "指定阵营"}英雄至少 ${count} 名`).join("，") || "可使用当前主线阵容",
      buttons: [{ id: "challenge", name: "挑战", primary: true, disabled: s.attempts <= 0, run: () => a.territory(b.id, b.stage) }],
    })),
  };
}

type Result = { replay: number; foe: string; won: boolean; perfect: boolean };
type Challenges = { today: number; perfect: number; chapters: number; state: {
  kingDay: number; kingWins: number; kingLast: Result; legendCleared: number; legendStars: number;
  legendLastChapter: number; legendLast: Result;
} };

function king(s: Challenges, a: TrialPanelActions): TrialPanel {
  const today = s.state.kingDay === s.today;
  const last = s.state.kingLast;
  return {
    summary: today ? "今日已出战" : "今日可出战 1 次",
    detail: "采用竞技场防守阵容。匹配本服竞技场参赛玩家，空缺时迎战王座守卫。",
    controls: [
      { id: "defense", name: "编辑防守阵容", run: () => a.prepare(1) },
      { id: "challenge", name: "开始王者赛", run: () => a.submit(0), disabled: today, primary: true },
    ],
    rows: last.replay ? [{ id: "king_result", title: `${last.won ? "胜利" : "落败"} · ${last.foe}`,
      detail: `累计获胜 ${s.state.kingWins} 场`, buttons: [watch(last.replay, a)] }] : [],
    empty: "完成一场王者赛后可领取进阶历练奖励。",
  };
}

function legend(s: Challenges, a: TrialPanelActions): TrialPanel {
  const { legendStars: stars, legendCleared: cleared, legendLastChapter: last, legendLast: result } = s.state;
  return {
    summary: `连续完美 ${s.perfect}/${s.chapters} 章`,
    detail: "获胜且结算时出战英雄全部存活即为完美。可以补打已通关章节。",
    controls: [
      { id: "formation", name: "编辑出战阵容", run: () => a.prepare(0) },
      { id: "continue", name: s.perfect < s.chapters ? `挑战第 ${s.perfect + 1} 章` : "已全部完美",
        run: () => a.submit(s.perfect + 1), disabled: s.perfect >= s.chapters, primary: true },
    ],
    rows: Array.from({ length: s.chapters }, (_, i) => {
      const chapter = i + 1, open = chapter <= cleared + 1;
      const perfect = Math.floor(stars / 2 ** i) % 2 === 1;
      return {
        id: `chapter_${chapter}`, title: `第 ${chapter} 章`,
        detail: perfect ? "完美通关" : chapter <= cleared ? "已通关" : open ? "可挑战" : "通过上一章后开放",
        buttons: open ? [
          { id: "challenge", name: chapter <= cleared ? "再挑战" : "挑战", run: () => a.submit(chapter) },
          ...(chapter === last && result.replay ? [watch(result.replay, a)] : []),
        ] : [],
      };
    }),
  };
}

type TalentSlot = { pos: number; star: number; open: boolean; skill: number; name: string; next: string; cost: Cost[] };
type Talents = { hero: number; heroes: { id: number; name: string; star: number }[]; slots?: TalentSlot[];
  options?: { id: number; name: string; cost: Cost[] }[] };

function talents(s: Talents, a: TrialPanelActions, slot: number): TrialPanel {
  const active = s.slots?.find(x => x.pos === slot) ?? s.slots?.[0];
  if (!active) return { summary: "暂无可领悟天赋的英雄", detail: "英雄达到 6 星后开启第一个天赋栏。" };
  a.heroPicker(s.heroes, s.hero);
  const controls = (s.slots ?? []).map(x => ({
    id: `slot_${x.pos}`, name: x.open ? `天赋栏 ${x.pos}` : `${x.star} 星开启`,
    primary: x.pos === active.pos, disabled: !x.open, run: () => a.slot(x.pos),
  }));
  if (active.skill) return {
    summary: active.name, detail: active.next ? `可升级至 ${active.next}` : "已达到当前天赋的最高等级",
    controls,
    rows: active.next ? [{ id: "learned", title: active.next, detail: costText(active.cost),
      buttons: [{ id: "upgrade", name: "升级", primary: true, run: () => a.request(11097, { partner_id: s.hero, pos: active.pos }) }] }] : [],
  };
  return {
    summary: `天赋栏 ${active.pos} 可领悟`, detail: "领悟与升级会记录到对应等级的进阶历练。",
    controls,
    rows: s.options?.map(o => ({ id: `skill_${o.id}`, title: o.name, detail: costText(o.cost),
      buttons: [{ id: "learn", name: "领悟", run: () => a.request(11096, { partner_id: s.hero, pos: active.pos, skill_id: o.id }) }] })),
    empty: "这个英雄没有可领悟的新天赋。",
  };
}

type Artifacts = { page: number; last: number; pieces: {
  id: number; name: string; hero: number; skills: string[]; pending: string[]; recast: boolean; cost: Cost[];
}[]; formulas: { target: number; name: string; source: string; ids: number[]; chance: number; cost: Cost[] }[] };

function artifacts(s: Artifacts, a: TrialPanelActions, recipes: boolean): TrialPanel {
  return {
    summary: recipes ? "合成超级与传说战技" : "已拥有的战技",
    detail: recipes ? "从背包中选用同类战技。合成前会显示成功率与所需材料。" :
      "保存重铸后，新的技能组合才会计入进阶历练。",
    controls: [
      { id: "recipes", name: recipes ? "返回战技" : "合成战技", run: a.changeTab },
      ...(!recipes && s.last > 0 ? [
        { id: "prev", name: "上一页", run: () => a.select(s.page - 1), disabled: s.page <= 0 },
        { id: "next", name: "下一页", run: () => a.select(s.page + 1), disabled: s.page >= s.last },
      ] : []),
    ],
    empty: recipes ? "背包里的同类战技数量不足。" : "还没有战技。可通过奖励或合成获得。",
    rows: recipes ? s.formulas.map(r => ({
      id: `recipe_${r.target}`, title: r.name, detail: `${r.source} × ${r.ids.length}　成功率 ${r.chance}%\n${costText(r.cost)}`,
      buttons: [{ id: "compose", name: "合成", primary: true, run: () => a.request(11036,
        { item_id: r.target, expends: r.ids.map(artifact_id => ({ artifact_id })) },
        `消耗 ${r.ids.length} 件${r.source}与${costText(r.cost)}。\n成功率 ${r.chance}%${r.chance < 100 ? "，失败也会消耗材料" : ""}。确定合成？`) }],
    })) : s.pieces.map(p => ({
      id: `artifact_${p.id}`, title: p.name + (p.hero ? " · 已装备" : ""),
      detail: [p.skills.length ? p.skills.join("、") : "无附带技能",
        p.pending.length ? "待保存　" + p.pending.join("、") : p.recast ? "重铸消耗　" + costText(p.cost) : ""].filter(Boolean).join("\n"),
      buttons: p.pending.length ? [{ id: "save", name: "保存重铸", primary: true,
        run: () => a.request(11034, { partner_id: p.hero, artifact_id: p.id, type: 1 }) }] :
        p.recast ? [{ id: "recast", name: "重铸", run: () => a.request(11033,
          { partner_id: p.hero, artifact_id: p.id, skills: [], luck_item: 0 }, `消耗${costText(p.cost)}，生成一组新技能供预览。`) }] : [],
    })),
  };
}

type RedBags = {
  member: boolean; dailyReceived: number; now: number;
  bags: { id: number; name: string; sender: string; currency: string; total: number; expires: number; left: number; claimed: boolean; best: string }[];
  sends: { id: number; name: string; currency: string; total: number; product: number; cents: number; token: number; tokenName: string; available: number }[];
};
function redbags(s: RedBags, a: TrialPanelActions, sending: boolean): TrialPanel {
  if (!s.member) return { summary: "加入公会后可领发红包", controls: [{ id: "guild", name: "前往公会", run: a.goGuild }] };
  return {
    summary: sending ? "发放公会红包" : `今天已领 ${s.dailyReceived} 个`,
    detail: sending ? "使用红包令或创建本地支付订单。确认到账后发放。" : "红包抢完或过期后，领取金额最高的成员获得手气最佳。",
    controls: [{ id: "send_tab", name: sending ? "查看红包" : "发红包", run: a.changeTab }],
    empty: "公会里还没有可查看的红包。",
    rows: sending ? s.sends.map(b => ({
      id: `send_${b.id}`, title: b.name, detail: `${qty(b.total)} ${b.currency}` + (b.tokenName ? `　持有 ${b.token} 个红包令` : ""),
      buttons: [
        ...(b.token > 0 ? [{ id: "send_token", name: "用红包令", primary: true, disabled: !b.available,
          run: () => a.request(13535, { type: b.id, num: 1, msg_id: 0, loss_type: 1 }, `使用 1 个${b.tokenName}发放红包？`) }] : []),
        { id: "order", name: `¥${b.cents / 100} 发放`, disabled: !b.available, run: () => a.order(b.product, b.name, b.cents) },
      ],
    })) : s.bags.map(b => ({
      id: `bag_${b.id}`, title: `${b.sender} · ${b.name}${b.claimed ? " · 已领取" : ""}`,
      detail: b.best ? `手气最佳　${b.best} · 共 ${qty(b.total)} ${b.currency}` :
        `共 ${qty(b.total)} ${b.currency} · 剩余 ${b.left} 份 · ${when(b.expires)} 到期`,
      buttons: b.left > 0 && !b.claimed && b.expires > s.now ? [
        { id: "open", name: "领红包", primary: true, run: () => a.request(13536, { id: b.id }) },
      ] : [],
    })),
  };
}

export function trialPanel(section: TrialSection, view: unknown, a: TrialPanelActions, alt: boolean, slot: number): TrialPanel {
  switch (section) {
    case "peak-predictions": return forecast(view as Forecast, a, alt);
    case "territory": return territory(view as Territory, a, alt);
    case "king": return king(view as Challenges, a);
    case "legend": return legend(view as Challenges, a);
    case "talents": return talents(view as Talents, a, slot);
    case "artifacts": return artifacts(view as Artifacts, a, alt);
    case "guild-redbags": return redbags(view as RedBags, a, alt);
  }
}
