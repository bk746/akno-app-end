function resetDocumentScroll(): void {
  if (window.scrollY !== 0) {
    window.scrollTo(0, 0);
  }
  const vv = window.visualViewport;
  if (vv && vv.offsetTop !== 0) {
    window.scrollTo(0, 0);
  }
}

function resetDocumentScrollRaf(): void {
  resetDocumentScroll();
  requestAnimationFrame(resetDocumentScroll);
}

function isFormField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** Annule le scroll document iOS (clavier) pendant l’onboarding. */
export function installIosDocumentScrollLock(): () => void {
  const onFocusIn = (event: FocusEvent) => {
    if (!isFormField(event.target)) return;
    resetDocumentScrollRaf();
  };

  const onVisualViewportChange = () => {
    resetDocumentScrollRaf();
  };

  document.addEventListener("focusin", onFocusIn, true);
  window.visualViewport?.addEventListener("scroll", onVisualViewportChange);
  window.visualViewport?.addEventListener("resize", onVisualViewportChange);

  resetDocumentScrollRaf();

  return () => {
    document.removeEventListener("focusin", onFocusIn, true);
    window.visualViewport?.removeEventListener("scroll", onVisualViewportChange);
    window.visualViewport?.removeEventListener(
      "resize",
      onVisualViewportChange,
    );
  };
}