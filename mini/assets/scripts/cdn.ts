// Resources come from the CDN at run time, never from the project: the server (/client/config) says where the release manifest is, the
// manifest maps a logical path ("boot/loading_bg.webp") to a file named by its content hash. See docs/PATHS.md.
import { ImageAsset, Rect, Size, SpriteFrame, Texture2D, Vec2, assetManager, sys } from "cc";
import { PageAssetError } from "./polishstate";
import { CLIENT_VERSION, fetchRelease, type Manifest } from "./shared/release";

const LOGIN_API = "/loginapi"; // the page's own server forwards this to the login service
export const PLATFORM = "h5";
export { CLIENT_VERSION };

let cdnBase = "";
let manifest: Manifest | null = null;
const frames = new Map<string, Promise<SpriteFrame>>();

let pendingFull: (() => Promise<Manifest>) | undefined;
let full: Promise<Manifest> | undefined;

export function prefetchFullRelease(): Promise<Manifest | null> {
  const load = pendingFull;
  if (!load) return Promise.resolve(manifest);
  return full ??= load().catch(error => {
    if (pendingFull === load) full = undefined;
    throw error;
  });
}

export async function completeRelease(): Promise<void> {
  const load = pendingFull;
  if (!load) return;
  const value = await prefetchFullRelease();
  if (value && pendingFull === load) { manifest = value; pendingFull = undefined; }
}

export async function loadRelease(preferBoot = false): Promise<{ version: string; notice: string; forceUpdate: boolean; wsUrl: string }> {
  const next = await fetchRelease(`${LOGIN_API}/client/config?platform=${PLATFORM}&ver=${CLIENT_VERSION}`, location, preferBoot);
  cdnBase = next.cdnBase;
  if (manifest) { pages.clear(); pmaPages.clear(); frames.clear(); atlases.clear(); }
  manifest = next.manifest;
  pendingFull = next.loadFull;
  full = undefined;
  return { version: manifest.version, notice: next.notice, forceUpdate: next.forceUpdate, wsUrl: next.wsUrl };
}

export function fileUrl(logical: string): string {
  const f = manifest?.files[logical];
  if (!f) throw new PageAssetError(logical);
  return `${cdnBase}/f/${f.hash.slice(0, 2)}/${f.hash}.${f.ext}`;
}

// whether the release carries a file (a model's action file may be missing: its animation then lives in another file of the model)
export function hasFile(logical: string): boolean {
  return !!manifest?.files[logical];
}

const pages = new Map<string, Promise<Texture2D>>();

async function textureImage(logical: string): Promise<ImageAsset> {
  const f = manifest?.files[logical];
  if (!f) throw new PageAssetError(logical);
  const url = fileUrl(logical);
  // Several fighters can need their hurt atlases in the same frame. Decode Spine pages
  // before WebGL uploads them, using the same straight alpha as Creator's bitmap loader.
  if (logical.startsWith("spine/") && sys.hasFeature(sys.Feature.IMAGE_BITMAP) && typeof createImageBitmap === "function") {
    try {
      const response = await fetch(url);
      if (response.ok) {
        const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: "none" });
        return new ImageAsset(bitmap);
      }
    } catch { /* Some browsers only decode this image through the DOM loader. */ }
  }
  return new Promise((resolve, reject) => {
    assetManager.loadRemote<ImageAsset>(url, { ext: "." + f.ext }, (err, img) => {
      if (err || !img) reject(new PageAssetError(logical, err));
      else resolve(img);
    });
  });
}

// the texture of an image in the manifest; loaded once and shared by every frame cut from it
export function texture(logical: string): Promise<Texture2D> {
  let p = pages.get(logical);
  if (!p) {
    p = textureImage(logical).then(img => {
      const tex = new Texture2D();
      tex.image = img;
      return tex;
    });
    pages.set(logical, p);
    void p.catch(() => { if (pages.get(logical) === p) pages.delete(logical); });
  }
  return p;
}

const pmaPages = new Map<string, Promise<Texture2D>>();

// The same image with its colours multiplied by its alpha. A Spine slot blended as "screen" or "multiply" takes the colour of a pixel whatever its
// alpha, so the colour a picture keeps in its transparent parts would show (a green band across 索隆's purple slash); the original's engine
// premultiplies every PNG as it loads, and so must the models that have such slots (spine.ts).
export function texturePma(logical: string): Promise<Texture2D> {
  let p = pmaPages.get(logical);
  if (!p) {
    p = (async () => {
      const res = await fetch(fileUrl(logical));
      if (!res.ok) throw new Error(`${logical}: ${res.status}`);
      const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: "none" });
      const c = document.createElement("canvas");
      c.width = bmp.width;
      c.height = bmp.height;
      const g = c.getContext("2d")!;
      try { g.drawImage(bmp, 0, 0); } finally { bmp.close(); }
      const px = g.getImageData(0, 0, c.width, c.height).data; // straight alpha
      const out = new Uint8Array(px.length);
      for (let i = 0; i < px.length; i += 4) {
        const a = px[i + 3];
        out[i] = (px[i] * a + 127) / 255;
        out[i + 1] = (px[i + 1] * a + 127) / 255;
        out[i + 2] = (px[i + 2] * a + 127) / 255;
        out[i + 3] = a;
      }
      const tex = new Texture2D();
      tex.image = new ImageAsset({ _data: out, _compressed: false, width: c.width, height: c.height, format: Texture2D.PixelFormat.RGBA8888 });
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
function atlasData(atlas: string): Promise<Atlas> {
  let a = atlases.get(atlas);
  if (!a) {
    atlases.set(atlas, (a = loadJson<Atlas>(atlas)));
    void a.catch(() => { if (atlases.get(atlas) === a) atlases.delete(atlas); });
  }
  return a;
}

function cityAtlas(atlas: string): string | undefined {
  if (atlas === "ui/common/common.json" && hasFile("boot/city-common.json")) return "boot/city-common.json";
}

export async function warmAtlas(atlas: string): Promise<void> {
  await texture((await atlasData(cityAtlas(atlas) ?? atlas)).texture);
}

export async function atlasFrame(atlas: string, name: string, cap?: number[]): Promise<SpriteFrame> {
  const compact = cityAtlas(atlas);
  const city = compact ? await atlasData(compact) : undefined;
  const at = city?.frames[name] ? city : await atlasData(atlas);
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
  return sf;
}
