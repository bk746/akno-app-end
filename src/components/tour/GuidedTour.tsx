import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import { isOnboardingPending } from "../../onboarding/onboardingPending";
import { supabase } from "../../lib/supabase";
import { GUIDED_TOUR_STEPS } from "./tourSteps";
import {
  clickTourTarget,
  leaveCompteTab,
  prepareTourStep,
  targetElement,
} from "./tourNav";
import "./tour.css";

const TOUR_START_EVENT = "akno-tour-start";
const PAD = 6;
const GAP = 12;
const SAFE = 12;

export function tourDoneKey(userId: string) {
  return `akno_tour_done_${userId}`;
}

function isTourMarkedDone(userId: string) {
  try {
    return localStorage.getItem(tourDoneKey(userId)) === "1";
  } catch {
    return false;
  }
}

function markTourDone(userId: string) {
  try {
    localStorage.setItem(tourDoneKey(userId), "1");
  } catch {
    /* quota */
  }
}

function isBlockingOverlayOpen(): boolean {
  if (document.querySelector(".app-onboarding-exit")) return true;
  if (document.querySelector(".modal-sheet-portal--active")) return true;
  if (document.querySelector(".push-page-portal--active")) return true;
  if (document.body.hasAttribute("data-akno-facturation-nouveau-doc")) return true;
  if (document.body.hasAttribute("data-akno-facturation-envoi-sheet")) return true;
  return false;
}

function mainAppVisible(): boolean {
  return !!document.querySelector(".root .tab-bar");
}

type HoleRect = {
  top: number;
  left: number;
  width: number;
  height: number;
  borderRadius: number;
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
  const expanded = r + PAD;
  return Math.min(expanded, width / 2, height / 2);
}

function holeFromElement(el: HTMLElement): HoleRect {
  const rect = el.getBoundingClientRect();
  const width = rect.width + PAD * 2;
  const height = rect.height + PAD * 2;
  return {
    top: Math.max(0, rect.top - PAD),
    left: Math.max(0, rect.left - PAD),
    width,
    height,
    borderRadius: borderRadiusPx(el, width, height),
  };
}

const TOUR_MASK_ID = "guided-tour-cutout-mask";

type BubbleLayout = {
  top: number;
  left: number;
  placement: "above" | "below";
  arrowX: number;
};

function safeInsets() {
  const root = getComputedStyle(document.documentElement);
  const n = (v: string) => parseFloat(v) || 0;
  return {
    top: SAFE + n(root.getPropertyValue("env(safe-area-inset-top)")),
    bottom: SAFE + n(root.getPropertyValue("env(safe-area-inset-bottom)")),
    left: SAFE + n(root.getPropertyValue("env(safe-area-inset-left)")),
    right: SAFE + n(root.getPropertyValue("env(safe-area-inset-right)")),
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

function bubblePosition(hole: HoleRect, bubbleW: number, bubbleH: number): BubbleLayout {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const safe = safeInsets();

  const width = Math.min(340, vw - safe.left - safe.right);
  const left = Math.max(
    safe.left,
    Math.min((vw - width) / 2, vw - safe.right - width),
  );

  const holeCenterX = hole.left + hole.width / 2;
  const belowTop = hole.top + hole.height + GAP;
  const aboveTop = hole.top - bubbleH - GAP;

  const fitsBelow = belowTop + bubbleH <= vh - safe.bottom;
  const fitsAbove = aboveTop >= safe.top;

  let placement: "above" | "below" = "below";
  let top = belowTop;

  if (fitsBelow) {
    placement = "below";
    top = belowTop;
  } else if (fitsAbove) {
    placement = "above";
    top = aboveTop;
  } else {
    const roomBelow = vh - safe.bottom - belowTop;
    const roomAbove = aboveTop - safe.top;
    if (roomAbove > roomBelow && roomAbove > 0) {
      placement = "above";
      top = aboveTop;
    } else {
      placement = "below";
      top = belowTop;
    }
  }

  top = Math.max(safe.top, Math.min(top, vh - safe.bottom - bubbleH));

  const bubbleRect = { top, left, width, height: bubbleH };
  const holeRect = {
    top: hole.top,
    left: hole.left,
    width: hole.width,
    height: hole.height,
  };

  if (intersects(bubbleRect, holeRect)) {
    if (placement === "below" && fitsAbove) {
      placement = "above";
      top = Math.max(safe.top, hole.top - bubbleH - GAP);
    } else if (placement === "above" && fitsBelow) {
      placement = "below";
      top = Math.min(vh - safe.bottom - bubbleH, hole.top + hole.height + GAP);
    } else {
      top =
        placement === "below"
          ? Math.min(vh - safe.bottom - bubbleH, hole.top + hole.height + GAP)
          : Math.max(safe.top, hole.top - bubbleH - GAP);
    }
  }

  const arrowX = Math.max(28, Math.min(width - 28, holeCenterX - left));

  return { top, left, placement, arrowX };
}

type GuidedTourProps = {
  open: boolean;
  stepIndex: number;
  onStepIndex: (index: number) => void;
  onClose: (completed: boolean) => void;
};

function GuidedTour({ open, stepIndex, onStepIndex, onClose }: GuidedTourProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [hole, setHole] = useState<HoleRect | null>(null);
  const [bubbleLayout, setBubbleLayout] = useState<BubbleLayout>({
    top: 0,
    left: 0,
    placement: "below",
    arrowX: 170,
  });
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null);
  const [bubbleH, setBubbleH] = useState(160);
  const advancingRef = useRef(false);

  const step = GUIDED_TOUR_STEPS[stepIndex];
  const total = GUIDED_TOUR_STEPS.length;
  const isLast = stepIndex >= total - 1;

  const relayout = useCallback(() => {
    if (!open || !step) return;
    const el = targetElement(step.target);
    setTargetEl(el);
    if (!el) return;
    const h = holeFromElement(el);
    setHole(h);
    const bh = bubbleRef.current?.offsetHeight ?? bubbleH;
    const bw = bubbleRef.current?.offsetWidth ?? Math.min(340, window.innerWidth - 24);
    setBubbleH(bh);
    setBubbleLayout(bubblePosition(h, bw, bh));
  }, [open, step, bubbleH]);

  useLayoutEffect(() => {
    if (!open || !step) return;
    let cancelled = false;
    void (async () => {
      const el = await prepareTourStep(step);
      if (cancelled) return;
      if (!el) {
        if (stepIndex < total - 1) onStepIndex(stepIndex + 1);
        else onClose(true);
        return;
      }
      setTargetEl(el);
      const h = holeFromElement(el);
      setHole(h);
      const bh = bubbleRef.current?.offsetHeight ?? bubbleH;
      const bw = bubbleRef.current?.offsetWidth ?? Math.min(340, window.innerWidth - 24);
      setBubbleH(bh);
      setBubbleLayout(bubblePosition(h, bw, bh));
    })();
    return () => {
      cancelled = true;
    };
  }, [open, stepIndex, step, total, onStepIndex, onClose, bubbleH]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => relayout();
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    const scrollOpts = { capture: true, passive: true } as const;
    window.addEventListener("scroll", onResize, scrollOpts);
    document.addEventListener("scroll", onResize, scrollOpts);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      window.removeEventListener("scroll", onResize, scrollOpts);
      document.removeEventListener("scroll", onResize, scrollOpts);
    };
  }, [open, relayout]);

  useEffect(() => {
    if (!open || !targetEl) return;
    const ro = new ResizeObserver(() => relayout());
    ro.observe(targetEl);
    return () => ro.disconnect();
  }, [open, targetEl, relayout]);

  const goNext = useCallback(() => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    void hapticTap("light");
    window.setTimeout(() => {
      advancingRef.current = false;
    }, 280);
    if (isLast) onClose(true);
    else onStepIndex(stepIndex + 1);
  }, [isLast, onClose, onStepIndex, stepIndex]);

  useEffect(() => {
    if (!open || !targetEl) return;
    const onTargetClick = () => goNext();
    targetEl.addEventListener("click", onTargetClick);
    return () => targetEl.removeEventListener("click", onTargetClick);
  }, [open, targetEl, goNext]);

  useLayoutEffect(() => {
    if (!open || !hole) return;
    const bh = bubbleRef.current?.offsetHeight ?? bubbleH;
    const bw = bubbleRef.current?.offsetWidth ?? Math.min(340, window.innerWidth - 24);
    setBubbleLayout(bubblePosition(hole, bw, bh));
  }, [open, hole, stepIndex, bubbleH]);

  const scrimW = window.innerWidth;
  const scrimH = window.innerHeight;

  if (!open || !step || !hole) return null;

  return createPortal(
    <div
      className={`guided-tour guided-tour--active${reduceMotion ? " guided-tour--reduce-motion" : ""}`}
      aria-hidden={false}
    >
      <svg
        className="guided-tour__scrim"
        aria-hidden
        width={scrimW}
        height={scrimH}
        viewBox={`0 0 ${scrimW} ${scrimH}`}
      >
        <defs>
          <mask id={TOUR_MASK_ID}>
            <rect width="100%" height="100%" fill="white" />
            <rect
              className="guided-tour__scrim-hole"
              x={hole.left}
              y={hole.top}
              width={hole.width}
              height={hole.height}
              rx={hole.borderRadius}
              ry={hole.borderRadius}
              fill="black"
            />
          </mask>
        </defs>
        <rect
          className="guided-tour__scrim-fill"
          width="100%"
          height="100%"
          fill="rgba(0, 0, 0, 0.6)"
          mask={`url(#${TOUR_MASK_ID})`}
        />
      </svg>
      <div
        aria-hidden
        className="guided-tour__ring"
        style={{
          top: hole.top,
          left: hole.left,
          width: hole.width,
          height: hole.height,
          borderRadius: hole.borderRadius,
        }}
      />
      <div
        key={stepIndex}
        ref={bubbleRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guided-tour-title"
        aria-describedby="guided-tour-body"
        className={`guided-tour__bubble guided-tour__bubble--${bubbleLayout.placement}`}
        style={{
          top: bubbleLayout.top,
          left: bubbleLayout.left,
          ["--guided-tour-arrow-x" as string]: `${bubbleLayout.arrowX}px`,
        }}
      >
        <button
          type="button"
          className="guided-tour__skip"
          onClick={() => onClose(false)}
          aria-label="Passer le tutoriel"
        >
          Passer
        </button>
        <h2 id="guided-tour-title" className="guided-tour__bubble-title">
          {step.title}
        </h2>
        <p id="guided-tour-body" className="guided-tour__bubble-body">
          {step.body}
        </p>
        <div
          className="guided-tour__dots"
          aria-label={`Étape ${stepIndex + 1} sur ${total}`}
          role="group"
        >
          {Array.from({ length: total }, (_, i) => (
            <span
              key={i}
              className={`guided-tour__dot${i === stepIndex ? " guided-tour__dot--active" : ""}`}
              aria-hidden
            />
          ))}
        </div>
        <button
          type="button"
          className="guided-tour__next"
          onClick={goNext}
          aria-label={isLast ? "Terminer le tutoriel, c'est parti" : "Étape suivante"}
        >
          {isLast ? "C'est parti" : "Suivant"}
        </button>
      </div>
    </div>,
    document.body,
  );
}

export function GuidedTourHost() {
  const [open, setOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const autoTriedRef = useRef(false);

  const finish = useCallback(
    (completed: boolean) => {
      setOpen(false);
      setStepIndex(0);
      if (userId) markTourDone(userId);
      if (completed) void hapticTap("select");
    },
    [userId],
  );

  const tryStart = useCallback(
    (force: boolean) => {
      if (open) return;
      if (isBlockingOverlayOpen()) return;
      if (!mainAppVisible()) return;
      void supabase.auth.getUser().then(({ data: { user } }) => {
        if (!user) return;
        if (isOnboardingPending(user.user_metadata as Record<string, unknown>)) return;
        if (!force && isTourMarkedDone(user.id)) return;
        setUserId(user.id);
        setStepIndex(0);
        setOpen(true);
        void hapticTap("light");
      });
    },
    [open],
  );

  useEffect(() => {
    const onStart = (e: Event) => {
      const force = !!(e as CustomEvent<{ force?: boolean }>).detail?.force;
      autoTriedRef.current = true;
      tryStart(force);
    };
    window.addEventListener(TOUR_START_EVENT, onStart);
    return () => window.removeEventListener(TOUR_START_EVENT, onStart);
  }, [tryStart]);

  useEffect(() => {
    if (autoTriedRef.current) return;
    let cancelled = false;
    const tick = () => {
      if (cancelled || autoTriedRef.current) return;
      if (isBlockingOverlayOpen() || !mainAppVisible()) return;
      void supabase.auth.getUser().then(({ data: { user } }) => {
        if (cancelled || !user) return;
        if (isOnboardingPending(user.user_metadata as Record<string, unknown>))
          return;
        if (isTourMarkedDone(user.id)) {
          autoTriedRef.current = true;
          return;
        }
        autoTriedRef.current = true;
        window.setTimeout(() => tryStart(false), 500);
      });
    };
    tick();
    const id = window.setInterval(tick, 1200);
    const sub = supabase.auth.onAuthStateChange(() => tick());
    return () => {
      cancelled = true;
      clearInterval(id);
      sub.data.subscription.unsubscribe();
    };
  }, [tryStart]);

  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      if (isBlockingOverlayOpen()) finish(false);
    }, 400);
    return () => clearInterval(id);
  }, [open, finish]);

  useEffect(() => {
    if (open) document.body.dataset.aknoGuidedTour = "1";
    else delete document.body.dataset.aknoGuidedTour;
    return () => {
      delete document.body.dataset.aknoGuidedTour;
    };
  }, [open]);

  return (
    <GuidedTour
      open={open}
      stepIndex={stepIndex}
      onStepIndex={setStepIndex}
      onClose={finish}
    />
  );
}

export function isGuidedTourOpen(): boolean {
  return document.body.dataset.aknoGuidedTour === "1";
}

export function requestGuidedTour(force = true) {
  leaveCompteTab();
  window.setTimeout(() => {
    clickTourTarget("reception");
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent(TOUR_START_EVENT, { detail: { force } }),
      );
    }, 220);
  }, 120);
}