import { useReducedMotion } from "motion/react";
import type { TargetAndTransition, Transition } from "motion/react";

/** Spring standard HIG : navigation, HUD, changements d’état rapides. */
export const MOTION_SPRING_STANDARD: Transition = {
  type: "spring",
  stiffness: 400,
  damping: 35,
};

/** Spring doux : apparition d’éléments, retour après pression. */
export const MOTION_SPRING_SOFT: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 30,
};

/** Fondus courts quand « Réduire les animations » est actif (pas de slide). */
export const MOTION_FADE: Transition = {
  duration: 0.22,
  ease: [0.25, 0.1, 0.25, 1],
};

export const MOTION_APPEAR_OFFSET_Y = 8;

/** HUD « Devis créé » affiché sur la feuille avant fermeture. */
export const MOTION_HUD_DEVIS_VISIBLE_MS = 700;
export const MOTION_HUD_DEVIS_FADE_MS = 200;

/** Dessin de la coche SuccessHud (~0,3 s). */
export const MOTION_CHECK_DRAW: Transition = {
  duration: 0.3,
  ease: [0.25, 0.1, 0.25, 1],
};

export const MOTION_ROW_PRESS_BG = "#d1d1d6";
export const MOTION_TAP_OPACITY = 0.6;

export function useMotionPrefs() {
  const reduceMotion = useReducedMotion() ?? false;
  return { reduceMotion };
}

export function motionTransitionStandard(reduceMotion: boolean): Transition {
  return reduceMotion ? MOTION_FADE : MOTION_SPRING_STANDARD;
}

export function motionTransitionSoft(reduceMotion: boolean): Transition {
  return reduceMotion ? MOTION_FADE : MOTION_SPRING_SOFT;
}

/** Écran « dessous » lors d’une nav push interne. */
export function motionPushUnderTarget(
  reduceMotion: boolean,
  pushed: boolean,
): TargetAndTransition {
  if (reduceMotion) {
    return { opacity: pushed ? 0.94 : 1 };
  }
  return {
    x: pushed ? "-30%" : "0%",
    opacity: pushed ? 0.92 : 1,
  };
}

export function motionPushPanelPhase(
  reduceMotion: boolean,
  phase: "initial" | "animate" | "exit",
): TargetAndTransition {
  if (reduceMotion) {
    if (phase === "initial") return { opacity: 0 };
    if (phase === "exit") return { opacity: 0 };
    return { opacity: 1 };
  }
  if (phase === "initial") return { x: "100%" };
  if (phase === "exit") return { x: "100%" };
  return { x: 0 };
}

export function motionAppearEntering(
  reduceMotion: boolean,
  entering: boolean,
): { initial: TargetAndTransition | false; animate: TargetAndTransition } {
  if (!entering) {
    return { initial: false, animate: { opacity: 1, y: 0 } };
  }
  if (reduceMotion) {
    return { initial: { opacity: 0 }, animate: { opacity: 1 } };
  }
  return {
    initial: { opacity: 0, y: MOTION_APPEAR_OFFSET_Y },
    animate: { opacity: 1, y: 0 },
  };
}

/** Insertion de ligne de liste (hauteur + opacité), sans rebond marqué. */
export function motionListRowInsert(
  reduceMotion: boolean,
  entering: boolean,
): {
  initial: TargetAndTransition | false;
  animate: TargetAndTransition;
  transition: Transition;
} {
  if (!entering) {
    return {
      initial: false,
      animate: { opacity: 1, height: "auto" },
      transition: MOTION_SPRING_STANDARD,
    };
  }
  if (reduceMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: MOTION_FADE,
    };
  }
  return {
    initial: { opacity: 0, height: 0 },
    animate: { opacity: 1, height: "auto" },
    transition: {
      type: "spring",
      stiffness: 400,
      damping: 40,
    },
  };
}

export function motionHudEnter(reduceMotion: boolean): TargetAndTransition {
  return reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 };
}

export function motionHudVisible(reduceMotion: boolean): TargetAndTransition {
  return reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1 };
}

export function motionHudExit(reduceMotion: boolean): TargetAndTransition {
  return { opacity: 0 };
}

/** Menu ancré / popover iOS (NouveauDoc lignes). */
export function motionPopoverPhase(
  reduceMotion: boolean,
  phase: "initial" | "animate" | "exit",
): TargetAndTransition {
  if (reduceMotion) {
    if (phase === "initial") return { opacity: 0 };
    if (phase === "exit") return { opacity: 0 };
    return { opacity: 1 };
  }
  if (phase === "initial") return { opacity: 0, scale: 0.95 };
  if (phase === "exit") return { opacity: 0, scale: 0.95 };
  return { opacity: 1, scale: 1 };
}

/** Pile Facturation (Historique / fiches) — seuils alignés sur PushPage. */
export const MOTION_NAV_DISMISS_FRACTION = 0.35;
export const MOTION_NAV_DISMISS_VELOCITY_PX_S = 0.5;
export const MOTION_NAV_GESTURE_SLOP = 8;
export const MOTION_NAV_HORIZONTAL_BIAS = 1.2;
export const MOTION_NAV_VELOCITY_WINDOW_MS = 80;
export const MOTION_NAV_VELOCITY_PROJECTION_MS = 200;

export function motionNavDismissProgress(
  dragPx: number,
  viewportWidth: number,
): number {
  const w = Math.max(1, viewportWidth);
  return Math.min(1, Math.max(0, dragPx / w));
}

export function shouldCompleteNavPop(
  dragPx: number,
  viewportWidth: number,
  velocityPxPerMs: number,
): boolean {
  const width = Math.max(1, viewportWidth);
  const projected = dragPx + velocityPxPerMs * MOTION_NAV_VELOCITY_PROJECTION_MS;
  return (
    dragPx >= width * MOTION_NAV_DISMISS_FRACTION ||
    velocityPxPerMs >= MOTION_NAV_DISMISS_VELOCITY_PX_S ||
    projected >= width * MOTION_NAV_DISMISS_FRACTION
  );
}

export function motionNavUnderFromDrag(
  reduceMotion: boolean,
  dragPx: number,
  viewportWidth: number,
  pushed: boolean,
): TargetAndTransition {
  if (!pushed) {
    return { x: "0%", opacity: 1 };
  }
  const p = motionNavDismissProgress(dragPx, viewportWidth);
  if (reduceMotion) {
    return { opacity: 0.92 + p * 0.08 };
  }
  return {
    x: `${-30 * (1 - p)}%`,
    opacity: 0.92 + p * 0.08,
  };
}

export function motionNavTopFromDrag(
  reduceMotion: boolean,
  dragPx: number,
  viewportWidth: number,
): TargetAndTransition {
  if (reduceMotion) {
    const p = motionNavDismissProgress(dragPx, viewportWidth);
    return { opacity: 1 - p * 0.35 };
  }
  return { x: dragPx };
}