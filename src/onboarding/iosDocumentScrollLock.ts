let lockInstallCount = 0;
let removeListeners: (() => void) | null = null;

function resetDocumentScroll(): void {
  if (window.scrollY !== 0) {
    window.scrollTo(0, 0);
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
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
  lockInstallCount += 1;
  if (lockInstallCount === 1) {
    const onFocusIn = (event: FocusEvent) => {
      if (!isFormField(event.target)) return;
      resetDocumentScrollRaf();
    };

    const onVisualViewportChange = () => {
      resetDocumentScrollRaf();
    };

    const onWindowScroll = () => {
      resetDocumentScrollRaf();
    };

    document.addEventListener("focusin", onFocusIn, true);
    window.addEventListener("scroll", onWindowScroll, { passive: true });
    window.visualViewport?.addEventListener("scroll", onVisualViewportChange);
    window.visualViewport?.addEventListener("resize", onVisualViewportChange);

    resetDocumentScrollRaf();

    removeListeners = () => {
      document.removeEventListener("focusin", onFocusIn, true);
      window.removeEventListener("scroll", onWindowScroll);
      window.visualViewport?.removeEventListener("scroll", onVisualViewportChange);
      window.visualViewport?.removeEventListener(
        "resize",
        onVisualViewportChange,
      );
      removeListeners = null;
    };
  }

  return () => {
    lockInstallCount = Math.max(0, lockInstallCount - 1);
    if (lockInstallCount === 0) {
      removeListeners?.();
    }
  };
}