// The scene holds a Canvas and a camera. Register the startup flow when the scene is ready.
import { teamPreview } from "./teampreview";
import { Canvas, Director, ResolutionPolicy, director, game, profiler, screen, view } from "cc";
import { runAdminBattle } from "./adminbattlepreview";
import { buildBattleScene } from "./battlescene";
import { mountH5Login, prepareH5, startupQuery } from "./h5login";
import { runSkillButtons, runSkillDemo } from "./skilldemo";
import { runSkillTune } from "./skilltunepanel";
import { buildSkillPreview } from "./skillpreview";
import { Windows } from "./windows";
import { buildHeroPicker } from "./heropicker";

// The game is a 720x1280 portrait. A window wider than that (a desktop browser) shows the whole design centred with bars at the sides;
// a narrower, taller one (a phone) fills the width and shows a little more height.
function fitView() {
  const ws = screen.windowSize;
  const wider = ws.width / ws.height > 720 / 1280;
  view.setDesignResolutionSize(720, 1280, wider ? ResolutionPolicy.SHOW_ALL : ResolutionPolicy.FIXED_WIDTH);
  frameStyle(wider);
}

// On a wide window the canvas is clipped to the centred portrait column, the rest shows a dark page background;
// on a phone-shaped window there is nothing to clip. The column is as wide as the design at the window's height (100vh * 720/1280).
function frameStyle(wider: boolean) {
  const canvasEl = document.getElementById("GameCanvas");
  if (!canvasEl) return;
  document.body.style.backgroundColor = wider ? "#14141c" : "";
  // The top HUD reaches the corners of the game area, including the VIP badge.
  canvasEl.style.clipPath = wider ? "inset(0 calc((100% - 100vh * 0.5625) / 2) round 0 0 28px 28px)" : "none";
}

function watchWebGL() {
  if (typeof document === "undefined") return;
  document.getElementById("GameCanvas")?.addEventListener("webglcontextlost", () => {
    game.pause();
    const overlay = document.createElement("div");
    Object.assign(overlay.style, {
      position: "fixed", inset: "0", zIndex: "1000", display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", gap: "12px", padding: "24px",
      background: "#14141c", color: "#fff", font: "16px sans-serif",
    });
    const status = document.createElement("div");
    status.setAttribute("role", "status");
    status.textContent = "游戏画面已中断";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "重新加载游戏";
    const reload = () => location.reload();
    button.addEventListener("click", reload);
    overlay.append(status, button);
    document.body.append(overlay);

    const recover = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", recover);
      const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea,input:not([type=hidden])");
      if (Array.from(fields).some(field => field.getClientRects().length && field.value.trim())) return;
      try {
        const key = "h5-webgl-recovered-at", now = Date.now();
        if (now - Number(sessionStorage.getItem(key)) < 60_000) return;
        sessionStorage.setItem(key, String(now));
      } catch { return; }
      status.textContent = "游戏画面已中断，正在恢复…";
      setTimeout(reload, 350);
    };
    document.addEventListener("visibilitychange", recover);
    recover();
  }, { once: true });
}

watchWebGL();

director.once(Director.EVENT_AFTER_SCENE_LAUNCH, async () => {
  profiler.hideStats();
  fitView();
  const canvas = director.getScene()!.getComponentInChildren(Canvas)!.node;
  const q = startupQuery();
  // the skill preview pages (?skilltune=, ?skillbtn=, ?skilldemo=) need no account: they show a hero against a dummy from the release tables alone,
  // so they open straight from the Cocos hero picker without the login page
  const previewSpec = q.get("skilltune") || q.get("skillbtn") || q.get("skilldemo");
  const pickHero = q.has("heroPicker") || location.pathname === "/heroes";
  const teams = q.get("skillpreview") === "team";
  const adminPreview = q.get("skillpreview") === "admin";
  const heroPreview = /^(\d{1,7})_(\d{1,2})$/.exec(q.get("skillpreview") ?? "");
  const { log, release, page, servers } = await prepareH5(canvas, !!previewSpec || adminPreview || !!heroPreview || teams || pickHero);
  if (pickHero) {
    screen.on("window-resize", fitView);
    await buildHeroPicker(canvas);
    return;
  }
  if (teams) {
    screen.on("window-resize", fitView);
    const scene = await buildBattleScene(new Windows(canvas).layer("popup"), "heroPreview");
    teamPreview(scene, {hero: Number(q.get("hero")) || undefined, star: Number(q.get("star")) || undefined}, () => location.assign("/?heroPicker=1"));
    return;
  }
  if (heroPreview) {
    screen.on("window-resize",fitView);
    const preview=await buildSkillPreview(new Windows(canvas).layer("popup"), log, () => location.assign(location.pathname));
    await preview.open(Number(heroPreview[1]),Number(heroPreview[2]));
    return;
  }
  if (adminPreview) {
    screen.on("window-resize", fitView);
    await runAdminBattle(new Windows(canvas).layer("popup"));
    return;
  }
  if (previewSpec) {
    screen.on("window-resize", fitView);
    try {
      const scene = await buildBattleScene(new Windows(canvas).layer("popup"), "preview");
      try {
        if (q.get("skilltune")) await runSkillTune(scene, previewSpec);
        else if (q.get("skillbtn")) await runSkillButtons(scene, previewSpec);
        else await runSkillDemo(scene, previewSpec);
      } catch (e) { scene.stop(); throw e; }
    } catch (e) {
      console.warn(`skill preview: ${(e as Error).stack ?? e}`);
    }
    return;
  }
  if (page) {
    screen.on("window-resize", () => { fitView(); page.relayout(); });
    mountH5Login(canvas, page, release, servers, q, log);
  }
});
