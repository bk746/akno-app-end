import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { obPanelAnimate, obPanelExit, obPanelInitial } from "./onboardingMotion";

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

  return (
    <AnimatePresence initial={false} custom={d}>
      <motion.div
        key={screenKey}
        className="onboarding__content ob-anim-panel"
        initial={obPanelInitial(d, reduceMotion)}
        animate={obPanelAnimate(reduceMotion)}
        exit={obPanelExit(d, reduceMotion)}
        style={{ willChange: "transform, opacity" }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}