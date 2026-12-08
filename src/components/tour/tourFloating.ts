import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
  size,
  type Middleware,
  type Placement,
} from "@floating-ui/dom";
import {
  BUBBLE_MAX_W,
  BUBBLE_OFFSET,
  VIEWPORT_PAD,
} from "./tourConstants";
import { rectsOverlap, type HoleMetrics } from "./tourHole";
import { shiftPaddingForViewport } from "./tourViewport";

export type FloatingPlacement = {
  x: number;
  y: number;
  placement: Placement;
  arrowX: number | null;
  arrowY: number | null;
  maxWidth: number;
};

function avoidReferenceOverlap(): Middleware {
  return {
    name: "avoidReferenceOverlap",
    fn({ x, y, rects, placement }) {
      const ref = rects.reference;
      const floating = {
        x,
        y,
        width: rects.floating.width,
        height: rects.floating.height,
      };
      const reference = {
        x: ref.x,
        y: ref.y,
        width: ref.width,
        height: ref.height,
      };
      if (!rectsOverlap(floating, reference)) return {};
      const topY = ref.y - rects.floating.height - BUBBLE_OFFSET;
      return { y: topY, placement: "top" as Placement };
    },
  };
}

export async function computeBubblePlacement(
  referenceEl: HTMLElement,
  floating: HTMLElement,
  contentHeight: number,
  options?: { preferTop?: boolean },
): Promise<FloatingPlacement> {
  const padding = shiftPaddingForViewport();
  const initialPlacement: Placement = options?.preferTop ? "top" : "bottom";

  const { x, y, placement, middlewareData } = await computePosition(
    referenceEl,
    floating,
    {
      strategy: "fixed",
      placement: initialPlacement,
      middleware: [
        offset(BUBBLE_OFFSET),
        flip({
          fallbackPlacements: ["top", "bottom"],
          padding: VIEWPORT_PAD,
        }),
        shift({ padding }),
        avoidReferenceOverlap(),
        size({
          padding,
          apply({ availableWidth, availableHeight, elements }) {
            const maxW = Math.min(
              BUBBLE_MAX_W,
              Math.max(200, availableWidth - VIEWPORT_PAD * 2),
            );
            const maxH = Math.max(120, availableHeight - VIEWPORT_PAD);
            elements.floating.style.maxWidth = `${maxW}px`;
            elements.floating.style.maxHeight = `${maxH}px`;
            if (contentHeight > 0) {
              elements.floating.style.minHeight = `${contentHeight}px`;
            }
          },
        }),
      ],
    },
  );

  const maxW = Math.min(
    BUBBLE_MAX_W,
    parseFloat(floating.style.maxWidth || String(BUBBLE_MAX_W)) || BUBBLE_MAX_W,
  );

  return {
    x,
    y,
    placement,
    arrowX: middlewareData.arrow?.x ?? null,
    arrowY: middlewareData.arrow?.y ?? null,
    maxWidth: maxW,
  };
}

export function startAutoUpdate(
  referenceEl: HTMLElement,
  floating: HTMLElement,
  onUpdate: () => void,
): () => void {
  return autoUpdate(referenceEl, floating, onUpdate, {
    animationFrame: true,
    elementResize: true,
  });
}

export function holeToReferenceRect(hole: HoleMetrics) {
  return {
    getBoundingClientRect: () => ({
      x: hole.left,
      y: hole.top,
      width: hole.width,
      height: hole.height,
      top: hole.top,
      left: hole.left,
      right: hole.left + hole.width,
      bottom: hole.top + hole.height,
      toJSON: () => ({}),
    }),
  };
}