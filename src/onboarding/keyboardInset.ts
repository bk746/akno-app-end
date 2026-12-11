/**
 * AD-53 · Clavier iOS pendant l'onboarding.
 *
 * Avant : le pied (« Continuer ») était seulement translaté vers le haut de la hauteur du clavier
 * (transform translate3d(0, -inset, 0)). La zone des champs, elle, ne rétrécissait pas : dès que
 * titre + champs + pied dépassaient la place laissée par le clavier, le bouton remontait PAR-DESSUS
 * les champs (entre le titre et les champs, sur « Nom », sur le SIRET).
 *
 * Maintenant : la partie de l'écran réellement cachée par le clavier est mesurée (bas du conteneur
 * moins bas de la zone visible), appliquée en marge basse de la colonne ; le pied se pose au-dessus du
 * clavier, la zone des champs rétrécit et défile, et le champ actif est ramené dans la zone visible.
 */

/** En dessous, ce n'est pas un clavier (écarts d'arrondi, barre d'outils Safari). */
export const KEYBOARD_MIN_INSET = 60;
/** Place minimale gardée pour l'en-tête + au moins un champ. */
export const KEYBOARD_MIN_VISIBLE = 160;

export function computeKeyboardInset(
  hostBottom: number,
  hostHeight: number,
  vvOffsetTop: number,
  vvHeight: number,
): number {
  const hidden = Math.round(hostBottom - (vvOffsetTop + vvHeight));
  if (!Number.isFinite(hidden) || hidden < KEYBOARD_MIN_INSET) return 0;
  return Math.max(0, Math.min(hidden, hostHeight - KEYBOARD_MIN_VISIBLE));
}

/** Défilement à appliquer à la zone défilante pour que le champ soit entièrement visible (marge 12 px). */
export function scrollDeltaToReveal(
  fieldTop: number,
  fieldBottom: number,
  areaTop: number,
  areaBottom: number,
  margin = 12,
): number {
  if (fieldBottom > areaBottom - margin) {
    const down = fieldBottom - (areaBottom - margin);
    // Ne jamais faire sortir le haut du champ par le haut.
    return Math.min(down, Math.max(0, fieldTop - (areaTop + margin)));
  }
  if (fieldTop < areaTop + margin) return fieldTop - (areaTop + margin);
  return 0;
}

/** Ramène le champ actif dans la zone défilante de l'écran (sans faire défiler le document). */
export function revealFocusedField(root: ParentNode = document): void {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  if (!root.contains(el)) return;
  const area = el.closest<HTMLElement>(".ob-screen__main, .ob-scroll-region");
  if (!area) return;
  const f = el.getBoundingClientRect();
  const a = area.getBoundingClientRect();
  const delta = scrollDeltaToReveal(f.top, f.bottom, a.top, a.bottom);
  if (delta !== 0) area.scrollTop += delta;
}
