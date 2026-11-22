import { Node } from "cc";
import type { App } from "./app";
import type { campaignModules } from "./campaignmodules";
import { hasFile } from "./cdn";
import type { MainPage } from "./mainpage";
import { beginnerGuide } from "./polishguide";
import { campaignAttention, hasAttention } from "./polishnav";
import { buildCampaignGuide, GUIDE_HAND } from "./polishui";

type CampaignEntries = Pick<ReturnType<typeof campaignModules>, "readHud" | "refresh">;

export function mountCityPolish(app: App, main: MainPage, modules: CampaignEntries, bossButton: () => Node | undefined) {
  const role = app.session.last.get(10301);
  const guide = beginnerGuide(() => localStorage, String(role?.srv_id ?? ""), Number(role?.rid ?? 0));
  let tab = 1, challenged = false;
  let view: Awaited<ReturnType<typeof buildCampaignGuide>> | undefined;
  let guideStarted = false;
  const guideAvailable = hasFile(GUIDE_HAND + ".json");

  const paintGuide = () => {
    if (!main.root.isValid) return;
    const maxStage = app.store.drama?.max_dun_id;
    const step = !challenged && guide.step(tab, maxStage === undefined ? undefined : Number(maxStage));
    const target = step === "city" ? main.tabButton(4) : step === "challenge" ? bossButton() : undefined;
    if (view) view.show(target);
    else if (target && guideAvailable && !guideStarted) {
      guideStarted = true;
      void buildCampaignGuide(app.windows.layer("bar"), () => { guide.skip(); paintGuide(); }).then(built => {
        if (!main.root.isValid) { built.root.destroy(); return; }
        view = built;
        paintGuide();
      }, error => console.warn("campaign guide:", error));
    }
  };

  const stop = app.store.follow("drama", paintGuide);
  const paintAttention = () => {
    if (!main.root.isValid) return;
    const attention = campaignAttention(modules.readHud());
    main.icons.setAttention(name => hasAttention(attention, name));
    main.setTabAttention(4, !!attention.campaign);
    main.setTabAttention(7, !!attention.hallows);
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  let initial: ReturnType<typeof setTimeout> | undefined;
  if (hasFile("tables/campaign_ui.json")) {
    paintAttention();
    // Let the HUD draw before reading details for claimable rewards.
    initial = setTimeout(() => { if (app.store.drama) void modules.refresh().then(paintAttention); }, 1000);
    timer = setInterval(paintAttention, 1000);
  }
  main.root.once(Node.EventType.NODE_DESTROYED, () => {
    stop();
    clearTimeout(initial);
    clearInterval(timer);
  });
  return {
    showTab(next: number) { tab = next; paintGuide(); },
    challenge() { challenged = true; paintGuide(); },
  };
}
