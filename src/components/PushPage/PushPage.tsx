/* VERROUILLÉ — validé sur iPhone par Keryan le 29/11/2026 (transparentHeader ajouté ce jour). Ne pas modifier sans son accord explicite. Réutiliser tel quel, seul le contenu change. */

import {
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import ChevronLeftIcon from "./chevron.left.svg?react";
import { setTopColor } from "../../lib/statusBarColor";
import "./PushPage.css";

const PUSH_MS = 500;
const EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
const BACK_SHIFT_RATIO = 0.3;
const DISMISS_FRACTION = 0.35;
const VELOCITY_WINDOW_MS = 80;
const VELOCITY_PROJECTION_MS = 200;
const FAST_VELOCITY = 0.5;
const GESTURE_SLOP = 8;
const HORIZONTAL_BIAS = 1.2;
/** AD-103 · voile sur l'écran qui recule (UINavigationController) et fondu du bouton retour. */
const DIM_OPACITY = 0.14;
const NAV_FADE_IN = `opacity 300ms ease-out 120ms`;
const NAV_FADE_OUT = `opacity 180ms ease-in`;

type GestureMode = "idle" | "pending" | "swipe";

export type PushPageProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  /** Pas de bandeau ni titre réservé : contenu plein écran, retour flottant. */
  transparentHeader?: boolean;
};

export function PushPage({
  open,
  onClose,
  title,
  children,
  transparentHeader = false,
}: PushPageProps) {
  const portalRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLElement | null>(null);
  const dragXRef = useRef(0);
  const closingRef = useRef(false);
  const finishedRef = useRef(false);
  const backPressRef = useRef(false);
  const closeFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef = useRef<GestureMode>("idle");
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startTranslate: 0,
    samples: [] as { x: number; t: number }[],
  });

  const clearCloseFallback = useCallback(() => {
    if (closeFallbackRef.current !== null) {
      clearTimeout(closeFallbackRef.current);
      closeFallbackRef.current = null;
    }
  }, []);

  const setCornerPresentation = useCallback((mode: "device" | "flat") => {
    const page = pageRef.current;
    if (!page) return;

    page.classList.toggle("push-page--device-corners", mode === "device");
    page.classList.toggle("push-page--flat", mode === "flat");
  }, []);

  const applyPresented = useCallback((progress: number) => {
    const page = pageRef.current;
    const root = backdropRef.current;
    if (!page || !root) return;

    const width = window.innerWidth;
    const dragX = progress * width;
    dragXRef.current = dragX;

    page.style.transition = "none";
    root.style.transition = "none";

    page.style.transform = `translate3d(${dragX}px, 0, 0)`;
    const bgShift = -BACK_SHIFT_RATIO * (1 - progress) * 100;
    root.style.transform = `translate3d(${bgShift}%, 0, 0)`;
    // Le voile et le bouton retour suivent le doigt.
    const dim = dimRef.current;
    if (dim) {
      dim.style.transition = "none";
      dim.style.opacity = String(DIM_OPACITY * (1 - progress));
    }
    const nav = navRef.current;
    if (nav) {
      nav.style.transition = "none";
      nav.style.opacity = String(Math.max(0, 1 - progress * 1.6));
    }
  }, []);

  const applyOpenMotion = useCallback((animate: boolean) => {
    const page = pageRef.current;
    const root = backdropRef.current;
    if (!page || !root) return;

    const transformTransition = animate
      ? `transform ${PUSH_MS}ms ${EASING}`
      : "none";

    if (animate) {
      setTopColor("#f2f2f7", PUSH_MS, EASING);
    }

    page.style.transition = transformTransition;
    root.style.transition = transformTransition;

    page.style.transform = "translate3d(0, 0, 0)";
    root.style.transform = `translate3d(${-BACK_SHIFT_RATIO * 100}%, 0, 0)`;
    dragXRef.current = 0;
    const dim = dimRef.current;
    if (dim) {
      dim.style.transition = animate ? `opacity ${PUSH_MS}ms ${EASING}` : "none";
      dim.style.opacity = String(DIM_OPACITY);
    }
    const nav = navRef.current;
    if (nav) {
      nav.style.transition = animate ? NAV_FADE_IN : "none";
      nav.style.opacity = "1";
    }
  }, []);

  const applyClosedMotion = useCallback((animate: boolean) => {
    const page = pageRef.current;
    const root = backdropRef.current;
    if (!page || !root) return;

    const transformTransition = animate
      ? `transform ${PUSH_MS}ms ${EASING}`
      : "none";

    if (animate) {
      setTopColor("#000", PUSH_MS, EASING);
    }

    page.style.transition = transformTransition;
    root.style.transition = transformTransition;

    page.style.transform = "translate3d(100%, 0, 0)";
    root.style.transform = "translate3d(0, 0, 0)";
    dragXRef.current = 0;
    const dim = dimRef.current;
    if (dim) {
      dim.style.transition = animate ? `opacity ${PUSH_MS}ms ${EASING}` : "none";
      dim.style.opacity = "0";
    }
    const nav = navRef.current;
    if (nav) {
      nav.style.transition = animate ? NAV_FADE_OUT : "none";
      nav.style.opacity = "0";
    }
  }, []);

  const cleanupBackdrop = useCallback(() => {
    const page = pageRef.current;
    const root = backdropRef.current;
    if (root) {
      root.style.transform = "";
      root.style.transition = "";
    }
    page?.classList.remove("push-page--device-corners", "push-page--flat");
  }, []);

  const finishClose = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    clearCloseFallback();
    cleanupBackdrop();
    onClose();
  }, [cleanupBackdrop, clearCloseFallback, onClose]);

  const scheduleCloseFallback = useCallback(() => {
    clearCloseFallback();
    closeFallbackRef.current = window.setTimeout(() => {
      if (closingRef.current && !finishedRef.current) {
        finishClose();
      }
    }, 600);
  }, [clearCloseFallback, finishClose]);

  const startClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragRef.current.active = false;
    modeRef.current = "idle";
    setCornerPresentation("device");
    applyClosedMotion(true);
    scheduleCloseFallback();
  }, [applyClosedMotion, scheduleCloseFallback, setCornerPresentation]);

  const snapOpen = useCallback(() => {
    setCornerPresentation("device");
    applyOpenMotion(true);
  }, [applyOpenMotion, setCornerPresentation]);

  useEffect(() => {
    if (!open) return;

    closingRef.current = false;
    finishedRef.current = false;
    modeRef.current = "idle";

    backdropRef.current =
      backdropRef.current ?? document.querySelector<HTMLElement>(".root");

    const page = pageRef.current;
    const root = backdropRef.current;
    if (!page || !root) return;

    root.style.transformOrigin = "center center";

    setCornerPresentation("device");
    applyClosedMotion(false);
    void page.offsetHeight;
    portalRef.current?.classList.add("push-page-portal--active");

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        applyOpenMotion(true);
      });
    });

    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.target !== page) return;
      if (e.propertyName !== "transform") return;
      if (closingRef.current) {
        clearCloseFallback();
        finishClose();
        return;
      }
      setCornerPresentation("flat");
    };

    const moveDrag = (clientX: number) => {
      const drag = dragRef.current;
      if (!drag.active) return;

      const dx = Math.max(0, clientX - drag.startX + drag.startTranslate);
      const width = window.innerWidth;
      const progress = Math.min(1, dx / width);
      applyPresented(progress);

      const now = performance.now();
      drag.samples = drag.samples
        .filter((s) => now - s.t < VELOCITY_WINDOW_MS * 2)
        .concat({ x: clientX, t: now });
    };

    const endDrag = () => {
      const drag = dragRef.current;
      if (!drag.active) return;
      drag.active = false;

      const width = window.innerWidth;
      const x = dragXRef.current;
      const now = performance.now();
      const recent = drag.samples.filter((s) => now - s.t <= VELOCITY_WINDOW_MS);
      let velocity = 0;
      if (recent.length >= 2) {
        const first = recent[0];
        const last = recent[recent.length - 1];
        const dt = last.t - first.t;
        if (dt > 0) velocity = (last.x - first.x) / dt;
      }

      const projected = x + velocity * VELOCITY_PROJECTION_MS;
      const shouldDismiss =
        x >= width * DISMISS_FRACTION ||
        velocity >= FAST_VELOCITY ||
        projected >= width * DISMISS_FRACTION;

      if (shouldDismiss) {
        startClose();
      } else {
        snapOpen();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (closingRef.current) return;
      if ((e.target as HTMLElement).closest(".push-page-back")) return;

      modeRef.current = "pending";
      dragRef.current = {
        active: false,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTranslate: dragXRef.current,
        samples: [],
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      const mode = modeRef.current;
      const drag = dragRef.current;
      if (mode === "idle") return;
      if (e.pointerId !== drag.pointerId) return;

      if (mode === "pending") {
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        if (Math.abs(dx) < GESTURE_SLOP && Math.abs(dy) < GESTURE_SLOP) return;

        if (dx > 0 && Math.abs(dx) > Math.abs(dy) * HORIZONTAL_BIAS) {
          modeRef.current = "swipe";
          setCornerPresentation("device");
          drag.active = true;
          drag.samples = [{ x: e.clientX, t: performance.now() }];
          try {
            page.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          e.preventDefault();
          moveDrag(e.clientX);
        } else {
          modeRef.current = "idle";
        }
        return;
      }

      if (mode === "swipe" && drag.active) {
        e.preventDefault();
        moveDrag(e.clientX);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const mode = modeRef.current;
      const drag = dragRef.current;
      if (e.pointerId !== drag.pointerId) return;

      if (mode === "swipe" && drag.active) {
        try {
          page.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        endDrag();
      }

      modeRef.current = "idle";
      drag.active = false;
    };

    page.addEventListener("pointerdown", onPointerDown, { passive: true });
    page.addEventListener("pointermove", onPointerMove, { passive: false });
    page.addEventListener("pointerup", onPointerUp, { passive: true });
    page.addEventListener("pointercancel", onPointerUp, { passive: true });
    page.addEventListener("transitionend", onTransitionEnd);

    return () => {
      clearCloseFallback();
      page.removeEventListener("pointerdown", onPointerDown);
      page.removeEventListener("pointermove", onPointerMove);
      page.removeEventListener("pointerup", onPointerUp);
      page.removeEventListener("pointercancel", onPointerUp);
      page.removeEventListener("transitionend", onTransitionEnd);
      cleanupBackdrop();
    };
  }, [
    applyClosedMotion,
    applyOpenMotion,
    applyPresented,
    cleanupBackdrop,
    clearCloseFallback,
    finishClose,
    open,
    setCornerPresentation,
    snapOpen,
    startClose,
  ]);

  if (!open) return null;

  return createPortal(
    <div ref={portalRef} className="push-page-portal">
      <div ref={dimRef} className="push-page-dim" aria-hidden />
      <div
        ref={pageRef}
        className={
          transparentHeader
            ? "push-page push-page--transparent-header"
            : "push-page"
        }
        role="dialog"
        aria-modal
      >
        <div ref={navRef} className="push-page-nav">
          <button
            type="button"
            className="push-page-back"
            aria-label="Retour"
            onPointerDown={(e) => {
              e.stopPropagation();
              backPressRef.current = true;
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              if (backPressRef.current && !closingRef.current) {
                startClose();
              }
              backPressRef.current = false;
            }}
            onPointerCancel={() => {
              backPressRef.current = false;
            }}
          >
            <ChevronLeftIcon className="push-page-back__icon" aria-hidden />
          </button>
        </div>
        <h1 className="push-page-large-title">{title}</h1>
        <div className="push-page-content">{children}</div>
      </div>
    </div>,
    document.body,
  );
}