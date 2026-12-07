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
  buildCreerFactureSteps,
  buildPremierDevisSteps,
  isClientPickerEmpty,
  MISSIONS,
  type MissionDef,
  type MissionId,
  type MissionStepDef,
} from "./tourMissions";
import {
  MISSION_STALL_MESSAGE,
  type MissionPrerequisite,
} from "./missionTypes";
import {
  markMissionDone,
  MISSION_CATALOG,
  type MissionCatalogEntry,
} from "./missionsCatalog";
import {
  TOUR_PAGE_ORDER,
  TOUR_STEPS_BY_PAGE,
  type TourPageId,
  type TourStepDef,
} from "./tourSteps";
import {
  activePageId,
  dismissCompteOverlaysAndGoTo,
  isMissionTabStepSatisfied,
  isTargetUsable,
  missionFieldSatisfied,
  prepareMissionStep,
  prepareTourStep,
  resolveMissionStepTarget,
  visualViewportRect,
} from "./tourNav";
import "./tour.css";

const TOUR_START_EVENT = "akno-tour-start";
const MISSION_START_EVENT = "akno-mission-start";
const MISSION_DONE_EVENT = "akno-mission-done";

function missionStepsFor(
  missionId: MissionId,
  mission: MissionDef,
  newClientBranch: boolean,
): MissionStepDef[] {
  if (missionId === "premier-devis") {
    return buildPremierDevisSteps(newClientBranch);
  }
  if (missionId === "creer-facture") {
    return buildCreerFactureSteps(newClientBranch);
  }
  return mission.steps;
}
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

const HOLE_MOVE_EPS = 1;
const MISSION_FIELD_IDLE_MS = 1200;

/** Cible elle-même + PAD, jamais un parent. */
function holeFromElement(el: HTMLElement): HoleRect {
  const rect = el.getBoundingClientRect();
  const width = rect.width + PAD * 2;
  const height = rect.height + PAD * 2;
  return {
    top: rect.top - PAD,
    left: rect.left - PAD,
    width,
    height,
    borderRadius: borderRadiusPx(el, width, height),
  };
}

function targetOffScreen(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return true;
  const vv = visualViewportRect();
  const vvBottom = vv.top + vv.height;
  const vvRight = vv.left + vv.width;
  return (
    rect.bottom <= vv.top ||
    rect.top >= vvBottom ||
    rect.right <= vv.left ||
    rect.left >= vvRight
  );
}

function measureTargetHole(el: HTMLElement): HoleRect | null {
  if (!isTargetUsable(el)) return null;
  if (targetOffScreen(el)) {
    el.scrollIntoView({ block: "center", inline: "nearest" });
  }
  if (!isTargetUsable(el)) return null;
  const hole = holeFromElement(el);
  if (hole.width < 1 || hole.height < 1) return null;
  return hole;
}

function holeMoved(a: HoleRect, b: HoleRect): boolean {
  return (
    Math.abs(a.top - b.top) > HOLE_MOVE_EPS ||
    Math.abs(a.left - b.left) > HOLE_MOVE_EPS ||
    Math.abs(a.width - b.width) > HOLE_MOVE_EPS ||
    Math.abs(a.height - b.height) > HOLE_MOVE_EPS
  );
}

function targetCenterX(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  return rect.left + rect.width / 2;
}

function layoutBubbleForTarget(
  el: HTMLElement,
  bubbleRef: React.RefObject<HTMLDivElement | null>,
  fallbackBubbleH: number,
): { hole: HoleRect | null; bubbleH: number; layout: BubbleLayout | null } {
  const hole = measureTargetHole(el);
  if (!hole) return { hole: null, bubbleH: fallbackBubbleH, layout: null };
  const bubbleH = bubbleRef.current?.offsetHeight ?? fallbackBubbleH;
  const bubbleW =
    bubbleRef.current?.offsetWidth ??
    Math.min(340, window.innerWidth - 24);
  const layout = bubblePosition(hole, bubbleW, bubbleH, targetCenterX(el));
  return { hole, bubbleH, layout };
}

function useTargetHoleRaf(
  tracking: boolean,
  targetEl: HTMLElement | null,
  bubbleRef: React.RefObject<HTMLDivElement | null>,
  fallbackBubbleH: number,
  onLayout: (hole: HoleRect, bubbleH: number, layout: BubbleLayout) => void,
) {
  const fallbackBubbleHRef = useRef(fallbackBubbleH);
  fallbackBubbleHRef.current = fallbackBubbleH;
  const onLayoutRef = useRef(onLayout);
  onLayoutRef.current = onLayout;

  useEffect(() => {
    if (!tracking || !targetEl) return;

    let rafId = 0;
    let prevHole: HoleRect | null = null;
    let prevBubbleH = 0;

    const frame = () => {
      if (!targetEl.isConnected || !isTargetUsable(targetEl)) {
        rafId = requestAnimationFrame(frame);
        return;
      }
      const hole = measureTargetHole(targetEl);
      if (!hole) {
        rafId = requestAnimationFrame(frame);
        return;
      }
      const bubbleH =
        bubbleRef.current?.offsetHeight ?? fallbackBubbleHRef.current;
      const bubbleW =
        bubbleRef.current?.offsetWidth ??
        Math.min(340, window.innerWidth - 24);
      const layout = bubblePosition(
        hole,
        bubbleW,
        bubbleH,
        targetCenterX(targetEl),
      );
      if (
        !prevHole ||
        holeMoved(prevHole, hole) ||
        Math.abs(bubbleH - prevBubbleH) > HOLE_MOVE_EPS
      ) {
        prevHole = hole;
        prevBubbleH = bubbleH;
        onLayoutRef.current(hole, bubbleH, layout);
      }
      rafId = requestAnimationFrame(frame);
    };

    const vv = window.visualViewport;
    const onViewportChange = () => {
      frame();
    };

    rafId = requestAnimationFrame(frame);
    vv?.addEventListener("resize", onViewportChange);
    vv?.addEventListener("scroll", onViewportChange);
    return () => {
      cancelAnimationFrame(rafId);
      vv?.removeEventListener("resize", onViewportChange);
      vv?.removeEventListener("scroll", onViewportChange);
    };
  }, [tracking, targetEl, bubbleRef]);
}

type ScrimPanelRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

function scrimPanelsFromHole(hole: HoleRect): {
  top: ScrimPanelRect;
  bottom: ScrimPanelRect;
  left: ScrimPanelRect;
  right: ScrimPanelRect;
  belowVisual: ScrimPanelRect | null;
} {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const vv = visualViewportRect();
  const vvBottom = vv.top + vv.height;
  const holeBottom = hole.top + hole.height;
  const holeRight = hole.left + hole.width;
  const scrimTop = Math.max(0, hole.top - vv.top);
  return {
    top: { top: vv.top, left: vv.left, width: vv.width, height: Math.max(0, scrimTop) },
    bottom: {
      top: Math.max(holeBottom, vv.top),
      left: vv.left,
      width: vv.width,
      height: Math.max(0, vvBottom - Math.max(holeBottom, vv.top)),
    },
    left: {
      top: hole.top,
      left: vv.left,
      width: Math.max(0, hole.left - vv.left),
      height: hole.height,
    },
    right: {
      top: hole.top,
      left: holeRight,
      width: Math.max(0, vv.left + vv.width - holeRight),
      height: hole.height,
    },
    belowVisual:
      vvBottom < vh
        ? {
            top: vvBottom,
            left: 0,
            width: vw,
            height: Math.max(0, vh - vvBottom),
          }
        : null,
  };
}

function GuidedTourScrimPanels({ hole }: { hole: HoleRect }) {
  const panels = scrimPanelsFromHole(hole);
  return (
    <>
      {(["top", "bottom", "left", "right"] as const).map((side) => {
        const p = panels[side];
        if (p.width < 1 || p.height < 1) return null;
        return (
          <div
            key={side}
            className={`guided-tour__panel guided-tour__panel--${side}`}
            style={{
              top: p.top,
              left: p.left,
              width: p.width,
              height: p.height,
            }}
            aria-hidden
          />
        );
      })}
      {panels.belowVisual &&
      panels.belowVisual.width >= 1 &&
      panels.belowVisual.height >= 1 ? (
        <div
          className="guided-tour__panel guided-tour__panel--bottom"
          style={{
            top: panels.belowVisual.top,
            left: panels.belowVisual.left,
            width: panels.belowVisual.width,
            height: panels.belowVisual.height,
          }}
          aria-hidden
        />
      ) : null}
    </>
  );
}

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

function bubblePosition(
  hole: HoleRect,
  bubbleW: number,
  bubbleH: number,
  aimCenterX?: number,
): BubbleLayout {
  const vv = visualViewportRect();
  const safe = safeInsets();
  const vvTop = vv.top + safe.top;
  const vvBottom = vv.top + vv.height - safe.bottom;
  const vvLeft = vv.left + safe.left;
  const vvRight = vv.left + vv.width - safe.right;

  const width = Math.min(340, vv.width - safe.left - safe.right);
  const left = Math.max(
    vvLeft,
    Math.min(vv.left + (vv.width - width) / 2, vvRight - width),
  );

  const holeCenterX = aimCenterX ?? hole.left + hole.width / 2;
  const belowTop = hole.top + hole.height + GAP;
  const aboveTop = hole.top - bubbleH - GAP;

  const fitsBelow = belowTop + bubbleH <= vvBottom;
  const fitsAbove = aboveTop >= vvTop;

  let placement: "above" | "below" = "below";
  let top = belowTop;

  if (fitsBelow) {
    placement = "below";
    top = belowTop;
  } else if (fitsAbove) {
    placement = "above";
    top = aboveTop;
  } else {
    const roomBelow = vvBottom - belowTop;
    const roomAbove = aboveTop - vvTop;
    if (roomAbove > roomBelow && roomAbove > 0) {
      placement = "above";
      top = aboveTop;
    } else {
      placement = "below";
      top = belowTop;
    }
  }

  top = Math.max(vvTop, Math.min(top, vvBottom - bubbleH));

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
      top = Math.max(vvTop, hole.top - bubbleH - GAP);
    } else if (placement === "above" && fitsBelow) {
      placement = "below";
      top = Math.min(vvBottom - bubbleH, hole.top + hole.height + GAP);
    } else {
      top =
        placement === "below"
          ? Math.min(vvBottom - bubbleH, hole.top + hole.height + GAP)
          : Math.max(vvTop, hole.top - bubbleH - GAP);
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

  const applyLayout = useCallback(
    (hole: HoleRect, bh: number, layout: BubbleLayout) => {
      setHole(hole);
      setBubbleH(bh);
      setBubbleLayout(layout);
    },
    [],
  );

  useTargetHoleRaf(open && !!step && !!targetEl, targetEl, bubbleRef, bubbleH, applyLayout);

  useLayoutEffect(() => {
    if (!open || !step) return;
    let cancelled = false;
    void (async () => {
      const el = await prepareTourStep(page, step);
      if (cancelled) return;
      if (!el || !isTargetUsable(el)) {
        if (stepIndex < total - 1) onStepIndex(stepIndex + 1);
        else onClose("complete");
        return;
      }
      setTargetEl(el);
      const { hole, bubbleH: bh, layout } = layoutBubbleForTarget(
        el,
        bubbleRef,
        bubbleH,
      );
      if (!hole || !layout) return;
      setHole(hole);
      setBubbleH(bh);
      setBubbleLayout(layout);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, stepIndex, step, total, onStepIndex, onClose, bubbleH, page]);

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

  if (!open || !step || !hole) return null;

  return createPortal(
    <div
      className={`guided-tour guided-tour--active${reduceMotion ? " guided-tour--reduce-motion" : ""}`}
      aria-hidden={false}
    >
      <GuidedTourScrimPanels hole={hole} />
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
  const page = activePageId() ?? "reception";
  void dismissCompteOverlaysAndGoTo(page).then(() => {
    window.dispatchEvent(
      new CustomEvent(TOUR_START_EVENT, { detail: { force, page } }),
    );
  });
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

  const applyLayout = useCallback(
    (hole: HoleRect, bh: number, layout: BubbleLayout) => {
      setHole(hole);
      setBubbleH(bh);
      setBubbleLayout(layout);
    },
    [],
  );

  const tracking =
    open && phase === "steps" && !stalled && targetEl !== null;

  useTargetHoleRaf(tracking, targetEl, bubbleRef, bubbleH, applyLayout);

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
      if (isMissionTabStepSatisfied(step)) {
        advance();
        return;
      }
      const el = await prepareMissionStep(step);
      if (cancelled) return;
      if (!el || !isTargetUsable(el)) {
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
      const { hole, bubbleH: bh, layout } = layoutBubbleForTarget(
        el,
        bubbleRef,
        bubbleH,
      );
      if (!hole || !layout) {
        setStalled(true);
        setTargetEl(null);
        setHole(null);
        return;
      }
      setHole(hole);
      setBubbleH(bh);
      setBubbleLayout(layout);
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
    if (!open || phase !== "steps" || !targetEl || !step) return;
    if (step.advance.kind === "terminer") {
      const blockSend = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
      };
      targetEl.addEventListener("click", blockSend, true);
      return () => targetEl.removeEventListener("click", blockSend, true);
    }
    if (step.advance.kind === "click") {
      const onClick = () => advance();
      targetEl.addEventListener("click", onClick, false);
      return () => targetEl.removeEventListener("click", onClick, false);
    }
    const input =
      targetEl instanceof HTMLInputElement ||
      targetEl instanceof HTMLTextAreaElement
        ? targetEl
        : targetEl.querySelector<HTMLInputElement | HTMLTextAreaElement>(
            "input, textarea",
          );
    if (!input) return;
    const tryAdvanceIfFieldComplete = () => {
      if (missionFieldSatisfied(targetEl, step.advance)) advance();
    };
    let idleTimer = 0;
    const clearIdleTimer = () => {
      if (idleTimer) {
        window.clearTimeout(idleTimer);
        idleTimer = 0;
      }
    };
    const scheduleIdleAdvance = () => {
      clearIdleTimer();
      idleTimer = window.setTimeout(
        tryAdvanceIfFieldComplete,
        MISSION_FIELD_IDLE_MS,
      );
    };
    const onInput = () => {
      if (!missionFieldSatisfied(targetEl, step.advance)) {
        clearIdleTimer();
        return;
      }
      scheduleIdleAdvance();
    };
    const onBlur = () => {
      clearIdleTimer();
      tryAdvanceIfFieldComplete();
    };
    input.addEventListener("input", onInput);
    input.addEventListener("change", onInput);
    input.addEventListener("blur", onBlur);
    if (missionFieldSatisfied(targetEl, step.advance)) {
      scheduleIdleAdvance();
    }
    return () => {
      clearIdleTimer();
      input.removeEventListener("input", onInput);
      input.removeEventListener("change", onInput);
      input.removeEventListener("blur", onBlur);
    };
  }, [open, phase, targetEl, step, advance]);

  useEffect(() => {
    if (!open || phase !== "steps" || !step) return;
    const vv = window.visualViewport;
    if (!vv) return;

    const refreshTarget = () => {
      if (step.advance.kind === "terminer") return;
      const next = resolveMissionStepTarget(step);
      if (!next || !isTargetUsable(next)) return;
      setTargetEl((prev) => (prev === next ? prev : next));
    };

    vv.addEventListener("resize", refreshTarget);
    vv.addEventListener("scroll", refreshTarget);
    return () => {
      vv.removeEventListener("resize", refreshTarget);
      vv.removeEventListener("scroll", refreshTarget);
    };
  }, [open, phase, step]);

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
      <GuidedTourScrimPanels hole={hole} />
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
        className={`guided-tour__bubble guided-tour__bubble--mission guided-tour__bubble--${bubbleLayout.placement}`}
        style={{
          top: bubbleLayout.top,
          left: bubbleLayout.left,
          ["--guided-tour-arrow-x" as string]: `${bubbleLayout.arrowX}px`,
        }}
      >
        <div className="guided-tour__bubble-header">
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
            className="guided-tour__skip guided-tour__skip--header"
            onClick={onClose}
            aria-label="Quitter la mission"
          >
            Quitter
          </button>
        </div>
        {isFirst ? (
          <p className="guided-tour__bubble-intro">
            {total} étapes · touche les zones en surbrillance
          </p>
        ) : null}
        <h2 id="guided-mission-title" className="guided-tour__bubble-title">
          {step.title}
        </h2>
        <p id="guided-mission-body" className="guided-tour__bubble-body">
          {step.body}
        </p>
        {step.advance.kind === "terminer" ? (
          <button
            type="button"
            className="guided-tour__next"
            onClick={() => advance()}
            aria-label="Terminer cette étape sans envoyer"
          >
            Terminer
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

function MissionPrerequisiteGate({
  mission,
  prerequisite,
  onClose,
  onLaunch,
}: {
  mission: MissionDef;
  prerequisite: MissionPrerequisite;
  onClose: () => void;
  onLaunch: (id: MissionId) => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const label =
    prerequisite.launchLabel ??
    (prerequisite.launchMissionId ? "Lancer la mission" : undefined);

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
        role="dialog"
        aria-modal="true"
        className="guided-tour__bubble guided-tour__bubble--below"
        style={{
          top: Math.max(
            safeInsets().top,
            (window.innerHeight - 200) / 2,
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
        <h2 className="guided-tour__bubble-title">{mission.title}</h2>
        <p className="guided-tour__bubble-body">{prerequisite.message}</p>
        {prerequisite.launchMissionId && label ? (
          <button
            type="button"
            className="guided-tour__next"
            onClick={() => {
              onClose();
              onLaunch(prerequisite.launchMissionId!);
            }}
          >
            {label}
          </button>
        ) : null}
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
  const [prerequisiteBlock, setPrerequisiteBlock] =
    useState<MissionPrerequisite | null>(null);
  const [prerequisiteChecking, setPrerequisiteChecking] = useState(false);

  const mission = MISSIONS[missionId];
  const steps = missionStepsFor(missionId, mission, newClientBranch);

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

  useEffect(() => {
    if (!open) {
      setPrerequisiteBlock(null);
      setPrerequisiteChecking(false);
      return;
    }
    const pre = mission.prerequisite;
    if (!pre) {
      setPrerequisiteBlock(null);
      setPrerequisiteChecking(false);
      return;
    }
    let cancelled = false;
    setPrerequisiteChecking(true);
    void Promise.resolve(pre.check()).then((ok) => {
      if (cancelled) return;
      setPrerequisiteChecking(false);
      setPrerequisiteBlock(ok ? null : pre);
    });
    return () => {
      cancelled = true;
    };
  }, [open, missionId, mission.prerequisite]);

  const onDone = useCallback(() => {
    setPhase("done");
    void hapticTap("select");
    void supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      markMissionDone(missionId, user.id);
      window.dispatchEvent(
        new CustomEvent(MISSION_DONE_EVENT, { detail: { id: missionId } }),
      );
    });
  }, [missionId]);

  if (!open) return null;

  if (prerequisiteChecking) return null;

  if (prerequisiteBlock) {
    return (
      <MissionPrerequisiteGate
        mission={mission}
        prerequisite={prerequisiteBlock}
        onClose={close}
        onLaunch={(id) => requestMission(id)}
      />
    );
  }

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

export function requestMission(id: MissionId) {
  const entry = MISSION_CATALOG.find((m) => m.id === id);
  const tab = entry?.page ?? "devis";
  void dismissCompteOverlaysAndGoTo(tab).then(() => {
    window.dispatchEvent(
      new CustomEvent(MISSION_START_EVENT, { detail: { id } }),
    );
  });
}

export function requestPremierDevisMission() {
  requestMission("premier-devis");
}

export function requestPageTour(page: TourPageId, force = true) {
  void dismissCompteOverlaysAndGoTo(page).then(() => {
    window.dispatchEvent(
      new CustomEvent(TOUR_START_EVENT, { detail: { force, page } }),
    );
  });
}

export { MISSION_DONE_EVENT };
export type { MissionCatalogEntry };