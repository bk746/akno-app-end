/**
 * Défilement de la zone de contenu de la configuration Facturation.
 * On ne fait JAMAIS défiler la fenêtre : seule la zone `.facturation-setup__screen` bouge,
 * du minimum nécessaire pour garder le champ (et sa liste de suggestions) au-dessus du clavier.
 */

export const FACTURATION_SCROLL_SELECTOR = ".facturation-setup__screen";

const MARGIN_TOP = 8;
const MARGIN_BOTTOM = 12;

function pinWindow(): void {
  const vv = window.visualViewport;
  if (window.scrollY !== 0 || (vv && vv.offsetTop !== 0)) {
    window.scrollTo(0, 0);
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

/** Garde visible la zone qui va du haut de `topEl` au bas de `bottomEl`. */
export function revealInScroll(topEl: Element, bottomEl: Element = topEl): void {
  pinWindow();
  const scrollEl = topEl.closest<HTMLElement>(FACTURATION_SCROLL_SELECTOR);
  if (!scrollEl) return;

  const vv = window.visualViewport;
  const scrollRect = scrollEl.getBoundingClientRect();
  const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const clipTop = scrollRect.top + MARGIN_TOP;
  const clipBottom = Math.min(scrollRect.bottom, visibleBottom) - MARGIN_BOTTOM;
  const top = topEl.getBoundingClientRect().top;
  const bottom = bottomEl.getBoundingClientRect().bottom;

  let delta = 0;
  if (top < clipTop) {
    delta = top - clipTop;
  } else if (bottom > clipBottom) {
    // On descend du minimum, sans jamais pousser le haut du champ hors de la zone.
    delta = Math.min(bottom - clipBottom, top - clipTop);
  }
  if (Math.abs(delta) >= 1) {
    scrollEl.scrollTop += delta;
  }
  pinWindow();
}

/** Champ actif : la ligne du champ, plus sa liste de suggestions si elle est affichée. */
export function revealField(field: HTMLElement): void {
  const row = field.closest(".facturation-setup__row, .ui-menu-row") ?? field;
  let bottom: Element = row;
  if (field instanceof HTMLTextAreaElement) {
    bottom = field.closest(".facturation-setup__section") ?? row;
  } else {
    const next = row.nextElementSibling;
    if (next?.classList.contains("facturation-setup__suggest")) bottom = next;
  }
  revealInScroll(row, bottom);
}

/** Premier champ en erreur de l'écran affiché : défilement de la zone de contenu uniquement. */
export function revealFirstFacturationError(): void {
  const screens = document.querySelectorAll<HTMLElement>(FACTURATION_SCROLL_SELECTOR);
  const screen = screens[screens.length - 1];
  if (!screen) return;
  const marked =
    screen.querySelector<HTMLElement>('[aria-invalid="true"]') ??
    screen.querySelector<HTMLElement>(".ui-textfield__error") ??
    screen.querySelector<HTMLElement>(".ui-menu-row--error");
  if (!marked) return;
  const row = marked.closest(".facturation-setup__row, .ui-menu-row") ?? marked;
  const section = marked.closest(".facturation-setup__section");
  revealInScroll(row, section ?? row);
}
