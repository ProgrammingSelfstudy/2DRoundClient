// Resources come from the CDN at run time, never from the project: the server (/client/config) says where the release manifest is, the
// manifest maps a logical path ("boot/loading_bg.webp") to a file named by its content hash. See docs/PATHS.md.
import { ImageAsset, Rect, Size, SpriteFrame, Texture2D, Vec2, assetManager } from "cc";
import { assetStats } from "./assetstats";
import { createPmaLoader } from "./pmadecode";
import { PageAssetError } from "./polishstate";
import { fetchRelease, prefetchRelease } from "./shared/release";

const LOGIN_API = "/loginapi"; // the page's own server forwards this to the login service
export const PLATFORM = "h5";
export const CLIENT_VERSION = "0.1";
const CLIENT_CONFIG_URL = `${LOGIN_API}/client/config?platform=${PLATFORM}&ver=${CLIENT_VERSION}`;

let currentRelease: Awaited<ReturnType<typeof fetchRelease>>;
let lastLoad = 0;
let lastApplied = 0;
const frames = new Map<string, Promise<SpriteFrame>>();

export function prefetchStartupRelease() {
  const take = prefetchRelease(CLIENT_CONFIG_URL);
  if (take) return { id: ++lastLoad, take };
}

export async function loadRelease(startup?: ReturnType<typeof prefetchStartupRelease>): Promise<{ version: string; notice: string; forceUpdate: boolean; wsUrl: string }> {
  const early = startup?.take();
  const id = early ? startup.id : ++lastLoad;
  const next = await (early ?? fetchRelease(CLIENT_CONFIG_URL, location));
  // A slower startup response must not roll back a release installed by a later refresh.
  if (id > lastApplied) {
    currentRelease = next;
    lastApplied = id;
  }
  const { manifest, notice, forceUpdate, wsUrl } = currentRelease;
  return { version: manifest.version, notice, forceUpdate, wsUrl };
}

export function fileUrl(logical: string): string {
  const f = currentRelease?.manifest.files[logical];
  if (!f) throw new PageAssetError(logical);
  return `${currentRelease.cdnBase}/f/${f.hash.slice(0, 2)}/${f.hash}.${f.ext}`;
}

// whether the release carries a file (a model's action file may be missing: its animation then lives in another file of the model)
export function hasFile(logical: string): boolean {
  return !!currentRelease?.manifest.files[logical];
}

export function assetGroup(logical: string): string {
  return currentRelease?.manifest.files[logical]?.group ?? "(ungrouped)";
}

const pages = new Map<string, Promise<Texture2D>>();

// the texture of an image in the manifest; loaded once and shared by every frame cut from it
export function texture(logical: string): Promise<Texture2D> {
  let p = pages.get(logical);
  if (!p) {
    p = new Promise<Texture2D>((resolve, reject) => {
      const f = currentRelease?.manifest.files[logical];
      if (!f) return reject(new PageAssetError(logical));
      assetManager.loadRemote<ImageAsset>(fileUrl(logical), { ext: "." + f.ext }, (err, img) => {
        if (err || !img) return reject(new PageAssetError(logical, err));
        const tex = new Texture2D();
        tex.image = img;
        assetStats?.texture(assetGroup(logical), tex.width, tex.height, false);
        resolve(tex);
      });
    });
    pages.set(logical, p);
    void p.catch(() => { if (pages.get(logical) === p) pages.delete(logical); });
  }
  return p;
}

const premultiplied = createPmaLoader();
const pmaPages = new Map<string, Promise<Texture2D>>();

// The same image with its colours multiplied by its alpha. A Spine slot blended as "screen" or "multiply" takes the colour of a pixel whatever its
// alpha, so the colour a picture keeps in its transparent parts would show (a green band across 索隆's purple slash); the original's engine
// premultiplies every PNG as it loads, and so must the models that have such slots (spine.ts).
export function texturePma(logical: string): Promise<Texture2D> {
  let p = pmaPages.get(logical);
  if (!p) {
    p = (async () => {
      const { width, height, data } = await premultiplied(fileUrl(logical)).catch(e => { throw new PageAssetError(logical, e); });
      const tex = new Texture2D();
      tex.image = new ImageAsset({ _data: data, _compressed: false, width, height, format: Texture2D.PixelFormat.RGBA8888 });
      assetStats?.texture(assetGroup(logical), width, height, true);
      return tex;
    })();
    pmaPages.set(logical, p);
    void p.catch(() => { if (pmaPages.get(logical) === p) pmaPages.delete(logical); });
  }
  return p;
}

// a whole image as one sprite frame
export function spriteFrame(logical: string): Promise<SpriteFrame> {
  let p = frames.get(logical);
  if (!p) {
    p = texture(logical).then(tex => {
      const sf = new SpriteFrame();
      sf.texture = tex;
      assetStats?.frame(assetGroup(logical), sf, false);
      return sf;
    });
    frames.set(logical, p);
    void p.catch(() => { if (frames.get(logical) === p) frames.delete(logical); });
  }
  return p;
}

export async function loadJson<T>(logical: string): Promise<T> {
  const url = fileUrl(logical);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } catch (e) { throw new PageAssetError(logical, e); }
}

interface AtlasFrame { x: number; y: number; w: number; h: number; rotated: boolean; ox: number; oy: number; sw: number; sh: number; }
interface Atlas { texture: string; size: number[]; frames: { [name: string]: AtlasFrame }; }
const atlases = new Map<string, Promise<Atlas>>();

// One frame of an atlas ("ui/common/common.json", "common_1002.png"). `cap` is the nine-slice middle rectangle (x, y, w, h, measured from the
// top-left of the frame, as Cocos Studio writes it); with it the frame stretches without distorting its corners.
export async function atlasFrame(atlas: string, name: string, cap?: number[]): Promise<SpriteFrame> {
  let a = atlases.get(atlas);
  if (!a) {
    a = loadJson<Atlas>(atlas).then(data => {
      assetStats?.atlas(assetGroup(atlas));
      return data;
    });
    atlases.set(atlas, a);
    void a.catch(() => { if (atlases.get(atlas) === a) atlases.delete(atlas); });
  }
  const at = await a;
  const f = at.frames[name];
  if (!f) throw new PageAssetError(`${atlas}#${name}`);
  const sf = new SpriteFrame();
  sf.texture = await texture(at.texture);
  sf.rect = new Rect(f.x, f.y, f.w, f.h);
  sf.rotated = f.rotated;
  sf.offset = new Vec2(f.ox, f.oy);
  sf.originalSize = new Size(f.sw, f.sh);
  if (cap) {
    // a cap rectangle that reaches past the picture (common_1018: 22 by 63 inside 58 by 51) leaves that direction unstretched; cocos tolerates it,
    // Creator turns it into a negative inset and draws the picture small
    const stretchX = cap[2] > 0 && cap[0] + cap[2] <= f.w, stretchY = cap[3] > 0 && cap[1] + cap[3] <= f.h;
    sf.insetLeft = stretchX ? cap[0] : 0;
    sf.insetRight = stretchX ? f.w - cap[0] - cap[2] : 0;
    sf.insetTop = stretchY ? cap[1] : 0;
    sf.insetBottom = stretchY ? f.h - cap[1] - cap[3] : 0;
  }
  assetStats?.frame(assetGroup(atlas), sf, true);
  return sf;
}
