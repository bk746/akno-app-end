import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { hapticTap } from "../ClientFiche/haptics";
import { MISSION_STALL_MESSAGE, type MissionStepDef } from "./missionTypes";
import {
  isClientPickerEmpty,
  type MissionDef,
  type MissionId,
} from "./tourMissions";
import type { TourPageId, TourStepDef } from "./tourSteps";
import {
  isMissionTabStepSatisfied,
  isTargetUsable,
  isTourChromeBusy,
  missionFieldSatisfied,
  prepareMissionStep,
  prepareTourStep,
  resolveMissionStepTarget,
} from "./tourNav";
import {
  MissionDoneCelebration,
  TourBubbleFrame,
  TourScrimOnly,
  TourVisualChrome,
} from "./TourVisualChrome";
import {
  useTourVisualEngine,
  type TourVisualChromeHandle,
} from "./tourVisualEngine";

const MISSION_FIELD_IDLE_MS = 1200;
const FALLBACK_BODY_H = 148;

function TourDots({ total, active }: { total: number; active: number }) {
  return (
    <div
      className="guided-tour__dots"
      aria-label={`Étape ${active + 1} sur ${total}`}
      role="group"
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`guided-tour__dot${i === active ? " guided-tour__dot--active" : ""}`}
          aria-hidden
        />
      ))}
    </div>
  );
}

type TourCloseReason = "complete" | "skip" | "abort";

export function PageTourOverlay({
  open,
  page,
  steps,
  stepIndex,
  onStepIndex,
  onClose,
  reduceMotion,
}: {
  open: boolean;
  page: TourPageId;
  steps: TourStepDef[];
  stepIndex: number;
  onStepIndex: (index: number) => void;
  onClose: (reason: TourCloseReason) => void;
  reduceMotion: boolean;
}) {
  const chromeRef = useRef<TourVisualChromeHandle>(null);
  const bodyMeasureRef = useRef<HTMLDivElement>(null);
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null);
  const [chromeVisible, setChromeVisible] = useState(false);
  const advancingRef = useRef(false);

  const step = steps[stepIndex];
  const total = steps.length;
  const isLast = stepIndex >= total - 1;

  const measureBubbleBodyHeight = useCallback(
    () => bodyMeasureRef.current?.offsetHeight ?? FALLBACK_BODY_H,
    [],
  );

  const chromeSettled = useCallback(() => !isTourChromeBusy(), []);

  const { hasHole, waiting, bubbleLayout } = useTourVisualEngine({
    active: open && !!step && !!targetEl,
    targetEl,
    reduceMotion,
    chromeRef,
    measureBubbleBodyHeight,
    chromeSettled,
  });

  useEffect(() => {
    if (!open) {
      setChromeVisible(false);
      setTargetEl(null);
      return;
    }
    if (hasHole) setChromeVisible(true);
  }, [open, hasHole]);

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
    })();
    return () => {
      cancelled = true;
    };
  }, [open, stepIndex, step, total, onStepIndex, onClose, page]);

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

  if (!open || !step || !chromeVisible || !bubbleLayout) return null;

  return createPortal(
    <TourVisualChrome
      ref={chromeRef}
      visible
      reduceMotion={reduceMotion}
      bubble={
        <TourBubbleFrame
          layout={bubbleLayout}
          placement={bubbleLayout.placement}
          arrowX={bubbleLayout.arrowX}
          width={bubbleLayout.width}
          bodyHeight={bubbleLayout.bodyHeight}
          waiting={waiting}
          reduceMotion={reduceMotion}
          stepKey={stepIndex}
          skipLabel="Passer"
          skipAriaLabel="Passer le tutoriel de cette page"
          onSkip={() => onClose("skip")}
          footerSlot={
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
          }
        >
          <div ref={bodyMeasureRef}>
            <h2 id="guided-tour-title" className="guided-tour__bubble-title">
              {step.title}
            </h2>
            <p id="guided-tour-body" className="guided-tour__bubble-body">
              {step.body}
            </p>
            <TourDots total={total} active={stepIndex} />
          </div>
        </TourBubbleFrame>
      }
    />,
    document.body,
  );
}

type MissionPhase = "steps" | "done";

export function MissionTourOverlay({
  open,
  mission,
  steps,
  stepIndex,
  onStepIndex,
  phase,
  onClose,
  onDone,
  onActivateNewClientBranch,
  reduceMotion,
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
  reduceMotion: boolean;
}) {
  const chromeRef = useRef<TourVisualChromeHandle>(null);
  const bodyMeasureRef = useRef<HTMLDivElement>(null);
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null);
  const [stalled, setStalled] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(false);
  const advancingRef = useRef(false);

  const step = phase === "steps" ? steps[stepIndex] : null;
  const total = steps.length;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= total - 1;

  const measureBubbleBodyHeight = useCallback(
    () => bodyMeasureRef.current?.offsetHeight ?? FALLBACK_BODY_H,
    [],
  );

  const chromeSettled = useCallback(() => !isTourChromeBusy(), []);

  const { hasHole, waiting, bubbleLayout } = useTourVisualEngine({
    active: open && phase === "steps" && !stalled && !!targetEl,
    targetEl,
    reduceMotion,
    chromeRef,
    measureBubbleBodyHeight,
    chromeSettled,
  });

  useEffect(() => {
    if (!open) {
      setChromeVisible(false);
      setTargetEl(null);
      setStalled(false);
      return;
    }
    if (hasHole) setChromeVisible(true);
  }, [open, hasHole]);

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
        return;
      }
      setTargetEl(el);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    phase,
    stepIndex,
    step,
    onActivateNewClientBranch,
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
    return createPortal(
      <MissionDoneCelebration
        title={mission.doneTitle}
        body={mission.doneBody}
        reduceMotion={reduceMotion}
        onClose={onClose}
      />,
      document.body,
    );
  }

  if (!step) return null;

  if (stalled) {
    return createPortal(
      <TourScrimOnly reduceMotion={reduceMotion}>
        <div className="guided-tour__modal-card" role="dialog" aria-modal="true">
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
      </TourScrimOnly>,
      document.body,
    );
  }

  if (!chromeVisible || !bubbleLayout) return null;

  const headerSlot = (
    <div className="guided-tour__bubble-header">
      <TourDots total={total} active={stepIndex} />
      <button
        type="button"
        className="guided-tour__skip guided-tour__skip--header"
        onClick={onClose}
        aria-label="Quitter la mission"
      >
        Quitter
      </button>
    </div>
  );

  return createPortal(
    <TourVisualChrome
      ref={chromeRef}
      visible
      reduceMotion={reduceMotion}
      bubble={
        <TourBubbleFrame
          layout={bubbleLayout}
          placement={bubbleLayout.placement}
          arrowX={bubbleLayout.arrowX}
          width={bubbleLayout.width}
          bodyHeight={bubbleLayout.bodyHeight}
          waiting={waiting}
          reduceMotion={reduceMotion}
          stepKey={stepIndex}
          className="guided-tour__bubble--mission"
          skipLabel="Quitter"
          skipAriaLabel="Quitter la mission"
          onSkip={onClose}
          headerSlot={headerSlot}
          footerSlot={
            step.advance.kind === "terminer" ? (
              <button
                type="button"
                className="guided-tour__next"
                onClick={() => advance()}
                aria-label="Terminer cette étape sans envoyer"
              >
                Terminer
              </button>
            ) : null
          }
        >
          <div ref={bodyMeasureRef}>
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
          </div>
        </TourBubbleFrame>
      }
    />,
    document.body,
  );
}

export function MissionPrerequisiteOverlay({
  mission,
  prerequisite,
  onClose,
  onLaunch,
  reduceMotion,
}: {
  mission: MissionDef;
  prerequisite: import("./missionTypes").MissionPrerequisite;
  onClose: () => void;
  onLaunch: (id: MissionId) => void;
  reduceMotion: boolean;
}) {
  const label =
    prerequisite.launchLabel ??
    (prerequisite.launchMissionId ? "Lancer la mission" : undefined);

  return createPortal(
    <TourScrimOnly reduceMotion={reduceMotion}>
      <div className="guided-tour__modal-card" role="dialog" aria-modal="true">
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
    </TourScrimOnly>,
    document.body,
  );
}
