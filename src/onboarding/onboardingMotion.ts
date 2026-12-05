import type { Transition, Variants } from "motion/react";

export const OB_SPRING_ENTER: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 30,
};

export const OB_EXIT_TRANSITION: Transition = {
  duration: 0.18,
  ease: "easeIn",
};

export const OB_REDUCED_FADE: Transition = {
  duration: 0.15,
  ease: "easeOut",
};

export const OB_STAGGER_MS = 0.05;

export function obPanelExit(d: number, reduceMotion: boolean) {
  if (reduceMotion) {
    return { opacity: 0, transition: OB_REDUCED_FADE };
  }
  return {
    opacity: 0,
    y: d >= 0 ? -8 : 8,
    scale: 0.98,
    transition: OB_EXIT_TRANSITION,
  };
}

export function obPanelInitial(d: number, reduceMotion: boolean) {
  if (reduceMotion) {
    return { opacity: 0 };
  }
  return { opacity: 0, y: d >= 0 ? 12 : -12 };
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
    hidden: { opacity: 0, y: d >= 0 ? 12 : -12 },
    show: {
      opacity: 1,
      y: 0,
      transition: { ...OB_SPRING_ENTER, delay },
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