import { memo } from "react";
import { motion, useReducedMotion } from "motion/react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import { OB_REDUCED_FADE, OB_SPRING_ENTER } from "./onboardingMotion";

type OnboardingChromeProps = {
  showBack: boolean;
  onBack: () => void;
  progressStep: number | null;
  botBounceKey: number;
};

const OnboardingBot = memo(function OnboardingBot({
  bounceKey,
}: {
  bounceKey: number;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  return (
    <motion.div
      key={bounceKey}
      initial={false}
      animate={
        bounceKey > 0 && !reduceMotion ? { scale: [1, 1.08, 1] } : { scale: 1 }
      }
      transition={
        reduceMotion ? OB_REDUCED_FADE : { duration: 0.3, ease: "easeOut" }
      }
      style={{ willChange: bounceKey > 0 ? "transform, opacity" : undefined }}
    >
      <ReceptionBot size={72} />
    </motion.div>
  );
});

function QuestionnaireProgress({ step }: { step: number }) {
  const reduceMotion = useReducedMotion() ?? false;
  const scaleX = (step + 1) / 5;
  return (
    <div
      className="questionnaire__progress ob-chrome__progress"
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={5}
      aria-valuenow={step + 1}
    >
      <motion.span
        className="questionnaire__progress-fill"
        style={{ transformOrigin: "left center" }}
        initial={false}
        animate={{ scaleX }}
        transition={reduceMotion ? OB_REDUCED_FADE : OB_SPRING_ENTER}
      />
    </div>
  );
}

export const OnboardingChrome = memo(function OnboardingChrome({
  showBack,
  onBack,
  progressStep,
  botBounceKey,
}: OnboardingChromeProps) {
  return (
    <header className="ob-chrome">
      <nav className="ob-nav" aria-label="Navigation">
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
      </nav>
      {progressStep !== null ? (
        <QuestionnaireProgress step={progressStep} />
      ) : null}
      <div className="ob-bot" aria-hidden>
        <OnboardingBot bounceKey={botBounceKey} />
      </div>
    </header>
  );
});