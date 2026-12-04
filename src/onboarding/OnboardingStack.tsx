import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

const DURATION = 0.25;
const EASE_OUT = [0, 0, 0.2, 1] as const;
const SHIFT = 20;

export type OnboardingContentTransitionProps = {
  screenKey: string;
  direction: number;
  children: ReactNode;
};

export function OnboardingContentTransition({
  screenKey,
  direction,
  children,
}: OnboardingContentTransitionProps) {
  const reduceMotion = useReducedMotion() ?? false;

  return (
    <AnimatePresence mode="wait" custom={direction} initial={false}>
      <motion.div
        key={screenKey}
        className="onboarding__content"
        custom={direction}
        variants={{
          enter: (d: number) => ({
            opacity: 0,
            y: reduceMotion ? 0 : d >= 0 ? SHIFT : -SHIFT,
          }),
          center: { opacity: 1, y: 0 },
          exit: (d: number) => ({
            opacity: 0,
            y: reduceMotion ? 0 : d >= 0 ? -SHIFT : SHIFT,
          }),
        }}
        initial="enter"
        animate="center"
        exit="exit"
        transition={{
          duration: reduceMotion ? 0.15 : DURATION,
          ease: EASE_OUT,
        }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}