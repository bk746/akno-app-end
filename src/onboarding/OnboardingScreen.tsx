import type { FormEvent, ReactNode } from "react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import { OnboardingContentTransition } from "./OnboardingStack";
import "./OnboardingScreen.css";

export type OnboardingFrameProps = {
  showBack: boolean;
  onBack: () => void;
  transitionKey: string;
  direction: number;
  children: ReactNode;
};

export function OnboardingFrame({
  showBack,
  onBack,
  transitionKey,
  direction,
  children,
}: OnboardingFrameProps) {
  return (
    <div className="ob-root">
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
        <div className="ob-bot" aria-hidden>
          <ReceptionBot size={72} />
        </div>
      </header>
      <div className="onboarding__stage ob-stage">
        <OnboardingContentTransition
          screenKey={transitionKey}
          direction={direction}
        >
          {children}
        </OnboardingContentTransition>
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
}: OnboardingScreenProps) {
  const inner = (
    <>
      <h1 className="ob-screen__title">{title}</h1>
      {subtitle ? <p className="ob-screen__subtitle">{subtitle}</p> : null}
      <div className="ob-screen__body">{children}</div>
      {help ? <div className="ob-screen__help">{help}</div> : null}
      {error ? (
        <p className="ob-screen__error" role="alert">
          {error}
        </p>
      ) : null}
      {footer ? (
        <div className="ob-screen__footer ob-screen__footer--stack">{footer}</div>
      ) : null}
    </>
  );

  return (
    <div className="ob-screen">
      <div className="ob-screen__column">
        {as === "form" ? (
          <form
            className="ob-screen__form"
            onSubmit={onSubmit}
          >
            {inner}
          </form>
        ) : (
          inner
        )}
      </div>
    </div>
  );
}