import {
  arrow,
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
  size,
  type Placement,
} from "@floating-ui/dom";
import { BUBBLE_CORNER_R, BUBBLE_MAX_W, BUBBLE_OFFSET } from "./tourConstants";
import type { HoleMetrics } from "./tourHole";
import { shiftPaddingForViewport } from "./tourViewport";

export type FloatingPlacement = {
  x: number;
  y: number;
  placement: Placement;
  arrowX: number | null;
  arrowY: number | null;
  maxWidth: number;
};

function virtualReference(hole: HoleMetrics) {
  return {
    getBoundingClientRect: () => {
      const { top, left, width, height } = hole;
      return {
        x: left,
        y: top,
        width,
        height,
        top,
        left,
        right: left + width,
        bottom: top + height,
        toJSON: () => ({}),
      };
    },
    contextElement: document.body,
  };
}

export async function computeBubblePlacement(
  hole: HoleMetrics,
  floating: HTMLElement,
  arrowEl: HTMLElement | null,
  contentHeight: number,
): Promise<FloatingPlacement> {
  const padding = shiftPaddingForViewport();
  const { x, y, placement, middlewareData } = await computePosition(
    virtualReference(hole),
    floating,
    {
      strategy: "absolute",
      placement: "bottom",
      middleware: [
        offset(BUBBLE_OFFSET),
        flip({ padding }),
        shift({ padding }),
        size({
          padding,
          apply({ availableWidth, availableHeight, elements }) {
            const maxW = Math.min(
              BUBBLE_MAX_W,
              Math.max(200, availableWidth),
            );
            const maxH = Math.max(120, availableHeight);
            elements.floating.style.maxWidth = `${maxW}px`;
            elements.floating.style.maxHeight = `${maxH}px`;
            if (contentHeight > 0) {
              elements.floating.style.minHeight = `${contentHeight}px`;
            }
          },
        }),
        ...(arrowEl
          ? [
              arrow({
                element: arrowEl,
                padding: BUBBLE_CORNER_R + 8,
              }),
            ]
          : []),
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
  getHole: () => HoleMetrics,
  floating: HTMLElement,
  onUpdate: () => void,
): () => void {
  const ref = {
    getBoundingClientRect: () =>
      virtualReference(getHole()).getBoundingClientRect(),
  };
  return autoUpdate(ref, floating, onUpdate, {
    animationFrame: true,
  });
}