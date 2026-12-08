import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
  isPageTourBottomTabStep,
  isTargetUsable,
  missionFieldSatisfied,
  prepareMissionLaunch,
  prepareMissionStep,
  prepareTourStep,
  resolveMissionStepTarget,
} from "./tourNav";
import { missionStepIcon, tourStepIcon } from "./tourIcons";
import {
  MissionDoneCelebration,
  TourScrimOnly,
  TourSession,
  TourTipClose,
  TourTipContent,
} from "./TourChrome";
import { TOUR_ENABLED } from "./tourConstants";

type TourCloseReason = "complete" | "skip" | "abort";

function missionHint(step: MissionStepDef): string {
  if (step.advance.kind === "field" || step.advance.kind === "field-price") {
    return "Remplis le champ, puis quitte le champ ou touche Suivant";
  }
  return "Touche l'élément en surbrillance";
}

function isMissionFieldStep(step: MissionStepDef): boolean {
  return step.advance.kind === "field" || step.advance.kind === "field-price";
}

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
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null);
  const advancingRef = useRef(false);
  const step = steps[stepIndex];
  const total = steps.length;
  const isLast = stepIndex >= total - 1;

  const skipStepForMissingTarget = useCallback(() => {
    if (stepIndex < total - 1) onStepIndex(stepIndex + 1);
    else onClose("complete");
  }, [onClose, onStepIndex, stepIndex, total]);

  useLayoutEffect(() => {
    if (!open || !step) return;
    setTargetEl(null);
    let cancelled = false;
    void (async () => {
      if (isPageTourBottomTabStep(step)) {
        skipStepForMissingTarget();
        return;
      }
      const el = await prepareTourStep(page, step);
      if (cancelled) return;
      if (!el || !isTargetUsable(el)) {
        skipStepForMissingTarget();
        return;
      }
      setTargetEl(el);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, stepIndex, step, page, skipStepForMissingTarget]);

  useEffect(() => {
    if (!open) setTargetEl(null);
  }, [open]);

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

  if (!TOUR_ENABLED) return null;
  if (!open || !step) return null;

  return (
    <TourSession
      active
      reduceMotion={reduceMotion}
      stepKey={stepIndex}
      targetEl={targetEl}
      showHole
      skipOnMissingTarget
      onMissingTarget={skipStepForMissingTarget}
    >
      {(ctx) => (
        <TourTipContent
          mode="page"
          title={step.title}
          body={step.body}
          icon={tourStepIcon(page, step.icon)}
          stepIndex={stepIndex}
          stepTotal={total}
          isLast={isLast}
          onClose={() => onClose("skip")}
          closeAriaLabel="Fermer le tutoriel de cette page"
          onNext={goNext}
          contentRef={ctx.contentRef}
          waiting={ctx.waiting}
          fallback={ctx.fallback}
          stepKey={stepIndex}
          reduceMotion={reduceMotion}
        />
      )}
    </TourSession>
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
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null);
  const [stalled, setStalled] = useState(false);
  const [missionPageReady, setMissionPageReady] = useState(false);
  const advancingRef = useRef(false);
  const step = phase === "steps" ? steps[stepIndex] : null;
  const total = steps.length;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= total - 1;
  const fieldStep = step ? isMissionFieldStep(step) : false;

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

  const advanceFieldIfReady = useCallback(() => {
    if (!step || !targetEl || !fieldStep) return;
    if (missionFieldSatisfied(targetEl, step.advance)) advance();
  }, [advance, fieldStep, step, targetEl]);

  useLayoutEffect(() => {
    if (!open) {
      setMissionPageReady(false);
      return;
    }
    if (phase !== "steps") return;
    let cancelled = false;
    setMissionPageReady(false);
    void (async () => {
      await prepareMissionLaunch(mission.id);
      if (!cancelled) setMissionPageReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, phase, mission.id]);

  useLayoutEffect(() => {
    if (!open || phase !== "steps" || !step || !missionPageReady) return;
    setStalled(false);
    setTargetEl(null);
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
    missionPageReady,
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
    const onBlur = () => advanceFieldIfReady();
    input.addEventListener("blur", onBlur);
    return () => input.removeEventListener("blur", onBlur);
  }, [open, phase, targetEl, step, advance, advanceFieldIfReady]);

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

  useEffect(() => {
    if (!open) setTargetEl(null);
  }, [open]);

  if (!TOUR_ENABLED) return null;
  if (!open) return null;

  if (phase === "done") {
    return (
      <MissionDoneCelebration
        title={mission.doneTitle}
        body={mission.doneBody}
        reduceMotion={reduceMotion}
        onClose={onClose}
      />
    );
  }

  if (!step) return null;

  if (!missionPageReady && phase === "steps") return null;

  if (stalled) {
    return (
      <TourScrimOnly reduceMotion={reduceMotion}>
        <div className="guided-tour__modal-card" role="dialog" aria-modal="true">
          <TourTipClose onClick={onClose} ariaLabel="Fermer la mission" />
          <h2 className="guided-tour__bubble-title">{step.title}</h2>
          <p className="guided-tour__bubble-body">{MISSION_STALL_MESSAGE}</p>
        </div>
      </TourScrimOnly>
    );
  }

  return (
    <TourSession
      active
      reduceMotion={reduceMotion}
      stepKey={stepIndex}
      targetEl={targetEl}
      showHole
      preferBubbleTop={fieldStep}
    >
      {(ctx) => (
        <TourTipContent
          mode="mission"
          title={step.title}
          body={step.body}
          icon={missionStepIcon(step.icon)}
          stepIndex={stepIndex}
          stepTotal={total}
          onClose={onClose}
          closeAriaLabel="Fermer la mission"
          onNext={fieldStep ? advanceFieldIfReady : undefined}
          missionIntro={
            isFirst
              ? `${total} étapes · touche les zones en surbrillance`
              : null
          }
          missionHint={missionHint(step)}
          missionTerminer={
            step.advance.kind === "terminer" ? () => advance() : null
          }
          contentRef={ctx.contentRef}
          waiting={ctx.waiting}
          fallback={ctx.fallback}
          stepKey={stepIndex}
          reduceMotion={reduceMotion}
          titleId="guided-mission-title"
          bodyId="guided-mission-body"
        />
      )}
    </TourSession>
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
  if (!TOUR_ENABLED) return null;
  const label =
    prerequisite.launchLabel ??
    (prerequisite.launchMissionId ? "Lancer la mission" : undefined);

  return (
    <TourScrimOnly reduceMotion={reduceMotion}>
      <div className="guided-tour__modal-card" role="dialog" aria-modal="true">
        <TourTipClose onClick={onClose} ariaLabel="Fermer" />
        <h2 className="guided-tour__bubble-title">{mission.title}</h2>
        <p className="guided-tour__bubble-body">{prerequisite.message}</p>
        {prerequisite.launchMissionId && label ? (
          <button
            type="button"
            className="guided-tour__text-action guided-tour__text-action--solo"
            onClick={() => {
              onClose();
              onLaunch(prerequisite.launchMissionId!);
            }}
          >
            {label}
          </button>
        ) : null}
      </div>
    </TourScrimOnly>
  );
}