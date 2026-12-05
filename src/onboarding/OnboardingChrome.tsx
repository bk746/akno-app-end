import { memo, useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import { ONBOARDING_PROGRESS_TOTAL } from "./questionnaireSteps";
import {
  OB_PROGRESS_TRANSITION,
  OB_REDUCED_FADE,
} from "./onboardingMotion";

type OnboardingChromeProps = {
  showBack: boolean;
  onBack: () => void;
  progressStep: number | null;
  progressTotal?: number;
  botBounceKey: number;
  skipLabel?: string | null;
  onSkip?: (() => void) | null;
  skipDisabled?: boolean;
};

const OnboardingBot = memo(function OnboardingBot({
  bounceKey,
}: {
  bounceKey: number;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const [pulse, setPulse] = useState(0);

  useEffect(() => {
    if (bounceKey > 0) setPulse(bounceKey);
  }, [bounceKey]);

  return (
    <motion.div
      initial={false}
      animate={
        pulse > 0 && !reduceMotion ? { scale: [1, 1.08, 1] } : { scale: 1 }
      }
      transition={
        reduceMotion ? OB_REDUCED_FADE : { duration: 0.3, ease: "easeOut" }
      }
      style={{ willChange: pulse > 0 ? "transform" : undefined }}
    >
      <ReceptionBot size={72} />
    </motion.div>
  );
});

function QuestionnaireProgress({
  step,
  total,
}: {
  step: number;
  total: number;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const scaleX = total > 0 ? step / total : 0;
  return (
    <div
      className="questionnaire__progress ob-chrome__progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={step}
    >
      <motion.span
        className="questionnaire__progress-fill"
        style={{ transformOrigin: "left center" }}
        initial={false}
        animate={{ scaleX }}
        transition={reduceMotion ? OB_REDUCED_FADE : OB_PROGRESS_TRANSITION}
      />
    </div>
  );
}

export const OnboardingChrome = memo(function OnboardingChrome({
  showBack,
  onBack,
  progressStep,
  progressTotal = ONBOARDING_PROGRESS_TOTAL,
  botBounceKey,
  skipLabel,
  onSkip,
  skipDisabled = false,
}: OnboardingChromeProps) {
  const navBetween = Boolean(onSkip && skipLabel);

  return (
    <header className="ob-chrome">
      <div className="ob-chrome__bar" aria-label="Navigation">
        <div className="ob-chrome__leading">
          {showBack ? (
            <button
              type="button"
              className="ob-nav__back"
              aria-label="Retour"
              onClick={onBack}
            >
              <svg width="12" height="20" viewBox="0 0 12 20" aria-hidden>
                <path
                  fill="currentColor"
                  d="M10.5 1.2a1 1 0 0 1 0 1.4L3.6 9.5l6.9 6.9a1 1 0 0 1-1.4 1.4l-7.6-7.6a1 1 0 0 1 0-1.4l7.6-7.6a1 1 0 0 1 1.4 0Z"
                />
              </svg>
            </button>
          ) : (
            <span className="ob-nav__spacer" aria-hidden />
          )}
        </div>
        {progressStep !== null ? (
          <QuestionnaireProgress step={progressStep} total={progressTotal} />
        ) : null}
        {navBetween ? (
          <button
            type="button"
            className="ob-nav__skip"
            disabled={skipDisabled}
            onClick={() => onSkip?.()}
          >
            {skipLabel}
          </button>
        ) : null}
      </div>
      <div className="ob-bot" aria-hidden>
        <OnboardingBot bounceKey={botBounceKey} />
      </div>
    </header>
  );
});