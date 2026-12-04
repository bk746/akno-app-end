import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

const PUSH_S = 0.5;
const EASE = [0.32, 0.72, 0, 1] as const;

export type OnboardingStackProps = {
  screenKey: string;
  direction: number;
  showBack: boolean;
  onBack: () => void;
  children: ReactNode;
};

export function OnboardingStack({
  screenKey,
  direction,
  showBack,
  onBack,
  children,
}: OnboardingStackProps) {
  const reduceMotion = useReducedMotion() ?? false;

  return (
    <>
      {showBack ? (
        <button
          type="button"
          className="onboarding__back"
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
      ) : null}
      <div className="onboarding__stack">
        <AnimatePresence initial={false} custom={direction} mode="popLayout">
          <motion.div
            key={screenKey}
            className="onboarding__panel"
            custom={direction}
            variants={{
              enter: (d: number) => ({
                x: reduceMotion ? 0 : d >= 0 ? "100%" : "-30%",
              }),
              center: { x: 0 },
              exit: (d: number) => ({
                x: reduceMotion ? 0 : d >= 0 ? "-30%" : "100%",
              }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{
              duration: reduceMotion ? 0 : PUSH_S,
              ease: EASE,
            }}
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </div>
    </>
  );
}