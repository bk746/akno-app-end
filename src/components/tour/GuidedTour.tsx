import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import { isOnboardingPending } from "../../onboarding/onboardingPending";
import { supabase } from "../../lib/supabase";
import { GUIDED_TOUR_STEPS, type TourStepDef } from "./tourSteps";
import "./tour.css";

const TOUR_START_EVENT = "akno-tour-start";
const PAD = 8;
const HOLE_RADIUS = 14;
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

function raf2(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function clickTourTarget(key: string) {
  const el = document.querySelector(
    `[data-tour="${key}"]`,
  ) as HTMLButtonElement | null;
  el?.click();
}

async function prepareStep(step: TourStepDef) {
  if (step.tab) clickTourTarget(step.tab);
  if (step.openRelances) {
    await raf2();
    clickTourTarget("relances");
  }
  await raf2();
}

function targetElement(key: string): HTMLElement | null {
  const el = document.querySelector(`[data-tour="${key}"]`);
  if (!(el instanceof HTMLElement)) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  const style = getComputedStyle(el);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    Number(style.opacity) < 0.05
  ) {
    return null;
  }
  return el;
}

type HoleRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

function holeFromElement(el: HTMLElement): HoleRect {
  const rect = el.getBoundingClientRect();
  return {
    top: Math.max(0, rect.top - PAD),
    left: Math.max(0, rect.left - PAD),
    width: rect.width + PAD * 2,
    height: rect.height + PAD * 2,
  };
}

type ShadeBlocks = {
  top: { top: number; left: number; width: number; height: number };
  left: { top: number; left: number; width: number; height: number };
  right: { top: number; left: number; width: number; height: number };
  bottom: { top: number; left: number; width: number; height: number };
};

function shadeFromHole(hole: HoleRect): ShadeBlocks {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const t = hole.top;
  const l = hole.left;
  const r = l + hole.width;
  const b = t + hole.height;
  return {
    top: { top: 0, left: 0, width: vw, height: Math.max(0, t) },
    left: { top: t, left: 0, width: Math.max(0, l), height: hole.height },
    right: {
      top: t,
      left: r,
      width: Math.max(0, vw - r),
      height: hole.height,
    },
    bottom: {
      top: b,
      left: 0,
      width: vw,
      height: Math.max(0, vh - b),
    },
  };
}

function bubblePosition(hole: HoleRect, bubbleH: number): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const safeTop = SAFE + parseFloat(getComputedStyle(document.documentElement).getPropertyValue("env(safe-area-inset-top)") || "0");
  const safeBottom =
    SAFE +
    parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        "env(safe-area-inset-bottom)",
      ) || "0",
    );

  const width = Math.min(340, vw - 32);
  const left = Math.max(SAFE, (vw - width) / 2);

  const belowTop = hole.top + hole.height + 12;
  const aboveTop = hole.top - bubbleH - 12;

  let top = belowTop;
  if (belowTop + bubbleH > vh - safeBottom && aboveTop >= safeTop) {
    top = aboveTop;
  }
  top = Math.max(safeTop, Math.min(top, vh - safeBottom - bubbleH));
  return { top, left };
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
  const [bubblePos, setBubblePos] = useState({ top: 0, left: 0 });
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
    setBubbleH(bh);
    setBubblePos(bubblePosition(h, bh));
  }, [open, step, bubbleH]);

  useLayoutEffect(() => {
    if (!open || !step) return;
    let cancelled = false;
    void (async () => {
      await prepareStep(step);
      if (cancelled) return;
      const el = targetElement(step.target);
      if (!el) {
        if (stepIndex < total - 1) onStepIndex(stepIndex + 1);
        else onClose(true);
        return;
      }
      setTargetEl(el);
      const h = holeFromElement(el);
      setHole(h);
      const bh = bubbleRef.current?.offsetHeight ?? bubbleH;
      setBubbleH(bh);
      setBubblePos(bubblePosition(h, bh));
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
    setBubblePos(bubblePosition(hole, bh));
  }, [open, hole, stepIndex, bubbleH]);

  const shades = useMemo(
    () => (hole ? shadeFromHole(hole) : null),
    [hole],
  );

  if (!open || !step || !hole || !shades) return null;

  const blockStyle = (r: { top: number; left: number; width: number; height: number }) => ({
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
  });

  return createPortal(
    <div
      className={`guided-tour guided-tour--active${reduceMotion ? " guided-tour--reduce-motion" : ""}`}
      aria-hidden={false}
    >
      {(["top", "left", "right", "bottom"] as const).map((key) => (
        <div
          key={key}
          className="guided-tour__block"
          style={blockStyle(shades[key])}
        />
      ))}
      <div
        aria-hidden
        className="guided-tour__hole"
        style={{
          top: hole.top,
          left: hole.left,
          width: hole.width,
          height: hole.height,
          borderRadius: HOLE_RADIUS,
          boxShadow: "none",
          border: "2px solid rgba(255,255,255,0.85)",
          pointerEvents: "none",
        }}
      />
      <div
        ref={bubbleRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guided-tour-title"
        aria-describedby="guided-tour-body"
        className="guided-tour__bubble"
        style={{ top: bubblePos.top, left: bubblePos.left }}
      >
        <h2 id="guided-tour-title" className="guided-tour__bubble-title">
          {step.title}
        </h2>
        <p id="guided-tour-body" className="guided-tour__bubble-body">
          {step.body}
        </p>
        <div className="guided-tour__bubble-footer">
          <span
            className="guided-tour__counter"
            aria-live="polite"
            aria-label={`Étape ${stepIndex + 1} sur ${total}`}
          >
            {stepIndex + 1}/{total}
          </span>
          <button
            type="button"
            className="guided-tour__btn"
            onClick={() => onClose(false)}
            aria-label="Passer le tutoriel"
          >
            Passer
          </button>
          <button
            type="button"
            className="guided-tour__btn guided-tour__btn--primary"
            onClick={goNext}
            aria-label={isLast ? "Terminer le tutoriel" : "Étape suivante"}
          >
            {isLast ? "C'est parti" : "Suivant"}
          </button>
        </div>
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

  return (
    <GuidedTour
      open={open}
      stepIndex={stepIndex}
      onStepIndex={setStepIndex}
      onClose={finish}
    />
  );
}

export function requestGuidedTour(force = true) {
  window.dispatchEvent(
    new CustomEvent(TOUR_START_EVENT, { detail: { force } }),
  );
}