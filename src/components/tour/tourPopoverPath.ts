import {
  BUBBLE_ARROW_H,
  BUBBLE_ARROW_W,
  BUBBLE_CORNER_R,
} from "./tourGeometry";

/** Tracé unique : corps arrondi + flèche (popover iOS). */
export function buildPopoverPath(
  width: number,
  bodyHeight: number,
  arrowX: number,
  placement: "above" | "below",
): string {
  const r = Math.min(BUBBLE_CORNER_R, width / 2, Math.max(bodyHeight / 2, 8));
  const aw = BUBBLE_ARROW_W;
  const ah = BUBBLE_ARROW_H;
  const ax = Math.max(r + 6, Math.min(width - r - 6, arrowX));
  const ax0 = ax - aw / 2;
  const ax1 = ax + aw / 2;

  if (placement === "below") {
    const y0 = ah;
    const h = bodyHeight;
    const w = width;
    return [
      `M ${r + ax0} ${y0}`,
      `L ${ax} ${0}`,
      `L ${ax1} ${y0}`,
      `H ${w - r}`,
      `Q ${w} ${y0} ${w} ${y0 + r}`,
      `V ${y0 + h - r}`,
      `Q ${w} ${y0 + h} ${w - r} ${y0 + h}`,
      `H ${r}`,
      `Q 0 ${y0 + h} 0 ${y0 + h - r}`,
      `V ${y0 + r}`,
      `Q 0 ${y0} ${r} ${y0}`,
      `H ${ax0}`,
      "Z",
    ].join(" ");
  }

  const yTip = bodyHeight + ah;
  const h = bodyHeight;
  const w = width;
  return [
    `M ${r} 0`,
    `H ${w - r}`,
    `Q ${w} 0 ${w} ${r}`,
    `V ${h - r}`,
    `Q ${w} ${h} ${w - r} ${h}`,
    `H ${ax1}`,
    `L ${ax} ${yTip}`,
    `L ${ax0} ${h}`,
    `H ${r}`,
    `Q 0 ${h} 0 ${h - r}`,
    `V ${r}`,
    `Q 0 0 ${r} 0`,
    "Z",
  ].join(" ");
}

export function popoverTotalHeight(
  bodyHeight: number,
  _placement: "above" | "below",
): number {
  return bodyHeight + BUBBLE_ARROW_H;
}