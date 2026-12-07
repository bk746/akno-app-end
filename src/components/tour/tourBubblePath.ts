import {
  BUBBLE_ARROW_H,
  BUBBLE_ARROW_PAD,
  BUBBLE_ARROW_W,
  BUBBLE_CORNER_R,
} from "./tourConstants";

export type BubbleArrowSide = "top" | "bottom" | "left" | "right";

function clampArrow(
  along: number,
  span: number,
  arrowSpan: number,
): number {
  const min = BUBBLE_CORNER_R + BUBBLE_ARROW_PAD + arrowSpan / 2;
  const max = span - min;
  return Math.max(min, Math.min(max, along));
}

/** Corps + flèche arrondie (26×13), un seul tracé. */
export function buildBubblePath(
  bodyW: number,
  bodyH: number,
  side: BubbleArrowSide,
  arrowAlong: number,
): string {
  const R = Math.min(BUBBLE_CORNER_R, bodyW / 2, bodyH / 2);
  const aw = BUBBLE_ARROW_W;
  const ah = BUBBLE_ARROW_H;

  if (side === "top") {
    const y0 = ah;
    const ax = clampArrow(arrowAlong, bodyW, aw);
    const ax0 = ax - aw / 2;
    const ax1 = ax + aw / 2;
    const tipY = 0;
    const midTip = ax;
    return [
      `M ${R} ${y0}`,
      `H ${ax0}`,
      `Q ${ax0 + 2} ${y0 - 1} ${midTip - 4} ${tipY + 4}`,
      `Q ${midTip} ${tipY} ${midTip + 4} ${tipY + 4}`,
      `Q ${ax1 - 2} ${y0 - 1} ${ax1} ${y0}`,
      `H ${bodyW - R}`,
      `Q ${bodyW} ${y0} ${bodyW} ${y0 + R}`,
      `V ${y0 + bodyH - R}`,
      `Q ${bodyW} ${y0 + bodyH} ${bodyW - R} ${y0 + bodyH}`,
      `H ${R}`,
      `Q 0 ${y0 + bodyH} 0 ${y0 + bodyH - R}`,
      `V ${y0 + R}`,
      `Q 0 ${y0} ${R} ${y0}`,
      "Z",
    ].join(" ");
  }

  if (side === "bottom") {
    const h = bodyH;
    const ax = clampArrow(arrowAlong, bodyW, aw);
    const ax0 = ax - aw / 2;
    const ax1 = ax + aw / 2;
    const baseY = h;
    const tipY = h + ah;
    return [
      `M ${R} 0`,
      `H ${bodyW - R}`,
      `Q ${bodyW} 0 ${bodyW} ${R}`,
      `V ${h - R}`,
      `Q ${bodyW} ${h} ${bodyW - R} ${h}`,
      `H ${ax1}`,
      `Q ${ax1 - 2} ${baseY + 1} ${ax + 4} ${tipY - 4}`,
      `Q ${ax} ${tipY} ${ax - 4} ${tipY - 4}`,
      `Q ${ax0 + 2} ${baseY + 1} ${ax0} ${h}`,
      `H ${R}`,
      `Q 0 ${h} 0 ${h - R}`,
      `V ${R}`,
      `Q 0 0 ${R} 0`,
      "Z",
    ].join(" ");
  }

  if (side === "left") {
    const x0 = ah;
    const ay = clampArrow(arrowAlong, bodyH, aw);
    const ay0 = ay - aw / 2;
    const ay1 = ay + aw / 2;
    return [
      `M ${x0 + R} 0`,
      `H ${x0 + bodyW - R}`,
      `Q ${x0 + bodyW} 0 ${x0 + bodyW} ${R}`,
      `V ${bodyH - R}`,
      `Q ${x0 + bodyW} ${bodyH} ${x0 + bodyW - R} ${bodyH}`,
      `H ${x0 + R}`,
      `Q ${x0} ${bodyH} ${x0} ${bodyH - R}`,
      `V ${ay1}`,
      `L 0 ${ay + 4}`,
      `Q 0 ${ay} 4 ${ay - 4}`,
      `L ${x0} ${ay0}`,
      `V ${R}`,
      `Q ${x0} 0 ${x0 + R} 0`,
      "Z",
    ].join(" ");
  }

  const xEnd = bodyW;
  const ay = clampArrow(arrowAlong, bodyH, aw);
  const ay0 = ay - aw / 2;
  const ay1 = ay + aw / 2;
  const tipX = bodyW + ah;
  return [
    `M ${R} 0`,
    `H ${xEnd - R}`,
    `Q ${xEnd} 0 ${xEnd} ${R}`,
    `V ${ay0}`,
    `Q ${xEnd + 1} ${ay0 - 2} ${tipX - 4} ${ay}`,
    `Q ${tipX} ${ay} ${tipX - 4} ${ay + 4}`,
    `Q ${xEnd + 1} ${ay1 + 2} ${xEnd} ${ay1}`,
    `V ${bodyH - R}`,
    `Q ${xEnd} ${bodyH} ${xEnd - R} ${bodyH}`,
    `H ${R}`,
    `Q 0 ${bodyH} 0 ${bodyH - R}`,
    `V ${R}`,
    `Q 0 0 ${R} 0`,
    "Z",
  ].join(" ");
}

export function bubbleSvgSize(
  bodyW: number,
  bodyH: number,
  side: BubbleArrowSide,
): { width: number; height: number; padLeft: number; padTop: number } {
  switch (side) {
    case "top":
      return { width: bodyW, height: bodyH + BUBBLE_ARROW_H, padLeft: 0, padTop: 0 };
    case "bottom":
      return { width: bodyW, height: bodyH + BUBBLE_ARROW_H, padLeft: 0, padTop: 0 };
    case "left":
      return { width: bodyW + BUBBLE_ARROW_H, height: bodyH, padLeft: BUBBLE_ARROW_H, padTop: 0 };
    case "right":
      return { width: bodyW + BUBBLE_ARROW_H, height: bodyH, padLeft: 0, padTop: 0 };
    default:
      return { width: bodyW, height: bodyH, padLeft: 0, padTop: 0 };
  }
}

export function placementToArrowSide(placement: string): BubbleArrowSide {
  if (placement.startsWith("top")) return "bottom";
  if (placement.startsWith("bottom")) return "top";
  if (placement.startsWith("left")) return "right";
  if (placement.startsWith("right")) return "left";
  return "top";
}