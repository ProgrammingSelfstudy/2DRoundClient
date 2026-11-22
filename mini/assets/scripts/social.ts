import { Node } from "cc";
import type { App } from "./app";
import type { MainPage } from "./mainpage";
import type { SocialSession } from "./shared/social";
import { mountSocialPanel } from "./socialpanel";

export function socialFeature(app: App, main: MainPage, social: SocialSession) {
  const covered = ["battle", "full", "popup"].map(layer => app.windows.layer(layer as "battle" | "full" | "popup"));
  const panel = mountSocialPanel(social, {
    connect: app.ensureConnected,
    announce: app.toast,
    showLaunch: () => main.icons.root.activeInHierarchy && !covered.some(layer => layer.children.some(node => node.activeInHierarchy)),
  });
  main.root.once(Node.EventType.NODE_DESTROYED, panel.dispose);
  return panel;
}
