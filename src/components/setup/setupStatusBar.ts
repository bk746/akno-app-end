import { setTopColor } from "../../lib/statusBarColor";

const FLOW_TOP = "#f2f2f7";
const GATE_TOP = "#ffffff";
const APP_TAB_TOP = "#000000";

/** Barre d'état sombre sur fond clair pendant l'écran d'entrée (fond blanc pur). */
export function applySetupGateStatusBar(): void {
  setTopColor(GATE_TOP);
}

/** Barre d'état sombre pendant un parcours plein écran (fond groupé iOS). */
export function applySetupFlowStatusBar(): void {
  setTopColor(FLOW_TOP);
}

/** Retour au chrome sombre des onglets Akno après configuration. */
export function restoreTabStatusBar(): void {
  setTopColor(APP_TAB_TOP);
}