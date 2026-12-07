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
import { FIELD_IDLE_MS } from "./tourConstants";
import {
  isMissionTabStepSatisfied,
  isTargetUsable,
  missionFieldSatisfied,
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

type TourCloseReason = "complete" | "skip" | "abort";

function missionHint(step: MissionStepDef): string {
  if (step.advance.kind === "field" || step.advance.kind === "field-price") {
    return "Remplis le champ";
  }
  return "Touche l'élément en surbrillance";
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

  if (!open || !step) return null;

  return createPortal(
    <TourSession
      active
      reduceMotion={reduceMotion}
      stepKey={stepIndex}
      targetEl={targetEl}
      showHole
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
    </TourSession>,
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
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null);
  const [stalled, setStalled] = useState(false);
  const advancingRef = useRef(false);
  const step = phase === "steps" ? steps[stepIndex] : null;
  const total = steps.length;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= total - 1;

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
  }, [open, phase, stepIndex, step, onActivateNewClientBranch, advance]);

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
      idleTimer = window.setTimeout(tryAdvanceIfFieldComplete, FIELD_IDLE_MS);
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
    if (missionFieldSatisfied(targetEl, step.advance)) scheduleIdleAdvance();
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

  useEffect(() => {
    if (!open) setTargetEl(null);
  }, [open]);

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
          <TourTipClose onClick={onClose} ariaLabel="Fermer la mission" />
          <h2 className="guided-tour__bubble-title">{step.title}</h2>
          <p className="guided-tour__bubble-body">{MISSION_STALL_MESSAGE}</p>
        </div>
      </TourScrimOnly>,
      document.body,
    );
  }

  return createPortal(
    <TourSession
      active
      reduceMotion={reduceMotion}
      stepKey={stepIndex}
      targetEl={targetEl}
      showHole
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
    </TourSession>,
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
    </TourScrimOnly>,
    document.body,
  );
}