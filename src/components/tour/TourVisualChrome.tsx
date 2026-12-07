import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { PanelRect } from "./tourGeometry";
import type { HoleRect } from "./tourGeometry";
import {
  BUBBLE_ARROW_H,
  BUBBLE_SHADOW_PAD,
  computeBubbleNudge,
  reportBubbleBodyHeight,
  resetBubbleBodyHeight,
} from "./tourGeometry";
import type { BubbleLayout } from "./tourGeometry";
import { buildPopoverPath, popoverTotalHeight } from "./tourPopoverPath";
import { viewportSize, type TourVisualChromeHandle } from "./tourVisualEngine";

type PanelKey = "top" | "bottom" | "left" | "right" | "belowVisual";

function applyPanel(
  el: HTMLDivElement | null,
  rect: PanelRect | null | undefined,
) {
  if (!el) return;
  if (!rect || rect.width < 1 || rect.height < 1) {
    el.style.transform = "translate3d(-9999px, 0, 0)";
    el.style.width = "0px";
    el.style.height = "0px";
    return;
  }
  el.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
  el.style.width = `${rect.width}px`;
  el.style.height = `${rect.height}px`;
}

export type TourBubbleFrameProps = {
  layout: BubbleLayout | null;
  placement: "above" | "below";
  arrowX: number;
  width: number;
  bodyHeight: number;
  waiting?: boolean;
  reduceMotion?: boolean;
  stepKey: string | number;
  children: ReactNode;
  className?: string;
  skipLabel: string;
  onSkip: () => void;
  skipAriaLabel: string;
  headerSlot?: ReactNode;
  footerSlot?: ReactNode;
};

export function TourBubbleFrame({
  layout,
  placement,
  arrowX,
  width,
  bodyHeight,
  waiting,
  reduceMotion,
  stepKey,
  children,
  className,
  skipLabel,
  onSkip,
  skipAriaLabel,
  headerSlot,
  footerSlot,
}: TourBubbleFrameProps) {
  const bodyWrapRef = useRef<HTMLDivElement>(null);
  const [measuredBodyH, setMeasuredBodyH] = useState(bodyHeight);
  const effectiveBodyH = Math.max(bodyHeight, measuredBodyH, 48);

  const path = useMemo(
    () => buildPopoverPath(width, effectiveBodyH, arrowX, placement),
    [width, effectiveBodyH, arrowX, placement],
  );
  const svgH = popoverTotalHeight(effectiveBodyH, placement);
  const nudgeY =
    layout && measuredBodyH > 0
      ? computeBubbleNudge(
          { ...layout, bodyHeight: layout.bodyHeight },
          effectiveBodyH,
        )
      : 0;

  const [contentKey, setContentKey] = useState(stepKey);
  const [fade, setFade] = useState<"in" | "out">("in");
  const shadowFilterId = useRef(
    `guided-tour-bubble-shadow-${Math.random().toString(36).slice(2, 9)}`,
  );

  useEffect(() => {
    resetBubbleBodyHeight();
    setMeasuredBodyH(bodyHeight);
  }, [stepKey, bodyHeight]);

  useEffect(() => {
    const node = bodyWrapRef.current;
    if (!node) return;

    const measure = () => {
      const h = Math.ceil(node.scrollHeight);
      if (h < 1) return;
      setMeasuredBodyH((prev) => (prev === h ? prev : h));
      reportBubbleBodyHeight(h);
    };

    measure();
    const ro = new ResizeObserver(() => {
      measure();
    });
    ro.observe(node);
    return () => ro.disconnect();
  }, [contentKey, headerSlot, footerSlot]);

  useEffect(() => {
    if (contentKey === stepKey) return;
    if (reduceMotion) {
      setContentKey(stepKey);
      setFade("in");
      return;
    }
    setFade("out");
    const id = window.setTimeout(() => {
      setContentKey(stepKey);
      setFade("in");
    }, 150);
    return () => window.clearTimeout(id);
  }, [stepKey, contentKey, reduceMotion]);

  if (!layout) return null;

  return (
    <div
      className={`guided-tour__bubble-shell${waiting ? " guided-tour__bubble-shell--waiting" : ""}${className ? ` ${className}` : ""}`}
      style={{
        width: width + BUBBLE_SHADOW_PAD * 2,
        height: svgH + BUBBLE_SHADOW_PAD * 2,
        transform: nudgeY ? `translate3d(0, ${nudgeY}px, 0)` : undefined,
      }}
    >
      <svg
        className="guided-tour__bubble-svg"
        width={width + BUBBLE_SHADOW_PAD * 2}
        height={svgH + BUBBLE_SHADOW_PAD * 2}
        aria-hidden
      >
        <defs>
          <filter
            id={shadowFilterId.current}
            x="-20%"
            y="-20%"
            width="140%"
            height="140%"
          >
            <feDropShadow
              dx="0"
              dy="8"
              stdDeviation="12"
              floodColor="rgba(0,0,0,0.35)"
            />
          </filter>
        </defs>
        <path
          className="guided-tour__bubble-shape"
          d={path}
          transform={`translate(${BUBBLE_SHADOW_PAD}, ${BUBBLE_SHADOW_PAD})`}
          filter={`url(#${shadowFilterId.current})`}
        />
      </svg>
      <div
        className="guided-tour__bubble-glass"
        style={{
          clipPath: `path('${path.replace(/'/g, "\\'")}')`,
          WebkitClipPath: `path('${path.replace(/'/g, "\\'")}')`,
          width,
          height: svgH,
          left: BUBBLE_SHADOW_PAD,
          top: BUBBLE_SHADOW_PAD,
        }}
      />
      <div
        ref={bodyWrapRef}
        role="dialog"
        aria-modal="true"
        className={`guided-tour__bubble-body-wrap guided-tour__bubble-body-wrap--${placement}`}
        style={{
          left: BUBBLE_SHADOW_PAD,
          top: BUBBLE_SHADOW_PAD + (placement === "below" ? BUBBLE_ARROW_H : 0),
          width,
          height: effectiveBodyH,
          minHeight: effectiveBodyH,
          boxSizing: "border-box",
          overflow: "hidden",
          textAlign: "left",
        }}
      >
        {headerSlot}
        {!headerSlot ? (
          <button
            type="button"
            className="guided-tour__skip"
            onClick={onSkip}
            aria-label={skipAriaLabel}
          >
            {skipLabel}
          </button>
        ) : null}
        <div
          key={contentKey}
          className={`guided-tour__bubble-content guided-tour__bubble-content--${fade}`}
          style={{ textAlign: "left" }}
        >
          {children}
        </div>
        {footerSlot}
      </div>
    </div>
  );
}

type TourVisualChromeProps = {
  visible: boolean;
  reduceMotion: boolean;
  bubble: ReactNode;
};

export const TourVisualChrome = forwardRef<
  TourVisualChromeHandle,
  TourVisualChromeProps
>(function TourVisualChrome({ visible, reduceMotion, bubble }, ref) {
  const maskHoleRef = useRef<SVGRectElement>(null);
  const panelRefs = useRef<Record<PanelKey, HTMLDivElement | null>>({
    top: null,
    bottom: null,
    left: null,
    right: null,
    belowVisual: null,
  });
  const bubbleWrapRef = useRef<HTMLDivElement>(null);
  const size = viewportSize();
  const maskId = useRef(`tour-mask-${Math.random().toString(36).slice(2, 9)}`);
  const vw = size.width;
  const vh = size.height;

  useImperativeHandle(ref, () => ({
    setHole(hole: HoleRect) {
      const rect = maskHoleRef.current;
      if (!rect) return;
      const rx = Math.max(0, hole.borderRadius);
      rect.setAttribute("x", String(hole.left));
      rect.setAttribute("y", String(hole.top));
      rect.setAttribute("width", String(Math.max(0, hole.width)));
      rect.setAttribute("height", String(Math.max(0, hole.height)));
      rect.setAttribute("rx", String(rx));
      rect.setAttribute("ry", String(rx));
      rect.setAttribute("fill", "black");
      rect.setAttribute("stroke", "none");
    },
    setPanels(panels) {
      applyPanel(panelRefs.current.top, panels.top);
      applyPanel(panelRefs.current.bottom, panels.bottom);
      applyPanel(panelRefs.current.left, panels.left);
      applyPanel(panelRefs.current.right, panels.right);
      applyPanel(panelRefs.current.belowVisual, panels.belowVisual);
    },
    setBubbleTransform(x: number, y: number) {
      const el = bubbleWrapRef.current;
      if (!el) return;
      if (reduceMotion) {
        el.style.opacity = "1";
      }
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    },
  }));

  if (!visible) return null;

  return (
    <div
      className={`guided-tour guided-tour--active${reduceMotion ? " guided-tour--reduce-motion" : ""}`}
      aria-hidden={false}
    >
      <svg
        className="guided-tour__spotlight"
        width={size.width}
        height={size.height}
        aria-hidden
      >
        <defs>
          <mask
            id={maskId.current}
            maskUnits="userSpaceOnUse"
            maskContentUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={vw}
            height={vh}
          >
            <rect x="0" y="0" width={vw} height={vh} fill="white" />
            <rect
              ref={maskHoleRef}
              x="0"
              y="0"
              width="0"
              height="0"
              rx="0"
              ry="0"
              fill="black"
              stroke="none"
            />
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(0, 0, 0, 0.55)"
          mask={`url(#${maskId.current})`}
        />
      </svg>

      {(["top", "bottom", "left", "right", "belowVisual"] as const).map(
        (side) => (
          <div
            key={side}
            ref={(node) => {
              panelRefs.current[side] = node;
            }}
            className="guided-tour__hit-panel"
            aria-hidden
          />
        ),
      )}

      <div ref={bubbleWrapRef} className="guided-tour__bubble-host">
        {bubble}
      </div>
    </div>
  );
});

export function TourScrimOnly({
  reduceMotion,
  children,
}: {
  reduceMotion: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`guided-tour guided-tour--active guided-tour--scrim-only${reduceMotion ? " guided-tour--reduce-motion" : ""}`}
    >
      <div className="guided-tour__scrim-fill" aria-hidden />
      <div className="guided-tour__bubble-host guided-tour__bubble-host--center">
        {children}
      </div>
    </div>
  );
}

export function MissionDoneCelebration({
  title,
  body,
  reduceMotion,
  onClose,
}: {
  title: string;
  body: string;
  reduceMotion: boolean;
  onClose: () => void;
}) {
  return (
    <TourScrimOnly reduceMotion={reduceMotion}>
      <div className="guided-tour__done-card" role="dialog" aria-modal="true">
        <button
          type="button"
          className="guided-tour__skip"
          onClick={onClose}
          aria-label="Quitter la mission"
        >
          Quitter
        </button>
        <svg
          className={`guided-tour__check${reduceMotion ? " guided-tour__check--static" : ""}`}
          viewBox="0 0 52 52"
          aria-hidden
        >
          <circle
            className="guided-tour__check-circle"
            cx="26"
            cy="26"
            r="24"
            fill="none"
            strokeWidth="2"
          />
          <path
            className="guided-tour__check-mark"
            fill="none"
            strokeWidth="3"
            d="M14 27l8 8 16-18"
          />
        </svg>
        <h2 className="guided-tour__bubble-title">{title}</h2>
        <p className="guided-tour__bubble-body">{body}</p>
      </div>
    </TourScrimOnly>
  );
}