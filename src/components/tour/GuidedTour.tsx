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
import {
  buildPremierDevisSteps,
  isClientPickerEmpty,
  MISSION_STALL_MESSAGE,
  MISSIONS,
  type MissionDef,
  type MissionId,
  type MissionStepDef,
} from "./tourMissions";
import {
  TOUR_PAGE_ORDER,
  TOUR_STEPS_BY_PAGE,
  type TourPageId,
  type TourStepDef,
} from "./tourSteps";
import {
  activePageId,
  clickTourTarget,
  leaveCompteTab,
  missionFieldSatisfied,
  prepareMissionStep,
  prepareTourStep,
  resolveMissionStepTarget,
  targetElement,
} from "./tourNav";
import "./tour.css";

const TOUR_START_EVENT = "akno-tour-start";
const MISSION_START_EVENT = "akno-mission-start";
const MISSION_MASK_ID = "guided-tour-mission-cutout-mask";
const PAD = 6;
const GAP = 12;
const SAFE = 12;

export function tourPageDoneKey(page: TourPageId, userId: string) {
  return `akno_tour_${page}_done_${userId}`;
}

/** Ancienne clé globale — effacée au « Revoir le tutoriel ». */
export function tourDoneKey(userId: string) {
  return `akno_tour_done_${userId}`;
}

function isPageTourDone(page: TourPageId, userId: string) {
  try {
    return localStorage.getItem(tourPageDoneKey(page, userId)) === "1";
  } catch {
    return false;
  }
}

function markPageTourDone(page: TourPageId, userId: string) {
  try {
    localStorage.setItem(tourPageDoneKey(page, userId), "1");
  } catch {
    /* quota */
  }
}

export function clearAllPageTours(userId: string) {
  try {
    for (const page of TOUR_PAGE_ORDER) {
      localStorage.removeItem(tourPageDoneKey(page, userId));
    }
    localStorage.removeItem(tourDoneKey(userId));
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

type TourCloseReason = "complete" | "skip" | "abort";

type GuidedTourProps = {
  open: boolean;
  page: TourPageId;
  steps: TourStepDef[];
  stepIndex: number;
  onStepIndex: (index: number) => void;
  onClose: (reason: TourCloseReason) => void;
};

function GuidedTour({
  open,
  page,
  steps,
  stepIndex,
  onStepIndex,
  onClose,
}: GuidedTourProps) {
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

  const step = steps[stepIndex];
  const total = steps.length;
  const isLast = stepIndex >= total - 1;

  const relayout = useCallback(() => {
    if (!open || !step) return;
    const el = targetElement(page, step.target);
    setTargetEl(el);
    if (!el) return;
    const h = holeFromElement(el);
    setHole(h);
    const bh = bubbleRef.current?.offsetHeight ?? bubbleH;
    const bw = bubbleRef.current?.offsetWidth ?? Math.min(340, window.innerWidth - 24);
    setBubbleH(bh);
    setBubbleLayout(bubblePosition(h, bw, bh));
  }, [open, step, bubbleH, page]);

  useLayoutEffect(() => {
    if (!open || !step) return;
    let cancelled = false;
    void (async () => {
      const el = await prepareTourStep(page, step);
      if (cancelled) return;
      if (!el) {
        if (stepIndex < total - 1) onStepIndex(stepIndex + 1);
        else onClose("complete");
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
  }, [open, stepIndex, step, total, onStepIndex, onClose, bubbleH, page]);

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
    if (isLast) onClose("complete");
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
          onClick={() => onClose("skip")}
          aria-label="Passer le tutoriel de cette page"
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
          aria-label={
            isLast
              ? "Terminer le tutoriel de cette page, c'est parti"
              : "Étape suivante du tutoriel"
          }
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
  const [page, setPage] = useState<TourPageId>("reception");
  const [stepIndex, setStepIndex] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const openRef = useRef(false);

  openRef.current = open;

  const steps = TOUR_STEPS_BY_PAGE[page];
  const tryStartPageRef = useRef<
    (targetPage: TourPageId, force: boolean) => void
  >(() => {});

  const tryStartPage = useCallback(
    (targetPage: TourPageId, force: boolean) => {
      if (openRef.current) return;
      if (isBlockingOverlayOpen()) return;
      if (!mainAppVisible()) return;
      if (activePageId() !== targetPage) return;
      void supabase.auth.getUser().then(({ data: { user } }) => {
        if (!user) return;
        if (isOnboardingPending(user.user_metadata as Record<string, unknown>))
          return;
        if (!force && isPageTourDone(targetPage, user.id)) return;
        setUserId(user.id);
        setPage(targetPage);
        setStepIndex(0);
        setOpen(true);
        void hapticTap("light");
      });
    },
    [],
  );

  tryStartPageRef.current = tryStartPage;

  const startActivePageTour = useCallback(() => {
    if (isGuidedMissionOpen()) return;
    const current = activePageId();
    if (!current || openRef.current || isBlockingOverlayOpen()) return;
    if (!mainAppVisible()) return;
    window.setTimeout(() => tryStartPage(current, false), 360);
  }, [tryStartPage]);

  const finish = useCallback(
    (reason: TourCloseReason) => {
      setOpen(false);
      setStepIndex(0);
      if (userId && (reason === "complete" || reason === "skip")) {
        markPageTourDone(page, userId);
      }
      if (reason === "complete") void hapticTap("select");
      if (reason === "abort") {
        const retry = () => {
          if (isBlockingOverlayOpen()) {
            window.setTimeout(retry, 320);
            return;
          }
          const current = activePageId();
          if (current && !openRef.current) {
            tryStartPageRef.current(current, false);
          }
        };
        window.setTimeout(retry, 320);
      }
    },
    [page, userId],
  );

  useEffect(() => {
    const onStart = (e: Event) => {
      const detail = (e as CustomEvent<{ force?: boolean; page?: TourPageId }>)
        .detail;
      const force = !!detail?.force;
      void supabase.auth.getUser().then(({ data: { user } }) => {
        if (user && force) clearAllPageTours(user.id);
        const target =
          detail?.page ?? activePageId() ?? ("reception" as TourPageId);
        tryStartPage(target, force);
      });
    };
    window.addEventListener(TOUR_START_EVENT, onStart);
    return () => window.removeEventListener(TOUR_START_EVENT, onStart);
  }, [tryStartPage]);

  useEffect(() => {
    startActivePageTour();
    const onTabPress = (e: Event) => {
      const btn = (e.target as HTMLElement | null)?.closest?.(
        ".tab-bar__btn[data-tab-id]",
      );
      if (btn) startActivePageTour();
    };
    document.addEventListener("click", onTabPress, true);
    const sub = supabase.auth.onAuthStateChange(() => startActivePageTour());
    return () => {
      document.removeEventListener("click", onTabPress, true);
      sub.data.subscription.unsubscribe();
    };
  }, [startActivePageTour]);

  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      if (isBlockingOverlayOpen()) finish("abort");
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
      page={page}
      steps={steps}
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
    const page = activePageId() ?? "reception";
    window.dispatchEvent(
      new CustomEvent(TOUR_START_EVENT, { detail: { force, page } }),
    );
  }, 160);
}

type MissionPhase = "steps" | "done";

function GuidedMission({
  open,
  mission,
  steps,
  stepIndex,
  onStepIndex,
  phase,
  onClose,
  onDone,
  onActivateNewClientBranch,
}: {
  open: boolean;
  mission: MissionDef;
  steps: MissionStepDef[];
  stepIndex: number;
  onStepIndex: (i: number) => void;
  phase: MissionPhase;
  onClose: () => void;
  onDone: () => void;
  onActivateNewClientBranch: () => void;
}) {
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
  const [stalled, setStalled] = useState(false);
  const advancingRef = useRef(false);

  const step = phase === "steps" ? steps[stepIndex] : null;
  const total = steps.length;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= total - 1;

  const relayout = useCallback(() => {
    if (!open || phase !== "steps" || !step) return;
    const el = resolveMissionStepTarget(step);
    setTargetEl(el);
    if (!el) return;
    const h = holeFromElement(el);
    setHole(h);
    const bh = bubbleRef.current?.offsetHeight ?? bubbleH;
    const bw = bubbleRef.current?.offsetWidth ?? Math.min(340, window.innerWidth - 24);
    setBubbleH(bh);
    setBubbleLayout(bubblePosition(h, bw, bh));
  }, [open, phase, step, bubbleH]);

  const advance = useCallback(() => {
    if (advancingRef.current || phase !== "steps") return;
    advancingRef.current = true;
    void hapticTap("light");
    window.setTimeout(() => {
      advancingRef.current = false;
    }, 280);
    if (isLast) onDone();
    else onStepIndex(stepIndex + 1);
  }, [isLast, onDone, onStepIndex, phase, stepIndex]);

  useLayoutEffect(() => {
    if (!open || phase !== "steps" || !step) return;
    setStalled(false);
    let cancelled = false;
    void (async () => {
      const el = await prepareMissionStep(step);
      if (cancelled) return;
      if (!el) {
        if (step.branchIfEmptyClientPicker && isClientPickerEmpty()) {
          onActivateNewClientBranch();
          return;
        }
        setStalled(true);
        setTargetEl(null);
        setHole(null);
        return;
      }
      setTargetEl(el);
      const h = holeFromElement(el);
      setHole(h);
      const bh = bubbleRef.current?.offsetHeight ?? bubbleH;
      const bw = bubbleRef.current?.offsetWidth ?? Math.min(340, window.innerWidth - 24);
      setBubbleH(bh);
      setBubbleLayout(bubblePosition(h, bw, bh));
      if (
        step.advance.kind === "field" ||
        step.advance.kind === "field-price"
      ) {
        if (missionFieldSatisfied(el, step.advance)) advance();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    phase,
    stepIndex,
    step,
    total,
    onActivateNewClientBranch,
    bubbleH,
    advance,
  ]);

  useEffect(() => {
    if (!open || phase !== "steps") return;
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
  }, [open, phase, relayout]);

  useEffect(() => {
    if (!open || phase !== "steps" || !targetEl || !step) return;
    const ro = new ResizeObserver(() => relayout());
    ro.observe(targetEl);
    return () => ro.disconnect();
  }, [open, phase, targetEl, step, relayout]);

  useEffect(() => {
    if (!open || phase !== "steps" || !targetEl || !step) return;
    if (step.advance.kind === "click") {
      const onClick = () => advance();
      targetEl.addEventListener("click", onClick);
      return () => targetEl.removeEventListener("click", onClick);
    }
    const input =
      targetEl instanceof HTMLInputElement ||
      targetEl instanceof HTMLTextAreaElement
        ? targetEl
        : targetEl.querySelector<HTMLInputElement | HTMLTextAreaElement>(
            "input, textarea",
          );
    if (!input) return;
    const onInput = () => {
      if (missionFieldSatisfied(targetEl, step.advance)) advance();
    };
    input.addEventListener("input", onInput);
    input.addEventListener("change", onInput);
    return () => {
      input.removeEventListener("input", onInput);
      input.removeEventListener("change", onInput);
    };
  }, [open, phase, targetEl, step, advance]);

  useLayoutEffect(() => {
    if (!open || phase !== "steps" || !hole) return;
    const bh = bubbleRef.current?.offsetHeight ?? bubbleH;
    const bw = bubbleRef.current?.offsetWidth ?? Math.min(340, window.innerWidth - 24);
    setBubbleLayout(bubblePosition(hole, bw, bh));
  }, [open, phase, hole, stepIndex, bubbleH]);

  const scrimW = window.innerWidth;
  const scrimH = window.innerHeight;

  if (!open) return null;

  if (phase === "done") {
    const doneTop = Math.max(
      safeInsets().top,
      (window.innerHeight - 200) / 2,
    );
    return createPortal(
      <div
        className={`guided-tour guided-tour--active${reduceMotion ? " guided-tour--reduce-motion" : ""}`}
      >
        <div
          className="guided-tour__scrim-fill"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.6)",
            pointerEvents: "auto",
          }}
          aria-hidden
        />
        <div
          ref={bubbleRef}
          role="dialog"
          aria-modal="true"
          className="guided-tour__bubble guided-tour__bubble--below"
          style={{
            top: doneTop,
            left: Math.max(
              safeInsets().left,
              (window.innerWidth - Math.min(340, window.innerWidth - 24)) / 2,
            ),
          }}
        >
          <button
            type="button"
            className="guided-tour__skip"
            onClick={onClose}
            aria-label="Quitter la mission"
          >
            Quitter
          </button>
          <h2 className="guided-tour__bubble-title">{mission.doneTitle}</h2>
          <p className="guided-tour__bubble-body">{mission.doneBody}</p>
        </div>
      </div>,
      document.body,
    );
  }

  if (!step) return null;

  if (stalled) {
    return createPortal(
    <div
      className={`guided-tour guided-tour--active${reduceMotion ? " guided-tour--reduce-motion" : ""}`}
    >
      <div
        className="guided-tour__scrim-fill"
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0, 0, 0, 0.6)",
          pointerEvents: "auto",
        }}
        aria-hidden
      />
      <div
        ref={bubbleRef}
        role="dialog"
        aria-modal="true"
        className="guided-tour__bubble guided-tour__bubble--below"
        style={{
          top: Math.max(
            safeInsets().top,
            (window.innerHeight - (bubbleRef.current?.offsetHeight ?? bubbleH)) / 2,
          ),
          left: Math.max(
            safeInsets().left,
            (window.innerWidth - Math.min(340, window.innerWidth - 24)) / 2,
          ),
          pointerEvents: "auto",
        }}
      >
        <button
          type="button"
          className="guided-tour__skip"
          onClick={onClose}
          aria-label="Quitter la mission"
        >
          Quitter
        </button>
        <h2 className="guided-tour__bubble-title">{step.title}</h2>
        <p className="guided-tour__bubble-body">{MISSION_STALL_MESSAGE}</p>
      </div>
    </div>,
      document.body,
    );
  }

  if (!hole) return null;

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
          <mask id={MISSION_MASK_ID}>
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
          mask={`url(#${MISSION_MASK_ID})`}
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
        aria-labelledby="guided-mission-title"
        aria-describedby="guided-mission-body"
        className={`guided-tour__bubble guided-tour__bubble--${bubbleLayout.placement}`}
        style={{
          top: bubbleLayout.top,
          left: bubbleLayout.left,
          ["--guided-tour-arrow-x" as string]: `${bubbleLayout.arrowX}px`,
          pointerEvents: "auto",
        }}
      >
        <button
          type="button"
          className="guided-tour__skip"
          onClick={onClose}
          aria-label="Quitter la mission"
        >
          Quitter
        </button>
        {isFirst ? (
          <p className="guided-tour__bubble-body">
            {mission.intro} ({total} étapes)
          </p>
        ) : null}
        <h2 id="guided-mission-title" className="guided-tour__bubble-title">
          {step.title}
        </h2>
        <p id="guided-mission-body" className="guided-tour__bubble-body">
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
      </div>
    </div>,
    document.body,
  );
}

export function GuidedMissionHost() {
  const [open, setOpen] = useState(false);
  const [missionId, setMissionId] = useState<MissionId>("premier-devis");
  const [stepIndex, setStepIndex] = useState(0);
  const [phase, setPhase] = useState<MissionPhase>("steps");
  const [newClientBranch, setNewClientBranch] = useState(false);

  const mission = MISSIONS[missionId];
  const steps =
    missionId === "premier-devis"
      ? buildPremierDevisSteps(newClientBranch)
      : mission.steps;

  const close = useCallback(() => {
    setOpen(false);
    setStepIndex(0);
    setPhase("steps");
    setNewClientBranch(false);
  }, []);

  const activateNewClientBranch = useCallback(() => {
    setNewClientBranch(true);
  }, []);

  useEffect(() => {
    const onStart = (e: Event) => {
      const id = (e as CustomEvent<{ id?: MissionId }>).detail?.id ?? "premier-devis";
      setMissionId(id);
      setStepIndex(0);
      setPhase("steps");
      setNewClientBranch(false);
      setOpen(true);
      void hapticTap("light");
    };
    window.addEventListener(MISSION_START_EVENT, onStart);
    return () => window.removeEventListener(MISSION_START_EVENT, onStart);
  }, []);

  useEffect(() => {
    if (open) document.body.dataset.aknoGuidedMission = "1";
    else delete document.body.dataset.aknoGuidedMission;
    return () => {
      delete document.body.dataset.aknoGuidedMission;
    };
  }, [open]);

  const onDone = useCallback(() => {
    setPhase("done");
    void hapticTap("select");
  }, []);

  if (!open) return null;

  return (
    <GuidedMission
      open={open}
      mission={mission}
      steps={steps}
      stepIndex={stepIndex}
      onStepIndex={setStepIndex}
      phase={phase}
      onClose={close}
      onDone={onDone}
      onActivateNewClientBranch={activateNewClientBranch}
    />
  );
}

export function isGuidedMissionOpen(): boolean {
  return document.body.dataset.aknoGuidedMission === "1";
}

export function requestPremierDevisMission() {
  leaveCompteTab();
  window.setTimeout(() => {
    clickTourTarget("devis");
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent(MISSION_START_EVENT, {
          detail: { id: "premier-devis" satisfies MissionId },
        }),
      );
    }, 360);
  }, 120);
}