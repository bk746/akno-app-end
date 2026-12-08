import { TARGET_FALLBACK_MS, STABILITY_MS } from "./tourConstants";
import {
  createStabilityTracker,
  settleTargetAnimations,
} from "./tourTargetStability";
import type { TourPageId, TourSelector } from "./tourSteps";
import {
  isTargetCenterInVisualViewport,
  resolveTarget,
  resolveTargetLoose,
} from "./tourNav";

async function waitTargetGeometryStable(el: HTMLElement): Promise<void> {
  await settleTargetAnimations(el);
  const tracker = createStabilityTracker();
  tracker.reset();
  const deadline = Date.now() + STABILITY_MS;
  while (Date.now() < deadline) {
    if (tracker.sample(el)) return;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

async function scrollTargetIntoViewIfNeeded(el: HTMLElement): Promise<void> {
  if (isTargetCenterInVisualViewport(el)) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  const deadline = Date.now() + 900;
  while (Date.now() < deadline) {
    if (isTargetCenterInVisualViewport(el)) break;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  await settleTargetAnimations(el);
}

/** Attend une cible de tour de page jusqu'à maxMs (MO + rAF), scroll si besoin, puis stabilité. */
export async function waitForPageTourTarget(
  page: TourPageId,
  selector: TourSelector,
  maxMs = TARGET_FALLBACK_MS,
): Promise<HTMLElement | null> {
  const resolved = await new Promise<HTMLElement | null>((done) => {
    const deadline = Date.now() + maxMs;
    let rafId = 0;
    let finished = false;

    const finish = (el: HTMLElement | null) => {
      if (finished) return;
      finished = true;
      observer.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
      done(el);
    };

    const tick = () => {
      if (finished) return;
      if (Date.now() > deadline) {
        finish(resolveTarget(page, selector));
        return;
      }

      const loose = resolveTargetLoose(page, selector);
      if (loose && !isTargetCenterInVisualViewport(loose)) {
        loose.scrollIntoView({ block: "center", behavior: "smooth" });
      }

      const el = resolveTarget(page, selector);
      if (el) {
        finish(el);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    const observer = new MutationObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(tick);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden", "aria-hidden"],
    });

    rafId = requestAnimationFrame(tick);
  });

  const found =
    resolved && resolved.isConnected
      ? resolved
      : resolveTarget(page, selector);
  if (!found) return null;

  await scrollTargetIntoViewIfNeeded(found);
  const afterScroll = resolveTarget(page, selector);
  if (!afterScroll) return null;

  await waitTargetGeometryStable(afterScroll);
  return resolveTarget(page, selector) ?? afterScroll;
}