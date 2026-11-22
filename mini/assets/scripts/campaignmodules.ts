import { App, attempt } from "./app";
import { buildCampaignHud } from "./campaignhud";
import { campaignExtras } from "./campaignextras";
import { taskFeature } from "./tasks";
import { milestoneFeature } from "./milestones";
import { onlineGiftFeature } from "./onlinegift";
import { hallowsFeature } from "./hallows";
import { voyageFeature } from "./voyage";
import type { CampaignEntry } from "./polishnav";

export function campaignModules(app: App, navigate: (target: string) => void) {
  const tasks = taskFeature(app, navigate);
  const milestones = milestoneFeature(app);
  const online = onlineGiftFeature(app);
  const hallows = hallowsFeature(app, navigate);
  const voyage = voyageFeature(app);
  const extras = campaignExtras(app, navigate);
  let hud: Awaited<ReturnType<typeof buildCampaignHud>> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let shown = false, refreshing: Promise<void> | undefined;
  let opening = 0;
  const readHud = () => ({
    stage: Number(app.store.drama?.dun_id ?? 10010), level: app.store.role.lev,
    tasksRed: tasks.red(), rewardRed: milestones.red(),
    online: online.state(), hallows: hallows.state(), voyage: voyage.state(),
  });
  const paint = () => {
    if (!hud || !hud.root.isValid || !shown) return;
    attempt(app, () => hud!.set(readHud()));
  };
  const stops = [tasks.subscribe(paint), milestones.subscribe(paint), online.subscribe(paint), hallows.subscribe(paint), voyage.subscribe(paint), app.store.watch("drama", paint), app.store.watch("role", paint)];
  const refresh = () => {
    if (refreshing) return refreshing;
    refreshing = Promise.allSettled([tasks.refresh(), milestones.refresh(), online.refresh(), hallows.refresh(), voyage.refresh()]).then(results => {
      for (const result of results) if (result.status === "rejected") console.warn("campaign module refresh:", result.reason);
      paint();
    }).finally(() => { refreshing = undefined; });
    return refreshing;
  };
  const open = async (entry: CampaignEntry, guideTab = 1) => {
    const mine = ++opening, current = () => mine === opening;
    if (entry === "tasks") await tasks.open(1, current);
    else if (entry === "milestones") await milestones.open(current);
    else if (entry === "online") await online.open(current);
    else if (entry === "hallows") await hallows.open(current);
    else if (entry === "voyage") await voyage.open(current);
    else if (entry === "map") await extras.openMap(current);
    else if (entry === "world") await extras.openWorld(current);
    else if (entry === "stronger") await extras.openStronger(current, guideTab);
  };
  return {
    open, refresh, readHud, cancel() { opening++; },
    bind(value: Awaited<ReturnType<typeof buildCampaignHud>>) { hud = value; hud.onEntry(navigate); },
    show(on: boolean) {
      shown = on; clearInterval(timer); timer = undefined;
      if (on) { paint(); attempt(app, refresh); timer = setInterval(paint, 1000); }
    },
    destroy() { clearInterval(timer); for (const stop of stops) stop(); },
  };
}
