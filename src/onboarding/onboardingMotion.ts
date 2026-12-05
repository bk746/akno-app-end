import type { Transition, Variants } from "motion/react";

export const OB_NAV_SPRING: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 38,
};

export const OB_IOS_NAV_SPRING: Transition = {
  type: "spring",
  visualDuration: 0.45,
  bounce: 0,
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

export const OB_REDUCED_NAV_FADE: Transition = {
  duration: 0.2,
  ease: "easeOut",
};

export const OB_PROGRESS_TRANSITION: Transition = {
  type: "spring",
  visualDuration: 0.45,
  bounce: 0,
};

export const OB_STAGGER_MS = 0;

function navTransition(reduceMotion: boolean): Transition {
  return reduceMotion ? OB_REDUCED_NAV_FADE : OB_IOS_NAV_SPRING;
}

/** Panneau (transform uniquement, contenu toujours opaque). */
export function obPanelShellVariants(reduceMotion: boolean): Variants {
  if (reduceMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: OB_REDUCED_NAV_FADE },
      exit: { opacity: 0, transition: OB_REDUCED_NAV_FADE },
    };
  }
  return {
    initial: (d: number) => ({
      x: d >= 0 ? "100%" : "-30%",
      zIndex: d >= 0 ? 2 : 0,
    }),
    animate: {
      x: 0,
      zIndex: 1,
      transition: navTransition(false),
    },
    exit: (d: number) => ({
      x: d >= 0 ? "-30%" : "100%",
      zIndex: d >= 0 ? 0 : 2,
      transition: navTransition(false),
    }),
  };
}

/** Assombrissement du panneau qui recule (opacity overlay, pas le contenu). */
export function obPanelOverlayVariants(reduceMotion: boolean): Variants {
  if (reduceMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 0 },
      exit: { opacity: 0 },
    };
  }
  return {
    initial: (d: number) => ({
      opacity: d >= 0 ? 0 : 0.4,
    }),
    animate: {
      opacity: 0,
      transition: navTransition(false),
    },
    exit: (d: number) => ({
      opacity: d >= 0 ? 0.4 : 0,
      transition: navTransition(false),
    }),
  };
}

/** Ombre sur le bord gauche du panneau entrant (avancer). */
export function obPanelEdgeShadowVariants(reduceMotion: boolean): Variants {
  if (reduceMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 0 },
      exit: { opacity: 0 },
    };
  }
  return {
    initial: (d: number) => ({
      opacity: d >= 0 ? 1 : 0,
    }),
    animate: {
      opacity: 0,
      transition: navTransition(false),
    },
    exit: { opacity: 0 },
  };
}

/** @deprecated Panneau unique — utiliser obPanelShellVariants. */
export function obPanelVariants(reduceMotion: boolean): Variants {
  return obPanelShellVariants(reduceMotion);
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