import { TARGET_FALLBACK_MS, STABILITY_MS } from "./tourConstants";
import {
  createStabilityTracker,
  settleTargetAnimations,
} from "./tourTargetStability";
import type { TourPageId, TourSelector } from "./tourSteps";
import {
  isTargetCenterInVisualViewport,
  isTargetUsable,
  resolveMissionTarget,
  resolveMissionTargetLoose,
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

type TargetResolvers = {
  resolve: () => HTMLElement | null;
  resolveLoose: () => HTMLElement | null;
};

async function waitForUsableTarget(
  resolvers: TargetResolvers,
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
      const usable = el && isTargetUsable(el) ? el : null;
      done(usable);
    };

    const tick = () => {
      if (finished) return;
      if (Date.now() > deadline) {
        const el = resolvers.resolve();
        finish(el && isTargetUsable(el) ? el : null);
        return;
      }

      const loose = resolvers.resolveLoose();
      if (loose && !isTargetCenterInVisualViewport(loose)) {
        loose.scrollIntoView({ block: "center", behavior: "smooth" });
      }

      const el = resolvers.resolve();
      if (el && isTargetUsable(el)) {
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

  if (!resolved?.isConnected || !isTargetUsable(resolved)) return null;

  await scrollTargetIntoViewIfNeeded(resolved);
  const afterScroll = resolvers.resolve();
  if (!afterScroll || !isTargetUsable(afterScroll)) return null;

  await waitTargetGeometryStable(afterScroll);
  const final = resolvers.resolve();
  return final && isTargetUsable(final) ? final : null;
}

/** Attend une cible de tour de page jusqu'à maxMs (MO + rAF), scroll si besoin, puis stabilité. */
export async function waitForPageTourTarget(
  page: TourPageId,
  selector: TourSelector,
  maxMs = TARGET_FALLBACK_MS,
): Promise<HTMLElement | null> {
  return waitForUsableTarget(
    {
      resolve: () => resolveTarget(page, selector),
      resolveLoose: () => resolveTargetLoose(page, selector),
    },
    maxMs,
  );
}

export async function waitForMissionTourTarget(
  selector: TourSelector,
  maxMs = TARGET_FALLBACK_MS,
): Promise<HTMLElement | null> {
  return waitForUsableTarget(
    {
      resolve: () => resolveMissionTarget(selector),
      resolveLoose: () => resolveMissionTargetLoose(selector),
    },
    maxMs,
  );
}