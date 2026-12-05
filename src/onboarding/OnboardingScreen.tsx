import { Children, type FormEvent, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import { OnboardingContentTransition } from "./OnboardingStack";
import { OB_REDUCED_FADE, OB_SPRING_ENTER, obItemVariants } from "./onboardingMotion";
import "./OnboardingScreen.css";

function StaggerBlock({
  index,
  direction,
  children,
  className,
}: {
  index: number;
  direction: number;
  children: ReactNode;
  className?: string;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const d = direction >= 0 ? 1 : -1;
  return (
    <motion.div
      className={className}
      variants={obItemVariants(index, d, reduceMotion)}
      initial="hidden"
      animate="show"
    >
      {children}
    </motion.div>
  );
}

export type OnboardingFrameProps = {
  showBack: boolean;
  onBack: () => void;
  transitionKey: string;
  direction: number;
  children: ReactNode;
  progressStep?: number | null;
  botBounceKey?: number;
  welcomeMode?: boolean;
  chromeHidden?: boolean;
};

function QuestionnaireProgress({ step }: { step: number }) {
  const reduceMotion = useReducedMotion() ?? false;
  const progress = ((step + 1) / 5) * 100;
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
        initial={false}
        animate={{ width: `${progress}%` }}
        transition={reduceMotion ? OB_REDUCED_FADE : OB_SPRING_ENTER}
      />
    </div>
  );
}

export function OnboardingFrame({
  showBack,
  onBack,
  transitionKey,
  direction,
  children,
  progressStep = null,
  botBounceKey = 0,
  welcomeMode = false,
  chromeHidden = false,
}: OnboardingFrameProps) {
  const reduceMotion = useReducedMotion() ?? false;

  return (
    <div className="ob-root">
      {!chromeHidden && !welcomeMode ? (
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
            <motion.div
              key={botBounceKey}
              initial={false}
              animate={
                botBounceKey > 0 && !reduceMotion
                  ? { scale: [1, 1.08, 1] }
                  : { scale: 1 }
              }
              transition={
                reduceMotion
                  ? OB_REDUCED_FADE
                  : { duration: 0.3, ease: "easeOut" }
              }
            >
              <ReceptionBot size={72} />
            </motion.div>
          </div>
        </header>
      ) : null}
      <div className="onboarding__stage ob-stage">
        {welcomeMode ? (
          children
        ) : (
          <OnboardingContentTransition
            screenKey={transitionKey}
            direction={direction}
          >
            {children}
          </OnboardingContentTransition>
        )}
      </div>
    </div>
  );
}

export type OnboardingScreenProps = {
  title: string;
  subtitle?: string;
  error?: string | null;
  help?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  as?: "form" | "div";
  onSubmit?: (e: FormEvent) => void;
  direction?: number;
  /** Si false, le corps n’est pas enveloppé dans un seul bloc (ex. liste décalée élément par élément). */
  bodyStagger?: boolean;
};

export function OnboardingScreen({
  title,
  subtitle,
  error,
  help,
  footer,
  children,
  as = "div",
  onSubmit,
  direction = 1,
  bodyStagger = true,
}: OnboardingScreenProps) {
  const bodyItems = Children.toArray(children);
  let next = 0;
  const titleIdx = next++;
  const subtitleIdx = subtitle ? next++ : -1;
  const bodyStart = next;
  if (bodyStagger) next += bodyItems.length;
  const helpIdx = help ? next++ : -1;
  const errorIdx = error ? next++ : -1;
  const footerIdx = footer ? next++ : -1;

  const inner = (
    <>
      <StaggerBlock index={titleIdx} direction={direction} className="ob-screen__title-wrap">
        <h1 className="ob-screen__title">{title}</h1>
      </StaggerBlock>
      {subtitle ? (
        <StaggerBlock index={subtitleIdx} direction={direction}>
          <p className="ob-screen__subtitle">{subtitle}</p>
        </StaggerBlock>
      ) : null}
      <div className="ob-screen__body">
        {bodyStagger
          ? bodyItems.map((child, i) => (
              <StaggerBlock key={i} index={bodyStart + i} direction={direction}>
                {child}
              </StaggerBlock>
            ))
          : children}
      </div>
      {help ? (
        <StaggerBlock index={helpIdx} direction={direction} className="ob-screen__help">
          {help}
        </StaggerBlock>
      ) : null}
      {error ? (
        <StaggerBlock index={errorIdx} direction={direction}>
          <p className="ob-screen__error" role="alert">
            {error}
          </p>
        </StaggerBlock>
      ) : null}
      {footer ? (
        <StaggerBlock
          index={footerIdx}
          direction={direction}
          className="ob-screen__footer ob-screen__footer--stack"
        >
          {footer}
        </StaggerBlock>
      ) : null}
    </>
  );

  return (
    <div className="ob-screen">
      <div className="ob-screen__column">
        {as === "form" ? (
          <form className="ob-screen__form" onSubmit={onSubmit}>
            {inner}
          </form>
        ) : (
          inner
        )}
      </div>
    </div>
  );
}