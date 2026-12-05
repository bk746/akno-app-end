import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useMemo, type ReactNode } from "react";
import { obPanelVariants } from "./onboardingMotion";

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
  const d = direction >= 0 ? 1 : -1;
  const variants = useMemo(
    () => obPanelVariants(reduceMotion),
    [reduceMotion],
  );

  return (
    <AnimatePresence initial={false} custom={d}>
      <motion.div
        key={screenKey}
        custom={d}
        className="onboarding__content ob-anim-panel"
        variants={variants}
        initial="initial"
        animate="animate"
        exit="exit"
        style={{ willChange: "transform, opacity" }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}