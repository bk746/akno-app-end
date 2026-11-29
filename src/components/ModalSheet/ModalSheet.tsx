import {
  useCallback,
  useEffect,
  useRef,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import "./ModalSheet.css";

const OPEN_MS = 500;
const CLOSE_MS = 400;
const EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
const BACKDROP_SCALE = 0.92;
const BACKDROP_RADIUS = 12;
const OVERLAY_OPACITY = 0.4;
const DISMISS_FRACTION = 0.25;
const VELOCITY_WINDOW_MS = 80;
const VELOCITY_PROJECTION_MS = 200;
const FAST_VELOCITY = 0.8;
const SHEET_TOP_INSET = 20;
const RECESS_BG = "#1C1C1E";

type ModalSheetProps = {
  backdropRef: RefObject<HTMLElement | null>;
  onClosed: () => void;
};

function readSafeAreaInsetTop(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return top;
}

export function ModalSheet({ backdropRef, onClosed }: ModalSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLButtonElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);
  const sheetHeightRef = useRef(0);
  const safeTopRef = useRef(0);
  const rootBgRef = useRef("");
  const translateYRef = useRef(0);
  const closingRef = useRef(false);
  const finishedRef = useRef(false);
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startY: 0,
    startTranslate: 0,
    samples: [] as { y: number; t: number }[],
  });

  const measureSheetHeight = useCallback(() => {
    const safeTop = readSafeAreaInsetTop();
    safeTopRef.current = safeTop;
    sheetHeightRef.current =
      window.innerHeight - (safeTop + SHEET_TOP_INSET);
  }, []);

  const applyRootRecess = useCallback(
    (progress: number) => {
      const root = backdropRef.current;
      if (!root) return;

      const recessY = (safeTopRef.current - 4) * (1 - progress);
      const scale = BACKDROP_SCALE + (1 - BACKDROP_SCALE) * progress;
      const radius = BACKDROP_RADIUS * (1 - progress);
      root.style.transformOrigin = "top center";
      root.style.transform = `translateY(${recessY}px) scale(${scale})`;
      root.style.borderRadius = `${radius}px`;
      root.style.backgroundColor =
        progress >= 1 ? rootBgRef.current : RECESS_BG;
    },
    [backdropRef],
  );

  const applyPresentedStyles = useCallback(
    (progress: number) => {
      const sheet = sheetRef.current;
      const overlay = overlayRef.current;
      if (!sheet || !overlay) return;

      const y = progress * sheetHeightRef.current;
      translateYRef.current = y;
      sheet.style.transform = `translate3d(0, ${y}px, 0)`;
      applyRootRecess(progress);
      overlay.style.opacity = String(OVERLAY_OPACITY * (1 - progress));
    },
    [applyRootRecess],
  );

  const clearMotion = useCallback(
    (target: "open" | "closed") => {
      const sheet = sheetRef.current;
      const overlay = overlayRef.current;
      const root = backdropRef.current;
      if (!sheet || !overlay || !root) return;

      const duration = target === "open" ? OPEN_MS : CLOSE_MS;
      const ease = EASING;
      sheet.style.transition = `transform ${duration}ms ${ease}`;
      root.style.transition = `transform ${duration}ms ${ease}, border-radius ${duration}ms ${ease}, background-color ${duration}ms ${ease}`;
      overlay.style.transition = `opacity ${duration}ms ${ease}`;

      if (target === "open") {
        sheet.style.transform = "translate3d(0, 0, 0)";
        applyRootRecess(0);
        overlay.style.opacity = String(OVERLAY_OPACITY);
        translateYRef.current = 0;
      } else {
        sheet.style.transform = "translate3d(0, 100%, 0)";
        applyRootRecess(1);
        root.style.borderRadius = "0px";
        overlay.style.opacity = "0";
        translateYRef.current = sheetHeightRef.current;
      }
    },
    [applyRootRecess, backdropRef],
  );

  const prepareRootForRecess = useCallback(() => {
    const root = backdropRef.current;
    if (!root) return;
    rootBgRef.current = getComputedStyle(root).backgroundColor;
    root.style.transformOrigin = "top center";
    root.style.overflow = "hidden";
    root.style.border = "none";
    root.style.outline = "none";
    root.style.boxShadow = "none";
  }, [backdropRef]);

  const cleanupBackdrop = useCallback(() => {
    const root = backdropRef.current;
    if (!root) return;
    root.style.transform = "";
    root.style.borderRadius = "";
    root.style.overflow = "";
    root.style.transition = "";
    root.style.transformOrigin = "";
    root.style.border = "";
    root.style.outline = "";
    root.style.boxShadow = "";
    root.style.backgroundColor = rootBgRef.current || "";
    document.documentElement.classList.remove("modal-sheet-open");
  }, [backdropRef]);

  const finishClose = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    cleanupBackdrop();
    onClosed();
  }, [cleanupBackdrop, onClosed]);

  const startClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragRef.current.active = false;
    clearMotion("closed");
  }, [clearMotion]);

  const snapOpen = useCallback(() => {
    clearMotion("open");
    translateYRef.current = 0;
  }, [clearMotion]);

  const beginDrag = useCallback(
    (e: PointerEvent) => {
      const sheet = sheetRef.current;
      if (!sheet || closingRef.current) return;
      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        startY: e.clientY,
        startTranslate: translateYRef.current,
        samples: [{ y: e.clientY, t: performance.now() }],
      };
      sheet.style.transition = "none";
      backdropRef.current?.style.setProperty("transition", "none");
      overlayRef.current?.style.setProperty("transition", "none");
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    },
    [backdropRef],
  );

  const moveDrag = useCallback(
    (clientY: number) => {
      const drag = dragRef.current;
      const dy = Math.max(0, clientY - drag.startY + drag.startTranslate);
      const progress = Math.min(
        1,
        dy / Math.max(sheetHeightRef.current, 1),
      );
      applyPresentedStyles(progress);

      const now = performance.now();
      drag.samples = drag.samples
        .filter((s) => now - s.t < VELOCITY_WINDOW_MS * 2)
        .concat({ y: clientY, t: now });
    },
    [applyPresentedStyles],
  );

  const endDrag = useCallback(() => {
    const drag = dragRef.current;
    if (!drag.active) return;
    drag.active = false;

    const y = translateYRef.current;
    const height = sheetHeightRef.current;
    const now = performance.now();
    const recent = drag.samples.filter((s) => now - s.t <= VELOCITY_WINDOW_MS);
    let velocity = 0;
    if (recent.length >= 2) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const dt = last.t - first.t;
      if (dt > 0) velocity = (last.y - first.y) / dt;
    }

    const projected = y + velocity * VELOCITY_PROJECTION_MS;
    const shouldDismiss =
      y >= height * DISMISS_FRACTION ||
      velocity >= FAST_VELOCITY ||
      projected >= height * DISMISS_FRACTION;

    if (shouldDismiss) {
      startClose();
    } else {
      snapOpen();
    }
  }, [snapOpen, startClose]);

  useEffect(() => {
    measureSheetHeight();
    const root = backdropRef.current;
    const sheet = sheetRef.current;
    const overlay = overlayRef.current;
    if (!root || !sheet || !overlay) return;

    prepareRootForRecess();
    document.documentElement.classList.add("modal-sheet-open");

    sheet.style.transition = "none";
    sheet.style.transform = "translate3d(0, 100%, 0)";
    root.style.transition = "none";
    root.style.transform = "translateY(0px) scale(1)";
    root.style.borderRadius = "0px";
    root.style.backgroundColor = rootBgRef.current;
    overlay.style.transition = "none";
    overlay.style.opacity = "0";

    void sheet.offsetHeight;
    portalRef.current?.classList.add("modal-sheet-portal--active");

    requestAnimationFrame(() => {
      clearMotion("open");
    });

    const onSheetTransitionEnd = (e: TransitionEvent) => {
      if (e.target !== sheet) return;
      if (e.propertyName !== "transform") return;
      if (closingRef.current) {
        finishClose();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest(".modal-sheet-close")) return;
      if (e.pointerId !== dragRef.current.pointerId && dragRef.current.active)
        return;
      beginDrag(e);
    };

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      e.preventDefault();
      moveDrag(e.clientY);
    };

    const onPointerUp = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      try {
        sheet.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      endDrag();
    };

    sheet.addEventListener("pointerdown", onPointerDown);
    sheet.addEventListener("pointermove", onPointerMove, { passive: false });
    sheet.addEventListener("pointerup", onPointerUp);
    sheet.addEventListener("pointercancel", onPointerUp);
    sheet.addEventListener("transitionend", onSheetTransitionEnd);
    window.addEventListener("resize", measureSheetHeight);

    return () => {
      sheet.removeEventListener("pointerdown", onPointerDown);
      sheet.removeEventListener("pointermove", onPointerMove);
      sheet.removeEventListener("pointerup", onPointerUp);
      sheet.removeEventListener("pointercancel", onPointerUp);
      sheet.removeEventListener("transitionend", onSheetTransitionEnd);
      window.removeEventListener("resize", measureSheetHeight);
      cleanupBackdrop();
    };
  }, [
    backdropRef,
    beginDrag,
    cleanupBackdrop,
    clearMotion,
    endDrag,
    finishClose,
    measureSheetHeight,
    moveDrag,
    prepareRootForRecess,
  ]);

  return createPortal(
    <div ref={portalRef} className="modal-sheet-portal">
      <button
        ref={overlayRef}
        type="button"
        className="modal-sheet-overlay"
        aria-label="Fermer"
        onClick={startClose}
      />
      <div ref={sheetRef} className="modal-sheet" role="dialog" aria-modal>
        <div className="modal-sheet-grabber">
          <div className="modal-sheet-handle" />
        </div>
        <header className="modal-sheet-header">
          <h2 className="modal-sheet-title">Keryan</h2>
          <button
            type="button"
            className="modal-sheet-close"
            aria-label="Fermer"
            onClick={startClose}
          >
            <svg viewBox="0 0 14 14" fill="none" aria-hidden>
              <path
                d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>
        <div className="modal-sheet-content" />
      </div>
    </div>,
    document.body,
  );
}