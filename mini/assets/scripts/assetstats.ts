// Diagnostics for objects returned by cdn.ts and spine.ts. Keep no strong asset references.
interface Counts {
  textures: number; pmaTextures: number; rgbaBytes: number; models: number; atlasJson: number;
  cachedFrames: number; atlasFramesCreated: number;
}
const zero = (): Counts => ({
  textures: 0, pmaTextures: 0, rgbaBytes: 0, models: 0, atlasJson: 0, cachedFrames: 0, atlasFramesCreated: 0,
});
type Frame = { readonly isValid: boolean };
type FrameRef = { deref(): Frame | undefined };

function counters() {
  const groups = new Map<string, Counts>();
  const frameRefs = new Map<string, Set<FrameRef>>();
  // WeakRef is optional on older WebGL1 browsers. Cached/created counts still work there.
  const Ref = (globalThis as { WeakRef?: new (frame: Frame) => FrameRef }).WeakRef;
  function group(name: string) {
    let counts = groups.get(name);
    if (!counts) groups.set(name, counts = zero());
    return counts;
  }
  function reachable(name: string) {
    if (!Ref) return null;
    const refs = frameRefs.get(name);
    refs?.forEach(ref => { if (!ref.deref()?.isValid) refs.delete(ref); });
    return refs?.size ?? 0;
  }
  return {
    texture(name: string, width: number, height: number, pma: boolean) {
      const c = group(name);
      c.textures++;
      if (pma) c.pmaTextures++;
      c.rgbaBytes += width * height * 4;
    },
    model(name: string) { group(name).models++; },
    atlas(name: string) { group(name).atlasJson++; },
    frame(name: string, frame: Frame, fromAtlas: boolean) {
      const c = group(name);
      if (fromAtlas) c.atlasFramesCreated++;
      else c.cachedFrames++;
      if (Ref) {
        let refs = frameRefs.get(name);
        if (!refs) frameRefs.set(name, refs = new Set());
        refs.add(new Ref(frame));
      }
    },
    snapshot() {
      const total = zero();
      let live = 0;
      const byGroup = Array.from(groups, ([name, c]) => {
        for (const key of Object.keys(total) as (keyof Counts)[]) total[key] += c[key];
        const reachableFrames = reachable(name);
        live += reachableFrames ?? 0;
        return { group: name, ...c, reachableFrames };
      });
      return { total: { ...total, reachableFrames: Ref ? live : null }, byGroup };
    },
  };
}

export let assetStats: ReturnType<typeof counters> | undefined;

export function enableAssetStats(): void {
  if (assetStats) return;
  const stats = assetStats = counters();
  Object.assign(globalThis, { h5AssetStats() {
    const snapshot = stats.snapshot();
    console.table([{ group: "TOTAL", ...snapshot.total }, ...snapshot.byGroup]);
    return snapshot;
  } });
}
