import { VIEWPORT_PAD } from "./tourConstants";
import { visualViewportRect } from "./tourNav";

export function readSafeInsets() {
  const root = getComputedStyle(document.documentElement);
  const n = (v: string) => parseFloat(v) || 0;
  return {
    top: n(root.getPropertyValue("env(safe-area-inset-top)")),
    bottom: n(root.getPropertyValue("env(safe-area-inset-bottom)")),
    left: n(root.getPropertyValue("env(safe-area-inset-left)")),
    right: n(root.getPropertyValue("env(safe-area-inset-right)")),
  };
}

/** Padding shift = visualViewport + 12 px (+ safe areas). */
export function shiftPaddingForViewport() {
  const vv = visualViewportRect();
  const safe = readSafeInsets();
  const layoutH = window.innerHeight;
  const layoutW = window.innerWidth;
  const pad = VIEWPORT_PAD;
  return {
    top: vv.top + safe.top + pad,
    left: vv.left + safe.left + pad,
    right: layoutW - vv.left - vv.width + safe.right + pad,
    bottom: layoutH - vv.top - vv.height + safe.bottom + pad,
  };
}

export function layoutViewportSize() {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

export function visualViewportBoundingRect() {
  const vv = visualViewportRect();
  return {
    x: vv.left,
    y: vv.top,
    width: vv.width,
    height: vv.height,
  };
}