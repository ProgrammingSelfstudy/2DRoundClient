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
function showImpact(panel: HTMLElement, targets: PiercingTarget[]) {
  const heading = document.createElement("header");
  const count = document.createElement("strong");
  count.textContent = targets.length ? "命中 " + targets.length + " 人" : "未命中敌方";
  const time = document.createElement("span");
  time.textContent = "穿刺波动 · " + PIERCE_HIT.toFixed(2) + " 秒";
  heading.append(count, time);
  if (targets.length) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const toggle = document.createElement("span");
    toggle.className = "receipt-toggle";
    toggle.textContent = "血量明细";
    heading.appendChild(toggle);
    summary.appendChild(heading);
    details.appendChild(summary);
    const table = document.createElement("table");
    table.innerHTML = "<thead><tr><th>受击目标</th><th>命中前 → 命中后</th><th>扣血</th></tr></thead>";
    const body = table.createTBody();
    const losses = document.createElement("div");
    losses.className = "receipt-losses";
    for (const target of targets) {
      const row = body.insertRow();
      row.dataset.pos = String(target.pos);
      row.insertCell().textContent = target.pos + "号位 · " + target.name;
      const health = row.insertCell();
      health.textContent = fmt.format(target.before) + " → " + fmt.format(target.after);
      if (target.after === 0) {
        const dead = document.createElement("small");
        dead.textContent = "阵亡";
        health.appendChild(dead);
      }
      row.insertCell().textContent = (target.loss ? "−" : "") + fmt.format(target.loss);
      const loss = document.createElement("span");
      if (target.hero) {
        const name = document.createElement("b");
        name.textContent = target.name;
        loss.appendChild(name);
      }
      loss.append(target.pos + "号 " + (target.loss ? "−" : "") + fmt.format(target.loss));
      losses.appendChild(loss);
    }
    details.appendChild(table);
    panel.append(details, losses);
  } else panel.appendChild(heading);
  panel.hidden = false;
}

export async function playPiercingPreview(signal: AbortSignal, drawField: (picture: HTMLCanvasElement, fadeOut: number) => void | Promise<void>, impact: (seconds: number) => PiercingTarget[]) {
  const [pag, bytes] = await preloadPiercingPreview();
  if (signal.aborted) return;
  const file = await pag.PAGFile.load(bytes);
  const rate = file.frameRate(), duration = file.duration() / 1000;
  const frames = Math.round(duration * rate / 1000), cue = Math.round(PIERCE_HIT * rate);
  const stage = document.createElement("section");
  stage.className = "piercing-preview";
  stage.setAttribute("aria-label", "穿刺波动技能动画");
  stage.innerHTML = `<style>
    .piercing-preview{position:fixed;inset:0;z-index:12;pointer-events:none;overflow:hidden}
    .piercing-preview::before{content:"";position:absolute;inset:0;background:#100e16}
    .piercing-preview canvas{position:absolute;left:max(0px,calc((100% - 56.25dvh)/2));bottom:max(0px,calc((100% - 177.77778vw)/2));width:min(100%,56.25dvh);height:auto;aspect-ratio:9/16}
    .piercing-preview.on-field::before,.piercing-preview.on-field canvas{opacity:0}
    body:has(.piercing-preview) :is(.skill-training,.team-preview){visibility:hidden}
    .piercing-impact{position:absolute;top:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);box-sizing:border-box;width:min(calc(100% - 16px),530px);max-height:34%;overflow:auto;pointer-events:auto;overscroll-behavior:contain;border:1px solid #b99e72;border-radius:7px;background:#30231d;color:#fff2de;font:14px/1.35 system-ui,sans-serif;font-variant-numeric:tabular-nums;text-align:left;padding:8px 12px}
    .piercing-impact[hidden]{display:none}.piercing-impact header{display:flex;align-items:baseline;justify-content:space-between;gap:6px;color:#ffe0a1}.piercing-impact header strong{font-size:17px}.piercing-impact header span{font-size:12px}
    .piercing-impact table{width:100%;border-collapse:collapse;margin-top:4px}.piercing-impact th,.piercing-impact td{padding:3px 0;border:0}.piercing-impact th{font-size:12px;color:#ddc7af;font-weight:500}.piercing-impact tbody tr{border-top:1px solid #655145}.piercing-impact :is(th,td):nth-child(n+2){text-align:right;white-space:nowrap;padding-left:6px}.piercing-impact td:last-child{color:#ffb4a2;font-weight:700}.piercing-impact small{color:#ffb4a2;margin-left:4px}
    .piercing-impact summary{list-style:none;cursor:pointer}.piercing-impact summary::-webkit-details-marker{display:none}.piercing-impact .receipt-toggle{margin-left:auto;white-space:nowrap}.receipt-toggle::after{content:" ▾"}.piercing-impact details[open] .receipt-toggle::after{content:" ▴"}.piercing-impact .receipt-losses{display:flex;flex-wrap:wrap;gap:2px 12px;margin-top:3px;color:#ffd0bc;font-size:12px}.receipt-losses span{white-space:nowrap;min-width:0}.receipt-losses b{display:block;color:#fff2de;font-weight:600;overflow:hidden;text-overflow:ellipsis}.piercing-impact details[open]+.receipt-losses{display:none}
    @media(max-width:540px){.piercing-impact{padding:5px 9px;font-size:13px;line-height:1.25;background:rgba(35,25,38,.92)}.piercing-impact .receipt-losses{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.piercing-impact details[open]+.receipt-losses{display:none}.piercing-impact table{margin-top:2px}.piercing-impact :is(th,td){padding-top:1px;padding-bottom:1px}}
  </style><canvas aria-hidden="true"></canvas><aside class="piercing-impact" aria-live="polite" hidden></aside>`;
  const canvas = stage.querySelector("canvas")!;
  const panel = stage.querySelector<HTMLElement>(".piercing-impact")!;
  canvas.width = file.width();
  canvas.height = file.height();
  let view: PagView | undefined;
  let video: HTMLVideoElement | undefined;
  let landed = false;
  let heldFrame: HTMLCanvasElement | undefined;
  let raf = 0;
  let wake: (() => void) | undefined;
  const cancel = () => { stage.remove(); cancelAnimationFrame(raf); wake?.(); };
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
    stage.dataset.frame = String(last);
    document.body.appendChild(stage);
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
      stage.dataset.frame = String(presented);
      const seconds = presented / rate;
      if (presented === FIELD_FRAME - 1) {
        // Hold the cinematic picture while the field builds its first frame in Cocos.
        heldFrame = canvas.cloneNode() as HTMLCanvasElement;
        heldFrame.getContext("2d")!.drawImage(canvas, 0, 0);
        stage.insertBefore(heldFrame, panel);
        canvas.style.opacity = "0";
      }
      if (presented >= FIELD_FRAME) {
        // The final 14 frames dissolve the registered movie back into the campaign scenery.
        const painted = drawField(canvas, Math.max(0, (presented - (frames - 15)) / 14));
        if (!fieldVisible) {
          await painted;
          if (signal.aborted) return;
          fieldVisible = true;
          stage.classList.add("on-field");
          heldFrame?.remove();
        }
      }
      if (!landed && presented >= cue) {
        const targets = impact(seconds);
        landed = true;
        showImpact(panel, targets);
        stage.classList.add("landed");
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
    stage.remove();
    video?.pause();
    view?.destroy();
    file.destroy();
  }
}
