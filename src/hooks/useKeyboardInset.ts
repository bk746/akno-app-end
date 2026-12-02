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

export function scrollFieldInNouveauDocContainer(field: HTMLElement): void {
  pinWindowScroll();
  const scrollEl = field.closest(`.${NOUVEAU_DOC_KEYBOARD_SCROLL}`);
  if (!(scrollEl instanceof HTMLElement)) return;

  const vv = window.visualViewport;
  const visibleTop = vv?.offsetTop ?? 0;
  const visibleBottom = visibleTop + (vv?.height ?? window.innerHeight);
  const fieldRect = field.getBoundingClientRect();
  const scrollRect = scrollEl.getBoundingClientRect();

  const clipTop = Math.max(scrollRect.top, visibleTop);
  const clipBottom = Math.min(scrollRect.bottom, visibleBottom);

  const overflowBottom = fieldRect.bottom - clipBottom;
  if (overflowBottom > 0) {
    scrollEl.scrollTop += overflowBottom;
  } else {
    const overflowTop = clipTop - fieldRect.top;
    if (overflowTop > 0) {
      scrollEl.scrollTop -= overflowTop;
    }
  }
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
  const onViewportChange = () => {
    pinWindowScroll();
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