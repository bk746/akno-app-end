import { isTargetUsable, visualViewportRect } from "./tourNav";

export const HOLE_PAD = 6;
export const BUBBLE_GAP = 12;
export const BUBBLE_MAX_W = 340;
export const SCREEN_MARGIN = 16;
export const HOLE_RECT_EPS = 0.75;
export const STABLE_FRAME_COUNT = 3;

export type HoleRect = {
  top: number;
  left: number;
  width: number;
  height: number;
  borderRadius: number;
};

export type PanelRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export type BubbleLayout = {
  x: number;
  y: number;
  width: number;
  bodyHeight: number;
  placement: "above" | "below";
  arrowX: number;
};

function pxRadius(raw: string, ref: number): number {
  const v = raw.trim().split(/\s+/)[0] ?? "0";
  if (!v || v === "0") return 0;
  if (v.endsWith("%")) return (ref * parseFloat(v)) / 100;
  return parseFloat(v) || 0;
}

function borderRadiusPx(el: HTMLElement, width: number, height: number): number {
  const cs = getComputedStyle(el);
  const corners = [
    pxRadius(cs.borderTopLeftRadius, height),
    pxRadius(cs.borderTopRightRadius, height),
    pxRadius(cs.borderBottomRightRadius, height),
    pxRadius(cs.borderBottomLeftRadius, height),
  ];
  const r = Math.max(...corners, 0);
  const expanded = r + HOLE_PAD;
  return Math.min(expanded, width / 2, height / 2);
}

export function holeRectsEqual(a: HoleRect, b: HoleRect): boolean {
  return (
    Math.abs(a.top - b.top) <= HOLE_RECT_EPS &&
    Math.abs(a.left - b.left) <= HOLE_RECT_EPS &&
    Math.abs(a.width - b.width) <= HOLE_RECT_EPS &&
    Math.abs(a.height - b.height) <= HOLE_RECT_EPS &&
    Math.abs(a.borderRadius - b.borderRadius) <= HOLE_RECT_EPS
  );
}

export function holeFromElement(el: HTMLElement): HoleRect {
  const rect = el.getBoundingClientRect();
  const width = rect.width + HOLE_PAD * 2;
  const height = rect.height + HOLE_PAD * 2;
  return {
    top: rect.top - HOLE_PAD,
    left: rect.left - HOLE_PAD,
    width,
    height,
    borderRadius: borderRadiusPx(el, width, height),
  };
}

function targetOffVisualViewport(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return true;
  const vv = visualViewportRect();
  const vvBottom = vv.top + vv.height;
  const vvRight = vv.left + vv.width;
  return (
    rect.bottom <= vv.top ||
    rect.top >= vvBottom ||
    rect.right <= vv.left ||
    rect.left >= vvRight
  );
}

export function measureTargetHole(el: HTMLElement): HoleRect | null {
  if (!isTargetUsable(el)) return null;
  if (targetOffVisualViewport(el)) {
    el.scrollIntoView({ block: "center", inline: "nearest" });
  }
  if (!isTargetUsable(el)) return null;
  const hole = holeFromElement(el);
  if (hole.width < 1 || hole.height < 1) return null;
  return hole;
}

export function targetCenterX(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  return rect.left + rect.width / 2;
}

export function safeInsets() {
  const root = getComputedStyle(document.documentElement);
  const n = (v: string) => parseFloat(v) || 0;
  return {
    top: SCREEN_MARGIN + n(root.getPropertyValue("env(safe-area-inset-top)")),
    bottom:
      SCREEN_MARGIN + n(root.getPropertyValue("env(safe-area-inset-bottom)")),
    left: SCREEN_MARGIN + n(root.getPropertyValue("env(safe-area-inset-left)")),
    right:
      SCREEN_MARGIN + n(root.getPropertyValue("env(safe-area-inset-right)")),
  };
}

function intersects(
  a: { top: number; left: number; width: number; height: number },
  b: { top: number; left: number; width: number; height: number },
): boolean {
  return !(
    a.left + a.width <= b.left ||
    b.left + b.width <= a.left ||
    a.top + a.height <= b.top ||
    b.top + b.height <= a.top
  );
}

export const BUBBLE_ARROW_H = 10;
export const BUBBLE_ARROW_W = 18;
export const BUBBLE_CORNER_R = 16;
export const BUBBLE_SHADOW_PAD = 12;
let liveBubbleBodyHeight = 0;

/** Hauteur mesurée (ResizeObserver) — prioritaire pour le placement. */
export function reportBubbleBodyHeight(height: number) {
  liveBubbleBodyHeight = Math.max(0, Math.ceil(height));
}

export function resetBubbleBodyHeight() {
  liveBubbleBodyHeight = 0;
}

export function getReportedBubbleBodyHeight(): number {
  return liveBubbleBodyHeight;
}

function effectiveBubbleBodyHeight(fallback: number): number {
  return Math.max(fallback, liveBubbleBodyHeight, 1);
}

export function bubbleShellTotalHeight(bodyHeight: number): number {
  return bodyHeight + BUBBLE_ARROW_H;
}

/** Ajuste verticalement la bulle quand la hauteur mesurée dépasse celle du layout. */
export function computeBubbleNudge(
  layout: BubbleLayout,
  measuredBodyHeight: number,
): number {
  const measuredTotal = bubbleShellTotalHeight(measuredBodyHeight);
  const layoutTotal = bubbleShellTotalHeight(layout.bodyHeight);
  const delta = measuredTotal - layoutTotal;
  if (layout.placement === "above" && delta > 0) return -delta;

  const vv = visualViewportRect();
  const safe = safeInsets();
  const vvBottom = vv.top + vv.height - safe.bottom;
  const overflow = layout.y + measuredTotal - vvBottom;
  return overflow > 0 ? -overflow : 0;
}

export function layoutBubble(
  hole: HoleRect,
  bubbleBodyH: number,
  aimCenterX: number,
): BubbleLayout {
  const bodyH = effectiveBubbleBodyHeight(bubbleBodyH);
  const vv = visualViewportRect();
  const safe = safeInsets();
  const vvTop = vv.top + safe.top;
  const vvBottom = vv.top + vv.height - safe.bottom;
  const vvLeft = vv.left + safe.left;
  const vvRight = vv.left + vv.width - safe.right;

  const width = Math.min(BUBBLE_MAX_W, vv.width - safe.left - safe.right);
  const arrowPad = BUBBLE_ARROW_H;
  const totalH = bodyH + arrowPad;

  const holeCenterX = aimCenterX;
  const belowTop = hole.top + hole.height + BUBBLE_GAP;
  const aboveTop = hole.top - totalH - BUBBLE_GAP;

  const fitsBelow = belowTop + totalH <= vvBottom;
  const fitsAbove = aboveTop >= vvTop;

  let placement: "above" | "below" = "below";
  let top = belowTop;

  if (fitsBelow) {
    placement = "below";
    top = belowTop;
  } else if (fitsAbove) {
    placement = "above";
    top = aboveTop;
  } else {
    const roomBelow = vvBottom - belowTop;
    const roomAbove = aboveTop - vvTop;
    if (roomAbove > roomBelow && roomAbove > 0) {
      placement = "above";
      top = aboveTop;
    } else {
      placement = "below";
      top = belowTop;
    }
  }

  top = Math.max(vvTop, Math.min(top, vvBottom - totalH));

  const left = Math.max(
    vvLeft,
    Math.min(vv.left + (vv.width - width) / 2, vvRight - width),
  );

  const bubbleRect = { top, left, width, height: totalH };
  const holeRect = {
    top: hole.top,
    left: hole.left,
    width: hole.width,
    height: hole.height,
  };

  if (intersects(bubbleRect, holeRect)) {
    if (placement === "below" && fitsAbove) {
      placement = "above";
      top = Math.max(vvTop, hole.top - totalH - BUBBLE_GAP);
    } else if (placement === "above" && fitsBelow) {
      placement = "below";
      top = Math.min(vvBottom - totalH, hole.top + hole.height + BUBBLE_GAP);
    } else {
      top =
        placement === "below"
          ? Math.min(vvBottom - totalH, hole.top + hole.height + BUBBLE_GAP)
          : Math.max(vvTop, hole.top - totalH - BUBBLE_GAP);
    }
  }

  const arrowX = Math.max(
    BUBBLE_CORNER_R + 8,
    Math.min(width - BUBBLE_CORNER_R - 8, holeCenterX - left),
  );

  return {
    x: left,
    y: top,
    width,
    bodyHeight: bodyH,
    placement,
    arrowX,
  };
}

export function hitPanelsFromHole(hole: HoleRect): {
  top: PanelRect;
  bottom: PanelRect;
  left: PanelRect;
  right: PanelRect;
  belowVisual: PanelRect | null;
} {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const vv = visualViewportRect();
  const vvBottom = vv.top + vv.height;
  const holeBottom = hole.top + hole.height;
  const holeRight = hole.left + hole.width;
  const scrimTop = Math.max(0, hole.top - vv.top);

  return {
    top: {
      top: vv.top,
      left: vv.left,
      width: vv.width,
      height: Math.max(0, scrimTop),
    },
    bottom: {
      top: Math.max(holeBottom, vv.top),
      left: vv.left,
      width: vv.width,
      height: Math.max(0, vvBottom - Math.max(holeBottom, vv.top)),
    },
    left: {
      top: hole.top,
      left: vv.left,
      width: Math.max(0, hole.left - vv.left),
      height: hole.height,
    },
    right: {
      top: hole.top,
      left: holeRight,
      width: Math.max(0, vv.left + vv.width - holeRight),
      height: hole.height,
    },
    belowVisual:
      vvBottom < vh
        ? {
            top: vvBottom,
            left: 0,
            width: vw,
            height: Math.max(0, vh - vvBottom),
          }
        : null,
  };
}

export function defaultHole(): HoleRect {
  return {
    top: -9999,
    left: -9999,
    width: 1,
    height: 1,
    borderRadius: 8,
  };
}