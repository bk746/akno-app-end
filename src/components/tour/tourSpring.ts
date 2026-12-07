import type { HoleRect } from "./tourGeometry";

/** Ressort critique (~380 ms, pas de rebond) via lissage exponentiel. */
const SPRING_TAU_MS = 130;

export function springScalar(
  current: number,
  target: number,
  dtMs: number,
): number {
  if (dtMs <= 0) return current;
  const k = 1 - Math.exp(-dtMs / SPRING_TAU_MS);
  return current + (target - current) * k;
}

export function springHole(
  current: HoleRect,
  target: HoleRect,
  dtMs: number,
): HoleRect {
  return {
    top: springScalar(current.top, target.top, dtMs),
    left: springScalar(current.left, target.left, dtMs),
    width: springScalar(current.width, target.width, dtMs),
    height: springScalar(current.height, target.height, dtMs),
    borderRadius: springScalar(
      current.borderRadius,
      target.borderRadius,
      dtMs,
    ),
  };
}

export function springPoint(
  current: { x: number; y: number },
  target: { x: number; y: number },
  dtMs: number,
): { x: number; y: number } {
  return {
    x: springScalar(current.x, target.x, dtMs),
    y: springScalar(current.y, target.y, dtMs),
  };
}

export function holeSettled(anim: HoleRect, goal: HoleRect): boolean {
  return (
    Math.abs(anim.top - goal.top) < 0.35 &&
    Math.abs(anim.left - goal.left) < 0.35 &&
    Math.abs(anim.width - goal.width) < 0.35 &&
    Math.abs(anim.height - goal.height) < 0.35
  );
}