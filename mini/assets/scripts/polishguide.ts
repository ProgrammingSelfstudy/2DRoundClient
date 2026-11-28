type SkipStorage = Pick<Storage, "getItem" | "setItem">;
export type GuideStep = "city";

export function beginnerGuide(getStorage: () => SkipStorage, srvId: string, rid: number) {
  const key = `2dround.guide.first-campaign.v1.${encodeURIComponent(srvId)}.${rid}`;
  let skipped = false;
  try { skipped = getStorage().getItem(key) === "1"; } catch { /* Storage may be blocked. */ }
  return {
    step(tab: number, maxStage: number | undefined): GuideStep | undefined {
      if (skipped || !srvId || rid <= 0 || maxStage !== 0) return;
      if (tab === 1) return "city";
    },
    skip() {
      skipped = true;
      try { getStorage().setItem(key, "1"); } catch { /* Skip still applies until reload. */ }
    },
  };
}
