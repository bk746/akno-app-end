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

export function shiftPaddingForViewport() {
  const vv = visualViewportRect();
  const safe = readSafeInsets();
  const layoutH = window.innerHeight;
  const layoutW = window.innerWidth;
  return {
    top: vv.top + safe.top + VIEWPORT_PAD,
    left: vv.left + safe.left + VIEWPORT_PAD,
    right:
      layoutW - vv.left - vv.width + safe.right + VIEWPORT_PAD,
    bottom:
      layoutH - vv.top - vv.height + safe.bottom + VIEWPORT_PAD,
  };
}

export function layoutViewportSize() {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}