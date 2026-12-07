import { ANIM_SETTLE_MS, STABLE_FRAMES } from "./tourConstants";
import { holesEqual, measureHole, type HoleMetrics } from "./tourHole";
import { isTourChromeBusy } from "./tourNav";

function ancestorChain(el: HTMLElement): HTMLElement[] {
  const list: HTMLElement[] = [];
  let node: HTMLElement | null = el;
  while (node) {
    list.push(node);
    node = node.parentElement;
  }
  return list;
}

export async function settleTargetAnimations(el: HTMLElement): Promise<void> {
  const nodes = ancestorChain(el);
  const animations = nodes.flatMap((node) => {
    try {
      return node.getAnimations({ subtree: false });
    } catch {
      return [];
    }
  });
  if (animations.length === 0) return;
  await Promise.race([
    Promise.allSettled(animations.map((a) => a.finished)),
    new Promise<void>((r) => window.setTimeout(r, ANIM_SETTLE_MS)),
  ]);
}

export type StabilityTracker = {
  reset: () => void;
  sample: (el: HTMLElement) => HoleMetrics | null;
};

export function createStabilityTracker(): StabilityTracker {
  let hits = 0;
  let last: HoleMetrics | null = null;

  return {
    reset() {
      hits = 0;
      last = null;
    },
    sample(el: HTMLElement) {
      if (isTourChromeBusy()) {
        hits = 0;
        last = null;
        return null;
      }
      const measured = measureHole(el);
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