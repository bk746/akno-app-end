import {
  createContext,
  useContext,
  useEffect,
  useState,
  type CSSProperties,
  type FocusEvent,
} from "react";

export const NOUVEAU_DOC_KEYBOARD_SCROLL =
  "nouveau-doc__keyboard-scroll";

export const NouveauDocKeyboardHeightContext = createContext(0);

export function useNouveauDocKeyboardHeight(): number {
  return useContext(NouveauDocKeyboardHeightContext);
}

export function pinWindowScroll(): void {
  const offsetTop = window.visualViewport?.offsetTop ?? 0;
  if (window.scrollY !== 0 || offsetTop !== 0) {
    window.scrollTo(0, 0);
  }
}

export function measureKeyboardHeight(): number {
  const vv = window.visualViewport;
  if (!vv) return 0;
  return Math.max(
    0,
    Math.round(window.innerHeight - vv.height - vv.offsetTop),
  );
}

/** Verrouillage du document + hauteur clavier tant que la feuille NouveauDoc est ouverte. */
export function useKeyboardInset(enabled: boolean): number {
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (!enabled) return;

    const html = document.documentElement;
    const body = document.body;
    const overflowSnap = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverscroll: body.style.overscrollBehavior,
    };

    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overscrollBehavior = "none";

    const sync = () => {
      pinWindowScroll();
      setKeyboardHeight(measureKeyboardHeight());
    };

    sync();
    window.addEventListener("scroll", sync, { passive: true });
    const vv = window.visualViewport;
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);

    return () => {
      window.removeEventListener("scroll", sync);
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      html.style.overflow = overflowSnap.htmlOverflow;
      body.style.overflow = overflowSnap.bodyOverflow;
      html.style.overscrollBehavior = overflowSnap.htmlOverscroll;
      body.style.overscrollBehavior = overflowSnap.bodyOverscroll;
      setKeyboardHeight(0);
    };
  }, [enabled]);

  return keyboardHeight;
}

export function nouveauDocKeyboardScrollStyle(
  keyboardHeight: number,
): CSSProperties {
  return {
    paddingBottom: keyboardHeight + 16,
    transition: "none",
  };
}

const SCROLL_EDGE_GAP = 8;
/** Dernière hauteur de clavier vue : un champ ne peut pas se cacher « tout seul » entre deux frappes. */
let lastKeyboardHeight = 0;

const prefersReducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function scrollContentTo(scrollEl: HTMLElement, top: number) {
  const max = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
  const next = Math.max(0, Math.min(max, top));
  if (Math.abs(next - scrollEl.scrollTop) < 1) return;
  if (typeof scrollEl.scrollTo === "function" && !prefersReducedMotion()) {
    scrollEl.scrollTo({ top: next, behavior: "smooth" });
  } else {
    scrollEl.scrollTop = next;
  }
}

/**
 * Garde visible le champ actif (jamais caché sous l'en-tête ni derrière le clavier), en ne faisant défiler
 * que le contenu de la feuille, en douceur, et seulement si c'est nécessaire.
 * `companion` (ex. « Total HT / TTC » de la ligne) est rendu visible avec le champ actif si les deux tiennent ;
 * sinon c'est le champ actif qui gagne.
 */
export function scrollFieldInNouveauDocContainer(
  field: HTMLElement,
  opts?: { companion?: HTMLElement | null },
): void {
  pinWindowScroll();
  const scrollEl = field.closest(`.${NOUVEAU_DOC_KEYBOARD_SCROLL}`);
  if (!(scrollEl instanceof HTMLElement)) return;

  // Le champ qui a le focus passe avant tout autre élément (ex. le total) passé en argument.
  const active = document.activeElement;
  const focusEl =
    active instanceof HTMLElement &&
    active !== field &&
    scrollEl.contains(active) &&
    (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)
      ? active
      : field;

  const vv = window.visualViewport;
  const visibleTop = vv?.offsetTop ?? 0;
  const visibleBottom = visibleTop + (vv?.height ?? window.innerHeight);
  const scrollRect = scrollEl.getBoundingClientRect();
  const clipTop = Math.max(scrollRect.top, visibleTop) + SCROLL_EDGE_GAP;
  const clipBottom = Math.min(scrollRect.bottom, visibleBottom) - SCROLL_EDGE_GAP;
  const viewH = clipBottom - clipTop;
  if (viewH <= 0) return;

  const f = focusEl.getBoundingClientRect();
  // delta > 0 : on descend dans le contenu (le contenu monte).
  let delta = 0;
  if (f.height >= viewH || f.top < clipTop) {
    // Champ plus haut que la zone visible, ou caché sous l'en-tête : son haut juste sous l'en-tête.
    delta = f.top - clipTop;
  } else if (f.bottom > clipBottom) {
    delta = f.bottom - clipBottom;
  }

  const companion =
    opts?.companion && scrollEl.contains(opts.companion) && opts.companion !== focusEl
      ? opts.companion
      : opts?.companion === null
        ? null
        : scrollEl.querySelector<HTMLElement>("[data-keyboard-companion]");
  if (companion && companion !== focusEl) {
    const c = companion.getBoundingClientRect();
    const fTop = f.top - delta;
    const cTop = c.top - delta;
    const spanTop = Math.min(fTop, cTop);
    const spanBottom = Math.max(f.bottom - delta, c.bottom - delta);
    if (spanBottom - spanTop <= viewH) {
      const cBottom = c.bottom - delta;
      if (cBottom > clipBottom) {
        const extra = cBottom - clipBottom;
        if (fTop - extra >= clipTop) delta += extra;
      } else if (cTop < clipTop) {
        const extra = clipTop - cTop;
        if (f.bottom - delta + extra <= clipBottom) delta -= extra;
      }
    }
  }

  if (Math.abs(delta) >= 1) scrollContentTo(scrollEl, scrollEl.scrollTop + delta);
  pinWindowScroll();
}

function alignFieldInContainer(field: HTMLElement) {
  pinWindowScroll();
  scrollFieldInNouveauDocContainer(field);
  requestAnimationFrame(() => scrollFieldInNouveauDocContainer(field));
  window.setTimeout(() => scrollFieldInNouveauDocContainer(field), 50);
  window.setTimeout(() => scrollFieldInNouveauDocContainer(field), 150);
}

export function onNouveauDocFieldFocusCapture(
  event: FocusEvent<HTMLElement>,
): void {
  const target = event.target;
  if (
    !(target instanceof HTMLInputElement) &&
    !(target instanceof HTMLTextAreaElement)
  ) {
    return;
  }
  alignFieldInContainer(target);

  const vv = window.visualViewport;
  lastKeyboardHeight = measureKeyboardHeight();
  const onViewportChange = () => {
    pinWindowScroll();
    // Pendant la frappe, iOS fait parfois défiler la vue visible pour suivre le curseur : on ne touche
    // au contenu que si le clavier lui-même change de hauteur (ouverture, fermeture, changement de clavier).
    const h = measureKeyboardHeight();
    if (Math.abs(h - lastKeyboardHeight) < 2) return;
    lastKeyboardHeight = h;
    scrollFieldInNouveauDocContainer(target);
  };
  vv?.addEventListener("resize", onViewportChange);
  vv?.addEventListener("scroll", onViewportChange);

  target.addEventListener(
    "blur",
    () => {
      vv?.removeEventListener("resize", onViewportChange);
      vv?.removeEventListener("scroll", onViewportChange);
    },
    { once: true },
  );
}

export const NOUVEAU_DOC_FOCUS_DELAY_MS = 360;