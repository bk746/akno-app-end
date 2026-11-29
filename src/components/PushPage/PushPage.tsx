import {
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import ChevronLeftIcon from "./chevron.left.svg?react";
import "./PushPage.css";

const PUSH_MS = 500;
const EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
const BACK_SHIFT_RATIO = 0.3;
const VEIL_OPACITY = 0.1;
const DISMISS_FRACTION = 0.35;
const VELOCITY_WINDOW_MS = 80;
const VELOCITY_PROJECTION_MS = 200;
const FAST_VELOCITY = 0.8;

export type PushPageProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
};

export function PushPage({ open, onClose, title, children }: PushPageProps) {
  const portalRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLElement | null>(null);
  const dragXRef = useRef(0);
  const closingRef = useRef(false);
  const finishedRef = useRef(false);
  const edgeSwipeRef = useRef<HTMLDivElement>(null);
  const backPressRef = useRef(false);
  const closeFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startTranslate: 0,
    fromEdge: false,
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
    const veil = veilRef.current;
    const root = backdropRef.current;
    if (!page || !veil || !root) return;

    const width = window.innerWidth;
    const dragX = progress * width;
    dragXRef.current = dragX;

    page.style.transition = "none";
    root.style.transition = "none";
    veil.style.transition = "none";

    page.style.transform = `translate3d(${dragX}px, 0, 0)`;
    const bgShift = -BACK_SHIFT_RATIO * (1 - progress) * 100;
    root.style.transform = `translate3d(${bgShift}%, 0, 0)`;
    veil.style.opacity = String(VEIL_OPACITY * (1 - progress));
  }, []);

  const applyOpenMotion = useCallback((animate: boolean) => {
    const page = pageRef.current;
    const veil = veilRef.current;
    const root = backdropRef.current;
    if (!page || !veil || !root) return;

    const transformTransition = animate
      ? `transform ${PUSH_MS}ms ${EASING}`
      : "none";
    const opacityTransition = animate
      ? `opacity ${PUSH_MS}ms ${EASING}`
      : "none";

    page.style.transition = transformTransition;
    root.style.transition = transformTransition;
    veil.style.transition = opacityTransition;

    page.style.transform = "translate3d(0, 0, 0)";
    root.style.transform = `translate3d(${-BACK_SHIFT_RATIO * 100}%, 0, 0)`;
    veil.style.opacity = String(VEIL_OPACITY);
    dragXRef.current = 0;
  }, []);

  const applyClosedMotion = useCallback((animate: boolean) => {
    const page = pageRef.current;
    const veil = veilRef.current;
    const root = backdropRef.current;
    if (!page || !veil || !root) return;

    const transformTransition = animate
      ? `transform ${PUSH_MS}ms ${EASING}`
      : "none";
    const opacityTransition = animate
      ? `opacity ${PUSH_MS}ms ${EASING}`
      : "none";

    page.style.transition = transformTransition;
    root.style.transition = transformTransition;
    veil.style.transition = opacityTransition;

    page.style.transform = "translate3d(100%, 0, 0)";
    root.style.transform = "translate3d(0, 0, 0)";
    veil.style.opacity = "0";
    dragXRef.current = 0;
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

    backdropRef.current =
      backdropRef.current ?? document.querySelector<HTMLElement>(".root");

    const page = pageRef.current;
    const veil = veilRef.current;
    const edge = edgeSwipeRef.current;
    const root = backdropRef.current;
    if (!page || !veil || !edge || !root) return;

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

    const beginDrag = (e: PointerEvent) => {
      if (closingRef.current) return;

      setCornerPresentation("device");

      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startTranslate: dragXRef.current,
        fromEdge: true,
        samples: [{ x: e.clientX, t: performance.now() }],
      };
      try {
        edge.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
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

    const onPointerDown = (e: PointerEvent) => beginDrag(e);

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      e.preventDefault();
      moveDrag(e.clientX);
    };

    const onPointerUp = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      try {
        edge.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      endDrag();
    };

    edge.addEventListener("pointerdown", onPointerDown);
    edge.addEventListener("pointermove", onPointerMove, { passive: false });
    edge.addEventListener("pointerup", onPointerUp);
    edge.addEventListener("pointercancel", onPointerUp);
    page.addEventListener("transitionend", onTransitionEnd);

    return () => {
      clearCloseFallback();
      edge.removeEventListener("pointerdown", onPointerDown);
      edge.removeEventListener("pointermove", onPointerMove);
      edge.removeEventListener("pointerup", onPointerUp);
      edge.removeEventListener("pointercancel", onPointerUp);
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
      <div ref={veilRef} className="push-page-veil" aria-hidden />
      <div ref={pageRef} className="push-page" role="dialog" aria-modal>
        <div
          ref={edgeSwipeRef}
          className="push-page-edge-swipe"
          aria-hidden
        />
        <div className="push-page-nav">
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