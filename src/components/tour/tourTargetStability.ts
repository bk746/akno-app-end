import { STABLE_FRAMES, STABILITY_MS } from "./tourConstants";
import { holesEqual, measureHoleForVeil, type HoleMetrics } from "./tourHole";
import { isTourChromeBusy } from "./tourNav";

export async function settleTargetAnimations(
  el: HTMLElement,
  maxMs = STABILITY_MS,
): Promise<void> {
  let animations: Animation[] = [];
  try {
    animations = el.getAnimations({ subtree: true });
  } catch {
    return;
  }
  if (animations.length === 0) return;
  await Promise.race([
    Promise.allSettled(animations.map((a) => a.finished)),
    new Promise<void>((r) => window.setTimeout(r, maxMs)),
  ]);
}

export type StabilityTracker = {
  reset: () => void;
  sample: (el: HTMLElement) => HoleMetrics | null;
};

export function createStabilityTracker(): StabilityTracker {
  let hits = 0;
  let last: HoleMetrics | null = null;
  let startedAt = 0;

  return {
    reset() {
      hits = 0;
      last = null;
      startedAt = Date.now();
    },
    sample(el: HTMLElement) {
      if (isTourChromeBusy()) {
        hits = 0;
        last = null;
        return null;
      }
      if (Date.now() - startedAt > STABILITY_MS) {
        return measureHoleForVeil(el);
      }
      const measured = measureHoleForVeil(el);
      if (!measured) {
        hits = 0;
        last = null;
        return null;
      }
      if (last && holesEqual(last, measured)) {
        hits += 1;
      } else {
        hits = 1;
        last = measured;
      }
      if (hits >= STABLE_FRAMES) return measured;
      return null;
    },
  };
}