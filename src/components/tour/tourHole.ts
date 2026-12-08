import {
  HOLE_EPS,
  HOLE_MARGIN,
  HOLE_RADIUS,
  TARGET_MIN_PX,
} from "./tourConstants";
import { isTargetUsable, visualViewportRect } from "./tourNav";

export type HoleMetrics = {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: number;
};

function rectIntersectsVisualViewport(rect: DOMRect): boolean {
  const vv = visualViewportRect();
  const vvBottom = vv.top + vv.height;
  const vvRight = vv.left + vv.width;
  return (
    rect.bottom > vv.top &&
    rect.top < vvBottom &&
    rect.right > vv.left &&
    rect.left < vvRight
  );
}

/** Rect de la cible en coords pour calque fixed (getBoundingClientRect + offset viewport si besoin). */
export function targetClientRect(el: HTMLElement): DOMRect {
  const rect = el.getBoundingClientRect();
  const vv = window.visualViewport;
  if (!vv) return rect;
  return new DOMRect(
    rect.left + vv.offsetLeft,
    rect.top + vv.offsetTop,
    rect.width,
    rect.height,
  );
}

export function measureHoleForVeil(el: HTMLElement): HoleMetrics | null {
  if (!isTargetUsable(el)) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < TARGET_MIN_PX || rect.height < TARGET_MIN_PX) return null;
  if (!rectIntersectsVisualViewport(rect)) return null;

  const width = rect.width + HOLE_MARGIN * 2;
  const height = rect.height + HOLE_MARGIN * 2;
  if (width < TARGET_MIN_PX || height < TARGET_MIN_PX) return null;
  const radius = Math.min(HOLE_RADIUS, width / 2, height / 2);

  const top = rect.top - HOLE_MARGIN;
  const left = rect.left - HOLE_MARGIN;
  if (Math.abs(top) < 2 && Math.abs(left) < 2 && width < TARGET_MIN_PX * 3) {
    return null;
  }

  return { top, left, width, height, radius };
}

export function holesEqual(
  a: HoleMetrics,
  b: HoleMetrics,
  eps = HOLE_EPS,
): boolean {
  return (
    Math.abs(a.top - b.top) <= eps &&
    Math.abs(a.left - b.left) <= eps &&
    Math.abs(a.width - b.width) <= eps &&
    Math.abs(a.height - b.height) <= eps &&
    Math.abs(a.radius - b.radius) <= eps
  );
}

export function roundRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): string {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  return [
    `M ${x + radius} ${y}`,
    `H ${x + w - radius}`,
    `Q ${x + w} ${y} ${x + w} ${y + radius}`,
    `V ${y + h - radius}`,
    `Q ${x + w} ${y + h} ${x + w - radius} ${y + h}`,
    `H ${x + radius}`,
    `Q ${x} ${y + h} ${x} ${y + h - radius}`,
    `V ${y + radius}`,
    `Q ${x} ${y} ${x + radius} ${y}`,
    "Z",
  ].join(" ");
}

export function veilClipPath(
  hole: HoleMetrics,
  vw: number,
  vh: number,
): string {
  const outer = `M 0 0 H ${vw} V ${vh} H 0 Z`;
  const inner = roundRectPath(
    hole.left,
    hole.top,
    hole.width,
    hole.height,
    hole.radius,
  );
  const escaped = `${outer} ${inner}`.replace(/'/g, "\\'");
  return `path(evenodd, '${escaped}')`;
}

export function springHole(
  current: HoleMetrics,
  target: HoleMetrics,
  dtMs: number,
  step: (c: number, t: number, dt: number) => number,
): HoleMetrics {
  return {
    top: step(current.top, target.top, dtMs),
    left: step(current.left, target.left, dtMs),
    width: step(current.width, target.width, dtMs),
    height: step(current.height, target.height, dtMs),
    radius: step(current.radius, target.radius, dtMs),
  };
}

export function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}