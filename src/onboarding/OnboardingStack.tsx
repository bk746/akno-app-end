import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

const SPRING = { type: "spring" as const, stiffness: 400, damping: 40, mass: 1 };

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
    <AnimatePresence initial={false} custom={direction} mode="popLayout">
      <motion.div
        key={screenKey}
        className="onboarding__content ob-anim-panel"
        custom={direction}
        variants={
          reduceMotion
            ? {
                enter: { opacity: 0 },
                center: { opacity: 1 },
                exit: { opacity: 0 },
              }
            : {
                enter: (d: number) => ({
                  x: d >= 0 ? "100%" : "-30%",
                  opacity: 1,
                }),
                center: { x: "0%", opacity: 1 },
                exit: (d: number) => ({
                  x: d >= 0 ? "-30%" : "100%",
                  opacity: d >= 0 ? 0.5 : 1,
                }),
              }
        }
        initial="enter"
        animate="center"
        exit="exit"
        transition={
          reduceMotion ? { duration: 0.15, ease: "easeOut" } : SPRING
        }
        style={{ willChange: reduceMotion ? undefined : "transform, opacity" }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}