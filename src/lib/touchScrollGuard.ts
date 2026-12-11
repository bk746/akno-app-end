/**
 * Fond noir figé sur iPhone (PWA) : un glissement ne fait défiler QUE ce qui défile vraiment.
 *
 * Règle appliquée à chaque touchmove (écouteur non passif sur document, chemins de l'app) :
 * - champs (input, textarea, select, contenteditable) et cartes (MapKit / MapLibre) : geste natif ;
 * - conteneur réellement défilant dans l'axe du geste (overflow auto/scroll ET contenu qui déborde
 *   de plus d'1 px) qui peut encore défiler dans ce sens : défilement natif ;
 * - en butée : dans une carte blanche (.sheet), on bloque pour que le glisser de la carte prenne le
 *   relais sans à-coup ; ailleurs, on laisse le rebond interne seulement si le conteneur a
 *   overscroll-behavior contain/none (il ne se propage pas au fond) ;
 * - tout le reste (fond noir, titre, bot, compteur, segmented, carte vide, tab bar) : bloqué,
 *   rien ne bouge.
 */

export const TOUCH_PASSTHROUGH_SELECTOR =
  ".ch-map, .maplibregl-map, .leaflet-container, .mk-map-view, [data-touch-passthrough]";

export const FROZEN_BACKDROP_SELECTOR = ".app-pages";

type Axis = "x" | "y";

/** Peut-on encore défiler dans ce sens ? delta = déplacement du doigt (positif = vers le bas / la droite). */
export function canScrollInDirection(
  pos: number,
  size: number,
  client: number,
  fingerDelta: number,
): boolean {
  if (size <= client + 1) return false;
  if (fingerDelta < 0) return pos + client < size - 1;
  if (fingerDelta > 0) return pos > 0;
  return true;
}

function isFormField(el: HTMLElement): boolean {
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function shouldAllowTouchMove(
  target: EventTarget | null,
  dx: number,
  dy: number,
): boolean {
  if (!(target instanceof Element)) return false;
  const axis: Axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
  const delta = axis === "x" ? dx : dy;
  let el: Element | null = target;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el instanceof HTMLElement) {
      if (isFormField(el)) return true;
      if (el.matches(TOUCH_PASSTHROUGH_SELECTOR)) return true;
      // Le corps des onglets (fond noir) ne défile jamais, même si une carte le fait déborder.
      if (el.matches(FROZEN_BACKDROP_SELECTOR)) return false;
      const style = window.getComputedStyle(el);
      const overflow = axis === "x" ? style.overflowX : style.overflowY;
      if (overflow === "auto" || overflow === "scroll") {
        const scrollable =
          axis === "x"
            ? el.scrollWidth > el.clientWidth + 1
            : el.scrollHeight > el.clientHeight + 1;
        if (scrollable) {
          const can =
            axis === "x"
              ? canScrollInDirection(el.scrollLeft, el.scrollWidth, el.clientWidth, delta)
              : canScrollInDirection(el.scrollTop, el.scrollHeight, el.clientHeight, delta);
          if (can) return true;
          // En butée dans la carte blanche : c'est le glisser de la carte qui prend la main.
          if (el.closest(".sheet")) return false;
          const ob = axis === "x" ? style.overscrollBehaviorX : style.overscrollBehaviorY;
          if (ob === "contain" || ob === "none") return true;
        }
      }
    }
    el = el.parentElement;
  }
  return false;
}

/** Installe le garde (une seule fois). Renvoie la fonction de retrait. */
export function installTouchScrollGuard(isActive: () => boolean): () => void {
  let lastX = 0;
  let lastY = 0;
  const onStart = (e: TouchEvent) => {
    const t = e.touches[0];
    if (t) {
      lastX = t.clientX;
      lastY = t.clientY;
    }
  };
  const onMove = (e: TouchEvent) => {
    if (!isActive()) return;
    if (e.touches.length > 1) {
      // Pincement : jamais de zoom de la page (les cartes gèrent le leur en JS).
      if (e.cancelable) e.preventDefault();
      return;
    }
    const t = e.touches[0];
    const dx = t ? t.clientX - lastX : 0;
    const dy = t ? t.clientY - lastY : 0;
    if (t) {
      lastX = t.clientX;
      lastY = t.clientY;
    }
    if (shouldAllowTouchMove(e.target, dx, dy)) return;
    if (e.cancelable) e.preventDefault();
  };
  document.addEventListener("touchstart", onStart, { passive: true, capture: true });
  document.addEventListener("touchmove", onMove, { passive: false });
  return () => {
    document.removeEventListener("touchstart", onStart, { capture: true });
    document.removeEventListener("touchmove", onMove);
  };
}
