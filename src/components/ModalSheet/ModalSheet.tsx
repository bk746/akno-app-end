import {
  useCallback,
  useEffect,
  useRef,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import "./ModalSheet.css";

const OPEN_MS = 500;
const OPEN_SPRING_MS = 600;
const OPEN_FALLBACK_MS = 500;
const CLOSE_MS = 400;
const EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
const SPRING_DAMPING = 0.86;
const SPRING_RESPONSE_S = 0.5;
const SPRING_OVERSHOOT_PX = 3;
const SPRING_TRAVEL_PX = 700;

function buildOpenSpringLinearEasing(): string {
  const steps = 40;
  const duration = OPEN_SPRING_MS / 1000;
  const maxY = 1 + SPRING_OVERSHOOT_PX / SPRING_TRAVEL_PX;
  const omega0 = (2 * Math.PI) / SPRING_RESPONSE_S;
  const wd = omega0 * Math.sqrt(1 - SPRING_DAMPING * SPRING_DAMPING);
  const dampScale = (SPRING_DAMPING * omega0) / wd;

  const parts: string[] = ["0"];
  for (let i = 1; i < steps; i++) {
    const u = i / steps;
    const t = u * duration;
    const envelope = Math.exp(-SPRING_DAMPING * omega0 * t);
    let y =
      1 -
      envelope * (Math.cos(wd * t) + dampScale * Math.sin(wd * t));
    y = Math.min(maxY, Math.max(0, y));
    parts.push(`${u.toFixed(4)} ${y.toFixed(4)}`);
  }
  parts.push("1");
  return `linear(${parts.join(", ")})`;
}

function isValidLinearEasing(easing: string): boolean {
  if (typeof document === "undefined") return false;
  const probe = document.createElement("div");
  probe.style.transitionTimingFunction = easing;
  const computed = getComputedStyle(probe).transitionTimingFunction;
  return computed.includes("linear");
}

function resolveOpenAnimation(): { durationMs: number; easing: string } {
  const linear = buildOpenSpringLinearEasing();
  if (isValidLinearEasing(linear)) {
    return { durationMs: OPEN_SPRING_MS, easing: linear };
  }
  return { durationMs: OPEN_FALLBACK_MS, easing: EASING };
}
const BACKDROP_SCALE = 0.92;
const BACKDROP_RADIUS = 12;
const OVERLAY_OPACITY = 0.4;
const DISMISS_FRACTION = 0.25;
const VELOCITY_WINDOW_MS = 80;
const VELOCITY_PROJECTION_MS = 200;
const FAST_VELOCITY = 0.8;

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
    sheetHeightRef.current = window.innerHeight - (safeTop + 10);
  }, []);

  const applyPresentedStyles = useCallback(
    (progress: number) => {
      const sheet = sheetRef.current;
      const overlay = overlayRef.current;
      const root = backdropRef.current;
      if (!sheet || !overlay || !root) return;

      const y = progress * sheetHeightRef.current;
      translateYRef.current = y;
      sheet.style.transform = `translate3d(0, ${y}px, 0)`;

      const scale = BACKDROP_SCALE + (1 - BACKDROP_SCALE) * progress;
      const radius = BACKDROP_RADIUS * (1 - progress);
      root.style.transform = `scale(${scale})`;
      root.style.borderRadius = `${radius}px`;
      overlay.style.opacity = String(OVERLAY_OPACITY * (1 - progress));
    },
    [backdropRef],
  );

  const clearMotion = useCallback(
    (target: "open" | "closed", springOpen = false) => {
      const sheet = sheetRef.current;
      const overlay = overlayRef.current;
      const root = backdropRef.current;
      if (!sheet || !overlay || !root) return;

      if (target === "open") {
        const { durationMs, easing } = springOpen
          ? resolveOpenAnimation()
          : { durationMs: OPEN_MS, easing: EASING };
        sheet.style.transition = `transform ${durationMs}ms ${easing}`;
        root.style.transition = `transform ${durationMs}ms ${easing}, border-radius ${durationMs}ms ${easing}`;
        overlay.style.transition = `opacity ${durationMs}ms ${easing}`;
        if (springOpen) {
          sheet.classList.add("modal-sheet--opening");
        }
        sheet.style.transform = "translate3d(0, 0, 0)";
        root.style.transform = `scale(${BACKDROP_SCALE})`;
        root.style.borderRadius = `${BACKDROP_RADIUS}px`;
        overlay.style.opacity = String(OVERLAY_OPACITY);
        translateYRef.current = 0;
        return;
      }

      sheet.style.transition = `transform ${CLOSE_MS}ms ${EASING}`;
      root.style.transition = `transform ${CLOSE_MS}ms ${EASING}, border-radius ${CLOSE_MS}ms ${EASING}`;
      overlay.style.transition = `opacity ${CLOSE_MS}ms ${EASING}`;
      sheet.style.transform = "translate3d(0, 100%, 0)";
      root.style.transform = "scale(1)";
      root.style.borderRadius = "0px";
      overlay.style.opacity = "0";
      translateYRef.current = sheetHeightRef.current;
    },
    [backdropRef],
  );

  const prepareRootForRecess = useCallback(() => {
    const root = backdropRef.current;
    if (!root) return;
    root.style.transformOrigin = "center center";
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
    root.style.transform = "scale(1)";
    root.style.borderRadius = "0px";
    overlay.style.transition = "none";
    overlay.style.opacity = "0";

    void sheet.offsetHeight;
    portalRef.current?.classList.add("modal-sheet-portal--active");

    const runMountOpen = () => {
      clearMotion("open", true);
    };

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        runMountOpen();
      });
    });

    const onSheetTransitionEnd = (e: TransitionEvent) => {
      if (e.target !== sheet) return;
      if (e.propertyName !== "transform") return;
      if (closingRef.current) {
        finishClose();
        return;
      }
      sheet.classList.remove("modal-sheet--opening");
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