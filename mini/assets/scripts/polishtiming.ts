const PREFIX = "2dround:";
type Clock = Pick<Performance, "now" | "mark" | "measure">;
type Phase = "login-ready" | "city-ready" | "first-battle-ready";

export function playtestTimings(clock: Clock, nextFrame: (callback: () => void) => void) {
  const recorded = new Set<Phase>();
  const ready = (phase: Phase, measures: [name: string, start: number][], visible: () => boolean) => {
    if (recorded.has(phase)) return;
    // The second callback follows an opportunity to draw the first frame.
    nextFrame(() => nextFrame(() => {
      if (recorded.has(phase) || !visible()) return;
      recorded.add(phase);
      try {
        const end = PREFIX + phase;
        clock.mark(end);
        for (const [name, start] of measures) clock.measure(PREFIX + name, { start, end });
      } catch { /* Timing support must not affect gameplay. */ }
    }));
  };
  return {
    now: () => clock.now(),
    loginReady: (visible: () => boolean) => ready("login-ready", [["navigation-to-login", 0]], visible),
    cityReady: (start: number, visible: () => boolean) => ready("city-ready", [
      ["navigation-to-city", 0], ["login-to-city", start],
    ], visible),
    firstBattleReady: (start: number, visible: () => boolean) => ready("first-battle-ready", [["first-battle-load", start]], visible),
  };
}

export const h5Timing = playtestTimings(performance, callback => requestAnimationFrame(callback));
