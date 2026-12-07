import type { TourStepDef } from "./tourSteps";

const WAIT_POLL_MS = 40;
export const TARGET_WAIT_MS = 1500;

export function activeTabTourId(): string | null {
  const btn = document.querySelector(
    ".tab-bar__btn--active[data-tour]",
  ) as HTMLElement | null;
  return btn?.getAttribute("data-tour") ?? null;
}

export function clickTourTarget(key: string) {
  const el = document.querySelector(
    `[data-tour="${key}"]`,
  ) as HTMLButtonElement | null;
  el?.click();
}

export function targetElement(key: string): HTMLElement | null {
  const el = document.querySelector(`[data-tour="${key}"]`);
  if (!(el instanceof HTMLElement)) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  const style = getComputedStyle(el);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    Number(style.opacity) < 0.05
  ) {
    return null;
  }
  return el;
}

export async function waitForTarget(
  key: string,
  maxMs = TARGET_WAIT_MS,
): Promise<HTMLElement | null> {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const el = targetElement(key);
    if (el) return el;
    await new Promise((r) => window.setTimeout(r, WAIT_POLL_MS));
  }
  return targetElement(key);
}

export async function prepareTourStep(step: TourStepDef): Promise<HTMLElement | null> {
  if (step.tab && activeTabTourId() !== step.tab) {
    clickTourTarget(step.tab);
  }
  if (step.openRelances) {
    await waitForTarget("relances", TARGET_WAIT_MS);
    clickTourTarget("relances");
  }
  return waitForTarget(step.target, TARGET_WAIT_MS);
}

export function leaveCompteTab() {
  clickTourTarget("reception");
  document
    .querySelector<HTMLButtonElement>(
      ".push-page-portal--active .push-page-back",
    )
    ?.click();
}