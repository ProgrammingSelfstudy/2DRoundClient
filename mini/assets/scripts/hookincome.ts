// DungeonData.data_drama_const and TimeTool.GetTimeFormatIII in the original client.
export const HOOK_MAX_SECONDS = 43200;

export class HookIncomeClock {
  private seconds = 0;
  private receivedAt: number | undefined;

  set(seconds: number, now: number): void {
    this.seconds = Number.isFinite(seconds) ? Math.max(0, Math.min(HOOK_MAX_SECONDS, seconds)) : 0;
    this.receivedAt = now;
  }

  read(now: number) {
    const loaded = this.receivedAt !== undefined;
    const seconds = Math.min(HOOK_MAX_SECONDS, Math.floor(this.seconds + (loaded ? Math.max(0, now - this.receivedAt!) / 1000 : 0)));
    const action = seconds >= 3600 ? "action5" : seconds >= 300 ? "action3" : seconds >= 60 ? "action1" : "action";
    const openAction = action === "action5" ? "action6" : action === "action3" ? "action4" : "action2";
    const time = `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, "0")}`;
    return { loaded, seconds, action, openAction, time, progress: seconds / HOOK_MAX_SECONDS, canClaim: loaded && seconds >= 60 };
  }
}
