import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import {
  OB_REDUCED_FADE,
  OB_SPRING_ENTER,
  obPanelExit,
  obPanelInitial,
} from "./onboardingMotion";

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
    <AnimatePresence initial={false} custom={d} mode="wait">
      <motion.div
        key={screenKey}
        className="onboarding__content ob-anim-panel"
        custom={d}
        initial={obPanelInitial(d, reduceMotion)}
        animate={
          reduceMotion
            ? { opacity: 1, transition: OB_REDUCED_FADE }
            : { opacity: 1, y: 0, scale: 1, transition: OB_SPRING_ENTER }
        }
        exit={obPanelExit(d, reduceMotion)}
        style={{ willChange: "transform, opacity" }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}