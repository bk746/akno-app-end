import type { Transition, Variants } from "motion/react";

export const OB_NAV_SPRING: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 38,
};

export const OB_SPRING_ENTER: Transition = OB_NAV_SPRING;

export const OB_EXIT_TRANSITION: Transition = {
  duration: 0.18,
  ease: "easeIn",
};

export const OB_REDUCED_FADE: Transition = {
  duration: 0.15,
  ease: "easeOut",
};

export const OB_PROGRESS_TRANSITION: Transition = {
  duration: 0.3,
  ease: "easeInOut",
};

export const OB_STAGGER_MS = 0;

/** Variants panneau : `custom` = direction (1 avancer, −1 reculer), propagée par AnimatePresence à la sortie. */
export function obPanelVariants(reduceMotion: boolean): Variants {
  return {
    initial: (d: number) => {
      if (reduceMotion) {
        return { opacity: 0, zIndex: 0 };
      }
      if (d >= 0) {
        return { opacity: 1, x: "100%", zIndex: 1 };
      }
      return { opacity: 0.6, x: "-25%", zIndex: 0 };
    },
    animate: {
      opacity: 1,
      x: 0,
      zIndex: 1,
      transition: reduceMotion ? OB_REDUCED_FADE : OB_NAV_SPRING,
    },
    exit: (d: number) => {
      if (reduceMotion) {
        return { opacity: 0, transition: OB_REDUCED_FADE };
      }
      if (d >= 0) {
        return {
          opacity: 0,
          x: "-25%",
          zIndex: 0,
          transition: OB_NAV_SPRING,
        };
      }
      return {
        opacity: 1,
        x: "100%",
        zIndex: 2,
        transition: OB_NAV_SPRING,
      };
    },
  };
}

export function obItemVariants(
  index: number,
  d: number,
  reduceMotion: boolean,
): Variants {
  const delay = index * OB_STAGGER_MS;
  if (reduceMotion) {
    return {
      hidden: { opacity: 0 },
      show: { opacity: 1, transition: { ...OB_REDUCED_FADE, delay } },
    };
  }
  return {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: { duration: 0.01, delay },
    },
  };
}

export function lightHaptic() {
  try {
    navigator.vibrate?.(8);
  } catch {
    /* ignore */
  }
}