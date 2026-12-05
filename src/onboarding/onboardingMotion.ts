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

export function obPanelExit(d: number, reduceMotion: boolean) {
  if (reduceMotion) {
    return { opacity: 0, transition: OB_REDUCED_FADE };
  }
  return {
    opacity: 0,
    x: d >= 0 ? "-25%" : "100%",
    transition: OB_NAV_SPRING,
  };
}

export function obPanelInitial(d: number, reduceMotion: boolean) {
  if (reduceMotion) {
    return { opacity: 0 };
  }
  return {
    opacity: d >= 0 ? 1 : 0.92,
    x: d >= 0 ? "100%" : "-25%",
  };
}

export function obPanelAnimate(reduceMotion: boolean) {
  if (reduceMotion) {
    return { opacity: 1, transition: OB_REDUCED_FADE };
  }
  return {
    opacity: 1,
    x: 0,
    transition: OB_NAV_SPRING,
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