import { Canvas, Color, Node, Sprite, SpriteFrame, Texture2D } from "cc";
import { canvasButton, canvasColors, canvasPanel, canvasRows, canvasScroll, canvasText } from "./canvasui";
import { H, W } from "./design";
import { uiNode } from "./moduleui";
import { solidSprite } from "./ui";

// The hit cue belongs to the PAG's own timeline, including when the browser drops frames.
const base = "/assets/preview/";
const runtime = base + "libpag-4.3.51/";
const OPENING_FRAME = 1, FIELD_FRAME = 91, SHOCKWAVE_FRAME = 110, PIERCE_HIT = 4;

export function usesPiercingPreview(hero: number, skill: number) {
  return hero === 70502 && Math.floor(skill / 10) === 54530;
}

export interface PiercingTarget {
  pos: number;
  name: string;
  hero: boolean;
  before: number;
  after: number;
  loss: number;
}

interface PagFile {
  width(): number;
  height(): number;
  duration(): number;
  frameRate(): number;
  destroy(): void;
}
interface PagView {
  // The bundled web libpag's video reader owns the native decoder for this single-track PAG.
  player: { videoReaders: { getVideo(): HTMLVideoElement }[] };
  setProgress(progress: number): void;
  currentFrame(): number;
  flush(): Promise<boolean>;
  destroy(): void;
}
interface PagModule {
  PAGFile: { load(bytes: ArrayBuffer): Promise<PagFile> };
  PAGView: { init(file: PagFile, canvas: HTMLCanvasElement, options: { useScale: boolean; firstFrame: boolean }): Promise<PagView> };
}
type PagWindow = Window & { libpag?: { PAGInit(options: { locateFile(name: string): string }): Promise<PagModule> } };

let assets: Promise<[PagModule, ArrayBuffer]> | undefined;
async function loadRuntime() {
  const host = window as PagWindow;
  if (!host.libpag) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = runtime + "libpag.min.js";
      script.onload = () => resolve();
      script.onerror = () => { script.remove(); reject(new Error("PAG 播放器加载失败，请重新点技能")); };
      document.head.appendChild(script);
    });
  }
  return host.libpag!.PAGInit({ locateFile: name => runtime + name });
}
export function preloadPiercingPreview() {
  if (!assets) {
    const bytes = fetch(base + "piercing-wille-cinematic.pag", { cache: "no-cache" }).then(response => {
      if (!response.ok) throw new Error("穿刺波动动画加载失败，请重新点技能");
      return response.arrayBuffer();
    });
    assets = Promise.all([loadRuntime(), bytes]).catch(error => { assets = undefined; throw error; });
  }
  return assets;
}

// libpag allows its hardware video texture to trail the composition clock by three frames.
// At the opening, cut and hit we need the decoded frame before showing the picture or changing HP.
async function decodeStrikeFrame(video: HTMLVideoElement, frame: number, rate: number, signal: AbortSignal) {
  video.pause();
  const time = (frame + .25) / rate;
  if (signal.aborted || (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - time) < .0001)) return;
  await new Promise<void>((resolve, reject) => {
    const finish = () => {
      clearTimeout(timeout);
      video.removeEventListener("seeked", ready);
      video.removeEventListener("error", failed);
      signal.removeEventListener("abort", ready);
    };
    const ready = () => { finish(); resolve(); };
    const failed = () => { finish(); reject(new Error("穿刺波动画面解码失败，请重试")); };
    const timeout = window.setTimeout(failed, 2500);
    video.addEventListener("seeked", ready);
    video.addEventListener("error", failed);
    signal.addEventListener("abort", ready);
    try { video.currentTime = time; } catch { failed(); }
  });
}

const fmt = new Intl.NumberFormat("zh-CN");
function showImpact(stage: Node, targets: PiercingTarget[]) {
  const receipt = canvasPanel(stage, "hit_receipt", 628, 122, 0, H / 2 - 91);
  const count = targets.length ? "命中 " + targets.length + " 人" : "未命中敌方";
  canvasText(receipt, "hit_count", count, -107, 26, 377, 48, 30, canvasColors.accent);
  const summary = targets.length ? targets.map(target => (target.hero ? target.name + " " : "") +
    target.pos + "号 " + (target.loss ? "−" : "") + fmt.format(target.loss)).join("  ·  ") : "穿刺波动 · " + PIERCE_HIT.toFixed(2) + " 秒";
  canvasText(receipt, "damage", summary, 0, -28, 586, 53, 22);
  if (!targets.length) return;
  const expanded = canvasPanel(stage, "hit_details", 628, 306, 0, H / 2 - 319);
  expanded.active = false;
  const toggle = canvasButton(receipt, "details", "血量明细", 217, 25, 148, 47, () => {
    expanded.active = !expanded.active;
    toggle.label.string = expanded.active ? "收起明细" : "血量明细";
  });
  const list = canvasScroll(expanded, "targets", 0, -1, 590, 282);
  canvasRows(list, targets.flatMap(target => [
    { text: target.pos + "号位 · " + target.name + (target.after === 0 ? " · 阵亡" : ""), heading: true },
    { text: "生命 " + fmt.format(target.before) + " → " + fmt.format(target.after) + "  ·  扣血 " + fmt.format(target.loss) },
  ]));
}

export async function playPiercingPreview(parent: Node, signal: AbortSignal, drawField: (picture: HTMLCanvasElement, fadeOut: number) => void | Promise<void>, impact: (seconds: number) => PiercingTarget[]) {
  const [pag, bytes] = await preloadPiercingPreview();
  if (signal.aborted) return;
  const file = await pag.PAGFile.load(bytes);
  const rate = file.frameRate(), duration = file.duration() / 1000;
  const frames = Math.round(duration * rate / 1000), cue = Math.round(PIERCE_HIT * rate);
  let host = parent;
  for (let ancestor: Node | null = parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor.getComponent(Canvas)) {
      host = ancestor;
      break;
    }
  }
  const stage = uiNode(host, "piercing_preview", 0, 0, W, H);
  stage.active = false;
  const backdrop = uiNode(stage, "backdrop", 0, 0, W * 3, H * 3);
  solidSprite(backdrop, new Color(16, 14, 22));
  const poster = uiNode(stage, "cinematic", 0, 0, W, H);
  const texture = new Texture2D();
  const frameTexture = new SpriteFrame();
  frameTexture.packable = false;
  const canvas = document.createElement("canvas"); // libpag's offscreen decoder surface
  canvas.width = file.width();
  canvas.height = file.height();
  texture.reset({ width: canvas.width, height: canvas.height, format: Texture2D.PixelFormat.RGBA8888 });
  frameTexture.texture = texture;
  const sprite = poster.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  sprite.spriteFrame = frameTexture;
  const controls: Node[] = [];
  function hideControls(node: Node) {
    for (const child of node.children) {
      if (!child.activeInHierarchy || child === stage) continue;
      if (child.name === "skill_training" || child.name === "team_preview") {
        controls.push(child);
        child.active = false;
      } else hideControls(child);
    }
  }
  let view: PagView | undefined;
  let video: HTMLVideoElement | undefined;
  let landed = false;
  let raf = 0;
  let wake: (() => void) | undefined;
  const cancel = () => { if (stage.isValid) stage.active = false; cancelAnimationFrame(raf); wake?.(); };
  let previous = performance.now();
  const resetTick = () => { previous = performance.now(); };
  try {
    if (signal.aborted) return;
    signal.addEventListener("abort", cancel);
    // Flush only one frame at a time. A slow decoder must present the cue before it may skip ahead.
    view = await pag.PAGView.init(file, canvas, { useScale: false, firstFrame: false });
    if (signal.aborted) return;
    await view.flush();
    if (signal.aborted) return;
    video = view.player.videoReaders[0]?.getVideo();
    if (!video) throw new Error("无法加载穿刺波动的视频轨道，请重试");
    // Keep the battlefield visible while decoding the first picture with content.
    await decodeStrikeFrame(video, OPENING_FRAME, rate, signal);
    if (signal.aborted) return;
    view.setProgress((OPENING_FRAME + 0.25) / frames);
    await view.flush();
    if (signal.aborted) return;
    let elapsed = 0, last = view.currentFrame(), fieldVisible = false;
    texture.uploadData(canvas);
    hideControls(host);
    stage.setSiblingIndex(host.children.length - 1);
    stage.active = true;
    void video.play().catch(() => {});
    resetTick();
    document.addEventListener("visibilitychange", resetTick);
    while (!signal.aborted && elapsed < duration) {
      await new Promise<void>(resolve => { wake = resolve; raf = requestAnimationFrame(() => resolve()); });
      if (signal.aborted) return;
      const now = performance.now();
      if (!document.hidden) {
        const step = now - previous;
        // Present every frame of the sword's descent, including when mobile decoding stalls.
        elapsed += fieldVisible && !landed ? Math.min(step, 1000 / rate) : step;
      }
      previous = now;
      if (!fieldVisible) elapsed = Math.min(elapsed, FIELD_FRAME * 1000 / rate);
      else if (!landed) elapsed = Math.min(elapsed, PIERCE_HIT * 1000);
      const nextCue = !landed ? cue : last < SHOCKWAVE_FRAME ? SHOCKWAVE_FRAME : frames - 1;
      const limit = last < FIELD_FRAME - 1 ? FIELD_FRAME - 1 : nextCue;
      const frame = Math.min(Math.floor(elapsed * rate / 1000 + 1e-6), limit);
      if (document.hidden || frame <= last) continue;
      if ((frame >= FIELD_FRAME - 1 && frame <= cue) || frame === SHOCKWAVE_FRAME) {
        await decodeStrikeFrame(video, frame, rate, signal);
        if (signal.aborted) return;
      }
      view.setProgress((frame + 0.25) / frames);
      await view.flush();
      if (signal.aborted) return;
      last = frame;
      const presented = view.currentFrame();
      const seconds = presented / rate;
      // Keep the last cinematic texture visible until Cocos has drawn the first field picture.
      if (presented < FIELD_FRAME) texture.uploadData(canvas);
      if (presented >= FIELD_FRAME) {
        // The final 14 frames dissolve the registered movie back into the campaign scenery.
        const painted = drawField(canvas, Math.max(0, (presented - (frames - 15)) / 14));
        if (!fieldVisible) {
          await painted;
          if (signal.aborted) return;
          fieldVisible = true;
          backdrop.active = poster.active = false;
        }
      }
      if (!landed && presented >= cue) {
        const targets = impact(seconds);
        landed = true;
        showImpact(stage, targets);
      }
      if (presented === cue || presented === SHOCKWAVE_FRAME) void video.play().catch(() => {}); // Resume after a precise seek.
    }
    if (!landed && !signal.aborted) throw new Error("穿刺波动未到达命中帧，请重试");
  } catch (error) {
    // A decoder error after impact must not roll back the applied report or charge the hit twice.
    if (!landed) throw error;
    console.warn("穿刺波动收尾动画播放失败", error);
  } finally {
    signal.removeEventListener("abort", cancel);
    document.removeEventListener("visibilitychange", resetTick);
    for (const control of controls) if (control.isValid) control.active = true;
    if (stage.isValid) stage.destroy();
    frameTexture.destroy();
    texture.destroy();
    video?.pause();
    view?.destroy();
    file.destroy();
  }
}
