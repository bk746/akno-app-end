import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import {
  BUBBLE_ARROW_H,
  TEXT_CROSSFADE_MS,
  ARROW_SIDE_FADE_MS,
  TARGET_FALLBACK_MS,
  VEIL_OPACITY,
  KEYBOARD_GRACE_MS,
  TOUR_Z_INDEX,
} from "./tourConstants";
import {
  buildBubblePath,
  bubbleSvgSize,
  placementToArrowSide,
  type BubbleArrowSide,
} from "./tourBubblePath";
import { computeBubblePlacement, startAutoUpdate } from "./tourFloating";
import {
  holesEqual,
  springHole,
  veilClipPath,
  type HoleMetrics,
} from "./tourHole";
import { springOpen, springStep } from "./tourMotion";
import {
  createStabilityTracker,
  settleTargetAnimations,
} from "./tourTargetStability";
import { isTourChromeBusy } from "./tourNav";
import { layoutViewportSize } from "./tourViewport";

const HIDDEN_HOLE: HoleMetrics = {
  top: -5000,
  left: -5000,
  width: 1,
  height: 1,
  radius: 8,
};

function TourPortal({ children }: { children: ReactNode }) {
  return createPortal(
    <div
      className="guided-tour"
      style={{ zIndex: TOUR_Z_INDEX }}
      aria-hidden={false}
    >
      {children}
    </div>,
    document.body,
  );
}

export function TourTipClose({
  onClick,
  ariaLabel,
}: {
  onClick: () => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      className="guided-tour__close"
      onClick={onClick}
      aria-label={ariaLabel}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
        <path
          d="M2 2l8 8M10 2L2 10"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

type TourSessionProps = {
  active: boolean;
  reduceMotion: boolean;
  stepKey: string | number;
  targetEl: HTMLElement | null;
  showHole: boolean;
  preferBubbleTop?: boolean;
  /** Tours de page : passer l’étape au lieu d’afficher l’erreur. */
  skipOnMissingTarget?: boolean;
  onMissingTarget?: () => void;
  children: (ctx: {
    waiting: boolean;
    fallback: boolean;
    contentRef: React.RefObject<HTMLDivElement | null>;
    onContentResize: () => void;
    contentH: number;
    contentW: number;
    floatingRef: React.RefObject<HTMLDivElement | null>;
    openProgress: number;
  }) => ReactNode;
};

export function TourSession({
  active,
  reduceMotion,
  stepKey,
  targetEl,
  showHole,
  preferBubbleTop = false,
  skipOnMissingTarget = false,
  onMissingTarget,
  children,
}: TourSessionProps) {
  const floatingRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<SVGRectElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);

  const [clipPath, setClipPath] = useState<string>();
  const [veilOpacity, setVeilOpacity] = useState(0);
  const [openProgress, setOpenProgress] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [contentH, setContentH] = useState(120);
  const [contentW, setContentW] = useState(300);
  const [arrowSide, setArrowSide] = useState<BubbleArrowSide>("top");
  const [arrowAlong, setArrowAlong] = useState(80);
  const [arrowFade, setArrowFade] = useState(1);
  const prevSideRef = useRef<BubbleArrowSide>("top");

  const animHoleRef = useRef<HoleMetrics>(HIDDEN_HOLE);
  const stableHoleRef = useRef<HoleMetrics | null>(null);
  const displayPosRef = useRef({ x: 0, y: 0 });
  const goalPosRef = useRef({ x: 0, y: 0 });
  const trackerRef = useRef(createStabilityTracker());
  const stepAtRef = useRef(Date.now());
  const lastTsRef = useRef(0);
  const lastVvKickRef = useRef(0);
  const settlingRef = useRef(false);
  const targetRef = useRef<HTMLElement | null>(null);
  const missingTargetFiredRef = useRef(false);

  const onContentResize = useCallback(() => {
    const el = contentRef.current;
    if (!el) return;
    setContentH(Math.ceil(el.scrollHeight));
    setContentW(Math.ceil(el.scrollWidth));
  }, []);

  const remeasureTarget = useCallback(async (el: HTMLElement) => {
    if (settlingRef.current) return;
    settlingRef.current = true;
    trackerRef.current.reset();
    stableHoleRef.current = null;
    await settleTargetAnimations(el);
    settlingRef.current = false;
  }, []);

  useEffect(() => {
    targetRef.current = targetEl;
  }, [targetEl]);

  useLayoutEffect(() => {
    trackerRef.current.reset();
    stableHoleRef.current = null;
    setFallback(false);
    setClipPath(undefined);
    missingTargetFiredRef.current = false;
    stepAtRef.current = Date.now();
    lastVvKickRef.current = 0;
    if (!active) {
      setOpenProgress(0);
      setVeilOpacity(0);
    }
    if (active && targetEl) {
      void remeasureTarget(targetEl);
    }
  }, [stepKey, active, targetEl, remeasureTarget]);

  useEffect(() => {
    const node = contentRef.current;
    if (!node) return;
    onContentResize();
    const ro = new ResizeObserver(onContentResize);
    ro.observe(node);
    return () => ro.disconnect();
  }, [onContentResize, stepKey, active]);

  useEffect(() => {
    const node = floatingRef.current;
    if (!node || !active) return;
    node.focus({ preventScroll: true });
  }, [active, stepKey]);

  useEffect(() => {
    if (!active) return;

    let rafId = 0;
    let stopAuto: (() => void) | null = null;
    let targetRo: ResizeObserver | null = null;

    const applyRing = (h: HoleMetrics) => {
      const ring = ringRef.current;
      if (!ring) return;
      ring.setAttribute("x", String(h.left));
      ring.setAttribute("y", String(h.top));
      ring.setAttribute("width", String(Math.max(0, h.width)));
      ring.setAttribute("height", String(Math.max(0, h.height)));
      ring.setAttribute("rx", String(h.radius));
      ring.setAttribute("ry", String(h.radius));
    };

    const updateFloat = async () => {
      const floater = floatingRef.current;
      const refEl = targetRef.current;
      if (!floater || fallback || !showHole || !refEl?.isConnected) return;
      if (!stableHoleRef.current) return;
      const result = await computeBubblePlacement(
        refEl,
        floater,
        contentH,
        { preferTop: preferBubbleTop },
      );
      goalPosRef.current = { x: result.x, y: result.y };
      const side = placementToArrowSide(result.placement);
      if (side !== prevSideRef.current) {
        prevSideRef.current = side;
        setArrowFade(0);
        window.setTimeout(() => setArrowFade(1), ARROW_SIDE_FADE_MS);
      }
      setArrowSide(side);
      const along =
        side === "top" || side === "bottom"
          ? (result.arrowX ?? contentW / 2)
          : (result.arrowY ?? contentH / 2);
      setArrowAlong(along);
    };

    const frame = (ts: number) => {
      const dt =
        lastTsRef.current > 0
          ? Math.min(48, Math.max(1, ts - lastTsRef.current))
          : 16;
      lastTsRef.current = ts;

      setVeilOpacity((v) =>
        reduceMotion ? VEIL_OPACITY : springOpen(v, VEIL_OPACITY, dt),
      );
      setOpenProgress((p) => (reduceMotion ? 1 : springOpen(p, 1, dt)));

      let goal: HoleMetrics | null = null;
      const el = targetRef.current;
      if (el?.isConnected && !isTourChromeBusy() && showHole && !settlingRef.current) {
        goal = trackerRef.current.sample(el);
        if (goal) stableHoleRef.current = goal;
        else goal = stableHoleRef.current;
      } else if (stableHoleRef.current && showHole) {
        goal = stableHoleRef.current;
      }

      const keyboardGrace =
        Date.now() - lastVvKickRef.current < KEYBOARD_GRACE_MS;

      if (
        !fallback &&
        !keyboardGrace &&
        Date.now() - stepAtRef.current > TARGET_FALLBACK_MS &&
        !stableHoleRef.current &&
        showHole
      ) {
        if (skipOnMissingTarget) {
          if (!missingTargetFiredRef.current) {
            missingTargetFiredRef.current = true;
            onMissingTarget?.();
          }
        } else {
          setFallback(true);
          setClipPath(undefined);
          setWaiting(false);
        }
      }

      if (!fallback && goal && showHole) {
        if (reduceMotion) animHoleRef.current = goal;
        else
          animHoleRef.current = springHole(
            animHoleRef.current,
            goal,
            dt,
            springStep,
          );
        const { width, height } = layoutViewportSize();
        setClipPath(veilClipPath(animHoleRef.current, width, height));
        applyRing(animHoleRef.current);
        setWaiting(!holesEqual(animHoleRef.current, goal, 1.2));
        void updateFloat();
      } else if (!fallback && showHole && !goal) {
        setClipPath(undefined);
        setWaiting(true);
      }

      const floater = floatingRef.current;
      if (floater && !fallback) {
        const gx = goalPosRef.current.x;
        const gy = goalPosRef.current.y;
        const x = reduceMotion
          ? gx
          : springStep(displayPosRef.current.x, gx, dt);
        const y = reduceMotion
          ? gy
          : springStep(displayPosRef.current.y, gy, dt);
        displayPosRef.current = { x, y };
        floater.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }

      if (veilRef.current && !fallback) {
        const showVeil = Boolean(goal && showHole);
        veilRef.current.style.opacity = showVeil
          ? String(reduceMotion ? VEIL_OPACITY : veilOpacity)
          : "0";
      }

      rafId = requestAnimationFrame(frame);
    };

    const kickMeasure = () => {
      lastTsRef.current = 0;
      const el = targetRef.current;
      if (el?.isConnected) void remeasureTarget(el);
      void updateFloat();
    };

    const onVvKick = () => {
      lastVvKickRef.current = Date.now();
      kickMeasure();
    };

    const vv = window.visualViewport;
    rafId = requestAnimationFrame(frame);
    window.addEventListener("resize", kickMeasure);
    window.addEventListener("scroll", kickMeasure, true);
    vv?.addEventListener("resize", onVvKick);
    vv?.addEventListener("scroll", onVvKick);

    const floater = floatingRef.current;
    const refEl = targetRef.current;
    if (floater && refEl) {
      stopAuto = startAutoUpdate(refEl, floater, () => {
        void updateFloat();
      });
      targetRo = new ResizeObserver(() => kickMeasure());
      targetRo.observe(refEl);
    }

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", kickMeasure);
      window.removeEventListener("scroll", kickMeasure, true);
      vv?.removeEventListener("resize", onVvKick);
      vv?.removeEventListener("scroll", onVvKick);
      stopAuto?.();
      targetRo?.disconnect();
    };
  }, [
    active,
    targetEl,
    reduceMotion,
    contentH,
    contentW,
    showHole,
    fallback,
    veilOpacity,
    preferBubbleTop,
    remeasureTarget,
    skipOnMissingTarget,
    onMissingTarget,
  ]);

  const svgSize = bubbleSvgSize(contentW, contentH, arrowSide);
  const path = useMemo(
    () => buildBubblePath(contentW, contentH, arrowSide, arrowAlong),
    [contentW, contentH, arrowSide, arrowAlong],
  );

  if (!active) return null;

  const layout = layoutViewportSize();

  return (
    <TourPortal>
      <div
        ref={veilRef}
        className="guided-tour__veil"
        style={{
          opacity: fallback ? VEIL_OPACITY : clipPath ? veilOpacity : 0,
          clipPath: fallback ? undefined : clipPath,
          WebkitClipPath: fallback ? undefined : clipPath,
        }}
      />
      {!fallback && showHole && clipPath ? (
        <svg
          className="guided-tour__spotlight"
          width={layout.width}
          height={layout.height}
          aria-hidden
        >
          <rect
            ref={ringRef}
            className="guided-tour__ring"
            fill="none"
            stroke="rgba(255,255,255,0.25)"
            strokeWidth="1"
          />
        </svg>
      ) : null}
      <div
        ref={floatingRef}
        className={`guided-tour__bubble-host${fallback ? " guided-tour__bubble-host--center" : ""}`}
        tabIndex={-1}
        style={
          fallback
            ? undefined
            : {
                opacity: arrowFade,
                ["--tour-open" as string]: String(openProgress),
              }
        }
      >
        {!fallback && (
          <div
            className="guided-tour__bubble-stack"
            style={{ width: svgSize.width, height: svgSize.height }}
          >
            <svg
              className="guided-tour__bubble-shape"
              width={svgSize.width}
              height={svgSize.height}
              style={{
                transform: reduceMotion
                  ? undefined
                  : `scale(${0.2 + openProgress * 0.8})`,
                transformOrigin: `${arrowAlong}px ${arrowSide === "top" ? 0 : svgSize.height}px`,
                opacity: openProgress,
              }}
              aria-hidden
            >
              <path d={path} />
            </svg>
            <div
              className="guided-tour__bubble-panel-slot"
              style={{
                top:
                  arrowSide === "top"
                    ? BUBBLE_ARROW_H
                    : arrowSide === "left"
                      ? 0
                      : 0,
                left: arrowSide === "left" ? BUBBLE_ARROW_H : 0,
              }}
            >
              {children({
                waiting,
                fallback,
                contentRef,
                onContentResize,
                contentH,
                contentW,
                floatingRef,
                openProgress,
              })}
            </div>
          </div>
        )}
        {fallback &&
          children({
            waiting,
            fallback,
            contentRef,
            onContentResize,
            contentH,
            contentW,
            floatingRef,
            openProgress,
          })}
      </div>
    </TourPortal>
  );
}

export type TourTipContentProps = {
  mode: "page" | "mission";
  title: string;
  body: string;
  icon: LucideIcon;
  stepIndex: number;
  stepTotal: number;
  isLast?: boolean;
  onClose: () => void;
  closeAriaLabel: string;
  onNext?: () => void;
  missionHint?: string | null;
  missionTerminer?: (() => void) | null;
  missionIntro?: string | null;
  contentRef: React.RefObject<HTMLDivElement | null>;
  waiting: boolean;
  fallback: boolean;
  titleId?: string;
  bodyId?: string;
  stepKey: string | number;
  reduceMotion: boolean;
};

export function TourTipContent({
  mode,
  title,
  body: bodyText,
  icon: Icon,
  stepIndex,
  stepTotal,
  isLast,
  onClose,
  closeAriaLabel,
  onNext,
  missionHint,
  missionTerminer,
  missionIntro,
  contentRef,
  waiting,
  fallback,
  titleId = "guided-tour-title",
  bodyId = "guided-tour-body",
  stepKey,
  reduceMotion,
}: TourTipContentProps) {
  const [fade, setFade] = useState<"in" | "out">("in");
  const [contentKey, setContentKey] = useState(stepKey);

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
    }, TEXT_CROSSFADE_MS);
    return () => window.clearTimeout(id);
  }, [stepKey, contentKey, reduceMotion]);

  if (fallback && mode === "mission") {
    return (
      <div className="guided-tour__fallback" role="dialog" aria-modal="true">
        <TourTipClose onClick={onClose} ariaLabel={closeAriaLabel} />
        <p className="guided-tour__bubble-body">
          Élément introuvable pour cette étape.
        </p>
        <button
          type="button"
          className="guided-tour__text-action"
          onClick={onClose}
        >
          Quitter
        </button>
      </div>
    );
  }

  return (
    <div
      ref={contentRef}
      className={`guided-tour__bubble-panel${waiting ? " guided-tour__bubble-panel--waiting" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
    >
      <TourTipClose onClick={onClose} ariaLabel={closeAriaLabel} />
      <div
        key={contentKey}
        className={`guided-tour__bubble-content guided-tour__bubble-content--${fade}`}
      >
        <div className="guided-tour__tip-row">
          <div className="guided-tour__tip-icon" aria-hidden>
            <Icon size={28} strokeWidth={2} />
          </div>
          <div className="guided-tour__tip-copy">
            {missionIntro ? (
              <p className="guided-tour__bubble-intro">{missionIntro}</p>
            ) : null}
            <h2 id={titleId} className="guided-tour__bubble-title">
              {title}
            </h2>
            <p id={bodyId} className="guided-tour__bubble-body">
              {bodyText}
            </p>
            {missionTerminer ? (
              <button
                type="button"
                className="guided-tour__text-action guided-tour__text-action--solo"
                onClick={missionTerminer}
              >
                Terminer
              </button>
            ) : null}
          </div>
        </div>
        {mode === "page" && onNext ? (
          <>
            <hr className="guided-tour__tip-sep" />
            <div className="guided-tour__tip-actions">
              <span className="guided-tour__tip-progress">
                {stepIndex + 1} sur {stepTotal}
              </span>
              <button
                type="button"
                className="guided-tour__text-action"
                onClick={onNext}
              >
                {isLast ? "Terminer" : "Suivant"}
              </button>
            </div>
          </>
        ) : null}
        {mode === "mission" && onNext ? (
          <>
            <hr className="guided-tour__tip-sep" />
            <div className="guided-tour__tip-actions">
              <span className="guided-tour__tip-progress">
                {stepIndex + 1} sur {stepTotal}
              </span>
              <button
                type="button"
                className="guided-tour__text-action"
                onClick={onNext}
              >
                Suivant
              </button>
            </div>
          </>
        ) : null}
        {mode === "mission" && missionHint ? (
          <p className="guided-tour__mission-hint">{missionHint}</p>
        ) : null}
      </div>
    </div>
  );
}

export function TourScrimOnly({
  reduceMotion,
  children,
}: {
  reduceMotion: boolean;
  children: ReactNode;
}) {
  return (
    <TourPortal>
      <div
        className={`guided-tour--scrim${reduceMotion ? " guided-tour--reduce-motion" : ""}`}
      >
        <div className="guided-tour__veil guided-tour__veil--solid" />
        <div className="guided-tour__bubble-host guided-tour__bubble-host--center">
          {children}
        </div>
      </div>
    </TourPortal>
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
        <TourTipClose onClick={onClose} ariaLabel="Fermer" />
        <svg className="guided-tour__check" viewBox="0 0 52 52" aria-hidden>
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