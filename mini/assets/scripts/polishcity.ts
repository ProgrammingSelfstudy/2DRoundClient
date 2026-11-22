import { Node, Sprite } from "cc";
import type { App } from "./app";
import type { campaignModules } from "./campaignmodules";
import type { MainPage } from "./mainpage";
import { beginnerGuide } from "./polishguide";
import { campaignAttention, hasAttention } from "./polishnav";
import { mountGuide, redDot } from "./polishui";

type CampaignEntries = Pick<ReturnType<typeof campaignModules>, "readHud" | "refresh">;

export function mountCityPolish(app: App, main: MainPage, modules: CampaignEntries, navigate: (target: string) => void) {
  const role = app.session.last.get(10301);
  const guide = beginnerGuide(() => localStorage, String(role?.srv_id ?? ""), Number(role?.rid ?? 0));
  const keepGuide = mountGuide(app.windows.layer("page"), () => navigate("campaign"), () => {
    guide.skip();
    paintGuide();
  });
  let tab = 1;
  const paintGuide = () => {
    const maxStage = app.store.drama?.max_dun_id;
    keepGuide(guide.step(tab, maxStage === undefined ? undefined : Number(maxStage)));
  };
  const tabDot = (tab: number) => {
    const entry = main.root.getChildByPath(`bottom_container/mainui_tab_${tab}`);
    const dot = entry?.getChildByName("tips_point");
    if (dot?.getComponent(Sprite)?.spriteFrame) return dot;
    return entry && redDot(entry, dot?.position.x ?? 30, dot?.position.y ?? 30);
  };
  const campaign = tabDot(4), hallows = tabDot(7);
  const paintAttention = () => {
    if (!main.root.isValid) return;
    const attention = campaignAttention(modules.readHud());
    main.icons.setAttention(name => hasAttention(attention, name));
    if (campaign) campaign.active = !!attention.campaign;
    if (hallows) hallows.active = !!attention.hallows;
  };
  const stop = app.store.follow("drama", paintGuide);
  let initialRefresh = true;
  const timer = setInterval(() => {
    if (initialRefresh) {
      initialRefresh = false;
      // Let the city render before fetching reward details for the tab dots.
      void modules.refresh().then(paintAttention);
    }
    paintAttention(); // Timed rewards may become ready between server pushes.
  }, 1000);
  paintAttention();
  main.root.once(Node.EventType.NODE_DESTROYED, () => { stop(); clearInterval(timer); });
  return (next: number) => { tab = next; paintGuide(); };
}
