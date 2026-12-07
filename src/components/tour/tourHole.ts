import { HOLE_PAD, HOLE_EPS } from "./tourConstants";
import { isTargetUsable } from "./tourNav";

export type HoleMetrics = {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: number;
};

function pxRadius(raw: string, ref: number): number {
  const v = raw.trim().split(/\s+/)[0] ?? "0";
  if (!v || v === "0") return 0;
  if (v.endsWith("%")) return (ref * parseFloat(v)) / 100;
  return parseFloat(v) || 0;
}

function borderRadiusPx(el: HTMLElement, w: number, h: number): number {
  const cs = getComputedStyle(el);
  const corners = [
    pxRadius(cs.borderTopLeftRadius, h),
    pxRadius(cs.borderTopRightRadius, h),
    pxRadius(cs.borderBottomRightRadius, h),
    pxRadius(cs.borderBottomLeftRadius, h),
  ];
  const r = Math.max(...corners, 0);
  return Math.min(r + HOLE_PAD, w / 2, h / 2);
}

export function measureHole(el: HTMLElement): HoleMetrics | null {
  if (!isTargetUsable(el)) return null;
  const rect = el.getBoundingClientRect();
  const width = rect.width + HOLE_PAD * 2;
  const height = rect.height + HOLE_PAD * 2;
  if (width < 1 || height < 1) return null;
  return {
    top: rect.top - HOLE_PAD,
    left: rect.left - HOLE_PAD,
    width,
    height,
    radius: borderRadiusPx(el, width, height),
  };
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