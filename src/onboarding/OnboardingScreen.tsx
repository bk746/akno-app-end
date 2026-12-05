import { Children, memo, type FormEvent, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { OnboardingChrome } from "./OnboardingChrome";
import { OnboardingContentTransition } from "./OnboardingStack";
import { obItemVariants } from "./onboardingMotion";
import { ObScrollWrap } from "./scrollFade";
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
      style={{ willChange: "transform, opacity" }}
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
  progressTotal?: number;
  botBounceKey?: number;
  welcomeMode?: boolean;
  chromeHidden?: boolean;
  skipLabel?: string | null;
  onSkip?: (() => void) | null;
  skipDisabled?: boolean;
};

export const OnboardingFrame = memo(function OnboardingFrame({
  showBack,
  onBack,
  transitionKey,
  direction,
  children,
  progressStep = null,
  progressTotal,
  botBounceKey = 0,
  welcomeMode = false,
  chromeHidden = false,
  skipLabel = null,
  onSkip = null,
  skipDisabled = false,
}: OnboardingFrameProps) {
  return (
    <div className="ob-root">
      {!chromeHidden && !welcomeMode ? (
        <OnboardingChrome
          showBack={showBack}
          onBack={onBack}
          progressStep={progressStep ?? null}
          progressTotal={progressTotal}
          botBounceKey={botBounceKey}
          skipLabel={skipLabel}
          onSkip={onSkip}
          skipDisabled={skipDisabled}
        />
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
});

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
  /** Zone principale défilable + pied fixe (vérif, choix multiples). */
  scrollBody?: boolean;
};

export const OnboardingScreen = memo(function OnboardingScreen({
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
  scrollBody = false,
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

  const scrollMain = (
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
    </>
  );

  const inner = scrollBody ? (
    <>
      <ObScrollWrap className="ob-screen__scroll">{scrollMain}</ObScrollWrap>
      {footer ? (
        <StaggerBlock
          index={footerIdx}
          direction={direction}
          className="ob-screen__footer-dock ob-screen__footer ob-screen__footer--stack"
        >
          {footer}
        </StaggerBlock>
      ) : null}
    </>
  ) : (
    <>
      <div className="ob-screen__main">{scrollMain}</div>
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

  const screenClass = scrollBody ? "ob-screen ob-screen--scroll" : "ob-screen";
  const formClass = scrollBody
    ? "ob-screen__form ob-screen__form--scroll"
    : "ob-screen__form";

  return (
    <div className={screenClass}>
      <div className="ob-screen__column">
        {as === "form" ? (
          <form className={formClass} onSubmit={onSubmit}>
            {inner}
          </form>
        ) : (
          inner
        )}
      </div>
    </div>
  );
});