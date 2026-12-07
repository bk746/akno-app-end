import { SPRING_OPEN_TAU_MS, SPRING_STEP_TAU_MS } from "./tourConstants";

export function springStep(
  current: number,
  target: number,
  dtMs: number,
  tauMs = SPRING_STEP_TAU_MS,
): number {
  if (dtMs <= 0) return current;
  const k = 1 - Math.exp(-dtMs / tauMs);
  return current + (target - current) * k;
}

export function springOpen(
  current: number,
  target: number,
  dtMs: number,
): number {
  return springStep(current, target, dtMs, SPRING_OPEN_TAU_MS);
}

export function metricsEqual(
  a: { top: number; left: number; width: number; height: number; radius: number },
  b: { top: number; left: number; width: number; height: number; radius: number },
  eps = 0.5,
): boolean {
  return (
    Math.abs(a.top - b.top) <= eps &&
    Math.abs(a.left - b.left) <= eps &&
    Math.abs(a.width - b.width) <= eps &&
    Math.abs(a.height - b.height) <= eps &&
    Math.abs(a.radius - b.radius) <= eps
  );
}