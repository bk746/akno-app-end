import { useEffect, useRef, useState } from "react";
import { isTargetUsable, visualViewportRect } from "./tourNav";
import {
  defaultHole,
  hitPanelsFromHole,
  holeRectsEqual,
  layoutBubble,
  measureTargetHole,
  STABLE_FRAME_COUNT,
  targetCenterX,
  type BubbleLayout,
  type HoleRect,
} from "./tourGeometry";
import { holeSettled, springHole, springPoint } from "./tourSpring";

export type TourVisualChromeHandle = {
  setHole: (hole: HoleRect) => void;
  setPanels: (panels: ReturnType<typeof hitPanelsFromHole>) => void;
  setBubbleTransform: (x: number, y: number) => void;
};

export function useTourVisualEngine(options: {
  active: boolean;
  targetEl: HTMLElement | null;
  reduceMotion: boolean;
  chromeRef: React.RefObject<TourVisualChromeHandle | null>;
  measureBubbleBodyHeight: () => number;
  chromeSettled: () => boolean;
}) {
  const {
    active,
    targetEl,
    reduceMotion,
    chromeRef,
    measureBubbleBodyHeight,
    chromeSettled,
  } = options;

  const [hasHole, setHasHole] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [bubbleLayout, setBubbleLayout] = useState<BubbleLayout | null>(null);

  const animHoleRef = useRef<HoleRect>(defaultHole());
  const goalHoleRef = useRef<HoleRect>(defaultHole());
  const animBubbleRef = useRef({ x: 0, y: 0 });
  const goalBubbleRef = useRef({ x: 0, y: 0 });
  const stableHitsRef = useRef(0);
  const lastSampleRef = useRef<HoleRect | null>(null);
  const lastTsRef = useRef(0);
  const hasHoleRef = useRef(false);

  useEffect(() => {
    if (!active) {
      stableHitsRef.current = 0;
      lastSampleRef.current = null;
      return;
    }

    let rafId = 0;

    const applyChrome = (
      hole: HoleRect,
      layout: BubbleLayout | null,
      bubbleXY: { x: number; y: number },
    ) => {
      const chrome = chromeRef.current;
      if (!chrome) return;
      chrome.setHole(hole);
      chrome.setPanels(hitPanelsFromHole(hole));
      if (layout) {
        chrome.setBubbleTransform(bubbleXY.x, bubbleXY.y);
      }
    };

    const frame = (ts: number) => {
      const dt =
        lastTsRef.current > 0
          ? Math.min(48, Math.max(1, ts - lastTsRef.current))
          : 16;
      lastTsRef.current = ts;

      let goalHole = goalHoleRef.current;
      let waitingNow = false;

      if (targetEl?.isConnected && chromeSettled()) {
        const measured = measureTargetHole(targetEl);
        if (measured) {
          if (
            lastSampleRef.current &&
            holeRectsEqual(lastSampleRef.current, measured)
          ) {
            stableHitsRef.current += 1;
          } else {
            stableHitsRef.current = 1;
            lastSampleRef.current = measured;
          }
          if (stableHitsRef.current >= STABLE_FRAME_COUNT) {
            goalHoleRef.current = measured;
            goalHole = measured;
            if (!hasHoleRef.current) {
              hasHoleRef.current = true;
              animHoleRef.current = measured;
              setHasHole(true);
            }
          } else {
            waitingNow = hasHoleRef.current;
          }
        } else {
          stableHitsRef.current = 0;
          lastSampleRef.current = null;
          waitingNow = hasHoleRef.current;
        }
      } else {
        stableHitsRef.current = 0;
        waitingNow = hasHoleRef.current;
      }

      setWaiting(waitingNow);

      if (!hasHoleRef.current) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      if (reduceMotion) {
        animHoleRef.current = goalHole;
      } else {
        animHoleRef.current = springHole(animHoleRef.current, goalHole, dt);
      }

      const bodyH = Math.max(measureBubbleBodyHeight(), 96);
      const layoutHole = animHoleRef.current;
      const layout =
        targetEl?.isConnected
          ? layoutBubble(
              layoutHole,
              bodyH,
              targetCenterX(targetEl),
            )
          : null;

      if (layout) {
        goalBubbleRef.current = { x: layout.x, y: layout.y };
        if (
          reduceMotion ||
          !bubbleLayout ||
          holeSettled(animHoleRef.current, goalHole)
        ) {
          animBubbleRef.current = { x: layout.x, y: layout.y };
        } else {
          animBubbleRef.current = springPoint(
            animBubbleRef.current,
            goalBubbleRef.current,
            dt,
          );
        }
        setBubbleLayout(layout);
      }

      applyChrome(
        animHoleRef.current,
        layout,
        animBubbleRef.current,
      );

      rafId = requestAnimationFrame(frame);
    };

    const vv = window.visualViewport;
    const kick = () => {
      lastTsRef.current = 0;
    };
    rafId = requestAnimationFrame(frame);
    vv?.addEventListener("resize", kick);
    vv?.addEventListener("scroll", kick);

    return () => {
      cancelAnimationFrame(rafId);
      vv?.removeEventListener("resize", kick);
      vv?.removeEventListener("scroll", kick);
    };
  }, [active, targetEl, reduceMotion, chromeRef, measureBubbleBodyHeight, chromeSettled]);

  return { hasHole, waiting, bubbleLayout };
}

export function canTrackTarget(el: HTMLElement | null): boolean {
  return !!el?.isConnected && isTargetUsable(el);
}

export function viewportSize() {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

export { visualViewportRect };