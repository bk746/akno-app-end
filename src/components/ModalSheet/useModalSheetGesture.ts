/* VERROUILLÉ — validé sur iPhone par Keryan le 29/11/2026. Ne pas modifier sans son accord explicite. */

import {
  useCallback,
  useEffect,
  useRef,
  type RefObject,
} from "react";

const OPEN_MS = 500;
const OPEN_SPRING_MS = 600;
const OPEN_FALLBACK_MS = 500;
const CLOSE_MS = 350;
const DISMISS_SETTLE_MS = 350;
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
const DISMISS_VELOCITY = 0.6;
const GESTURE_DECISION_PX = 8;

type GestureMode = "none" | "undecided" | "scroll" | "dismiss";

function readSafeAreaInsetTop(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return top;
}

function isVerticallyScrollable(el: HTMLElement): boolean {
  const { overflowY } = getComputedStyle(el);
  if (
    overflowY !== "auto" &&
    overflowY !== "scroll" &&
    overflowY !== "overlay"
  ) {
    return false;
  }
  return el.scrollHeight > el.clientHeight + 1;
}

function findSheetScrollable(
  target: HTMLElement | null,
  sheet: HTMLElement,
): HTMLElement | null {
  let node: HTMLElement | null = target;
  while (node && node !== sheet) {
    if (isVerticallyScrollable(node)) return node;
    node = node.parentElement;
  }
  return null;
}

type DragState = {
  mode: GestureMode;
  active: boolean;
  pointerId: number;
  startY: number;
  startTranslate: number;
  scrollTopAtStart: number;
  scrollEl: HTMLElement | null;
  samples: { y: number; t: number }[];
};

type UseModalSheetGestureArgs = {
  open: boolean;
  onClose: () => void;
  backdropRef: RefObject<HTMLElement | null>;
  sheetRef: RefObject<HTMLDivElement | null>;
  overlayRef: RefObject<HTMLButtonElement | null>;
  portalRef: RefObject<HTMLDivElement | null>;
};

export function useModalSheetGesture({
  open,
  onClose,
  backdropRef,
  sheetRef,
  overlayRef,
  portalRef,
}: UseModalSheetGestureArgs) {
  const sheetHeightRef = useRef(0);
  const translateYRef = useRef(0);
  const closingRef = useRef(false);
  const finishedRef = useRef(false);
  const dragRef = useRef<DragState>({
    mode: "none",
    active: false,
    pointerId: -1,
    startY: 0,
    startTranslate: 0,
    scrollTopAtStart: 0,
    scrollEl: null,
    samples: [],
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
    [backdropRef, overlayRef, sheetRef],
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
    [backdropRef, overlayRef, sheetRef],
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
    onClose();
  }, [cleanupBackdrop, onClose]);

  const startClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragRef.current.active = false;
    clearMotion("closed");
  }, [clearMotion]);

  const snapOpen = useCallback(() => {
    const sheet = sheetRef.current;
    const overlay = overlayRef.current;
    const root = backdropRef.current;
    if (!sheet || !overlay || !root) return;

    const transformT = `transform ${DISMISS_SETTLE_MS}ms ${EASING}`;
    sheet.style.transition = transformT;
    root.style.transition = `${transformT}, border-radius ${DISMISS_SETTLE_MS}ms ${EASING}`;
    overlay.style.transition = `opacity ${DISMISS_SETTLE_MS}ms ${EASING}`;
    sheet.style.transform = "translate3d(0, 0, 0)";
    root.style.transform = `scale(${BACKDROP_SCALE})`;
    root.style.borderRadius = `${BACKDROP_RADIUS}px`;
    overlay.style.opacity = String(OVERLAY_OPACITY);
    translateYRef.current = 0;
  }, [backdropRef, overlayRef, sheetRef]);

  const activateDismissDrag = useCallback(
    (pointerId: number) => {
      const sheet = sheetRef.current;
      if (!sheet || closingRef.current) return;

      const drag = dragRef.current;
      drag.active = true;
      drag.startTranslate = translateYRef.current;
      drag.samples = [{ y: drag.startY, t: performance.now() }];

      sheet.style.transition = "none";
      backdropRef.current?.style.setProperty("transition", "none");
      overlayRef.current?.style.setProperty("transition", "none");
      try {
        sheet.setPointerCapture(pointerId);
      } catch {
        /* ignore */
      }
    },
    [backdropRef, overlayRef, sheetRef],
  );

  const moveDrag = useCallback(
    (clientY: number) => {
      const drag = dragRef.current;
      const height = Math.max(sheetHeightRef.current, 1);
      const dy = Math.max(0, clientY - drag.startY + drag.startTranslate);
      const y = Math.min(dy, height);
      translateYRef.current = y;

      const sheet = sheetRef.current;
      const overlay = overlayRef.current;
      const root = backdropRef.current;
      if (sheet) sheet.style.transform = `translate3d(0, ${y}px, 0)`;
      const progress = y / height;
      if (overlay && root) {
        const scale = BACKDROP_SCALE + (1 - BACKDROP_SCALE) * progress;
        const radius = BACKDROP_RADIUS * (1 - progress);
        root.style.transform = `scale(${scale})`;
        root.style.borderRadius = `${radius}px`;
        overlay.style.opacity = String(OVERLAY_OPACITY * (1 - progress));
      }

      const now = performance.now();
      drag.samples = drag.samples
        .filter((s) => now - s.t < VELOCITY_WINDOW_MS * 2)
        .concat({ y: clientY, t: now });
    },
    [backdropRef, overlayRef, sheetRef],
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

    const shouldDismiss =
      y >= height * DISMISS_FRACTION || velocity >= DISMISS_VELOCITY;

    if (shouldDismiss) {
      startClose();
    } else {
      snapOpen();
    }
  }, [snapOpen, startClose]);

  useEffect(() => {
    if (!open) return;

    closingRef.current = false;
    finishedRef.current = false;

    backdropRef.current =
      backdropRef.current ?? document.querySelector<HTMLElement>(".root");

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
      const target = e.target as HTMLElement;
      if (target.closest(".modal-sheet-close")) return;
      if (e.pointerId !== dragRef.current.pointerId && dragRef.current.active) {
        return;
      }

      const scrollEl = findSheetScrollable(target, sheet);
      if (scrollEl && scrollEl.scrollTop > 0) return;

      dragRef.current = {
        mode: "undecided",
        active: false,
        pointerId: e.pointerId,
        startY: e.clientY,
        startTranslate: translateYRef.current,
        scrollTopAtStart: scrollEl?.scrollTop ?? 0,
        scrollEl,
        samples: [{ y: e.clientY, t: performance.now() }],
      };
    };

    const resolveUndecidedGesture = (
      drag: DragState,
      clientY: number,
      pointerId: number,
    ) => {
      const dy = clientY - drag.startY;
      if (Math.abs(dy) < GESTURE_DECISION_PX) return;

      if (dy < 0 || drag.scrollTopAtStart > 0) {
        drag.mode = "scroll";
        return;
      }

      if (dy > 0 && drag.scrollTopAtStart <= 0) {
        drag.mode = "dismiss";
        activateDismissDrag(pointerId);
        moveDrag(clientY);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (e.pointerId !== drag.pointerId || drag.mode === "none") return;

      if (drag.mode === "undecided") {
        resolveUndecidedGesture(drag, e.clientY, e.pointerId);
        if (dragRef.current.mode === "dismiss" && dragRef.current.active) {
          e.preventDefault();
        }
        return;
      }

      if (drag.mode === "scroll") return;

      if (drag.mode === "dismiss" && drag.active) {
        const dy = e.clientY - drag.startY;
        if (drag.scrollTopAtStart <= 0 && dy > 0) {
          e.preventDefault();
        }
        moveDrag(e.clientY);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const drag = dragRef.current;
      if (drag.mode !== "dismiss" || !drag.active) return;
      if (drag.scrollTopAtStart > 0) return;

      const touch = e.touches[0];
      if (!touch) return;
      const dy = touch.clientY - drag.startY;
      if (dy > 0) e.preventDefault();
    };

    const resetGesture = () => {
      dragRef.current = {
        mode: "none",
        active: false,
        pointerId: -1,
        startY: 0,
        startTranslate: 0,
        scrollTopAtStart: 0,
        scrollEl: null,
        samples: [],
      };
    };

    const onPointerUp = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (e.pointerId !== drag.pointerId) return;

      if (drag.mode === "dismiss" && drag.active) {
        try {
          sheet.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        endDrag();
      }

      resetGesture();
    };

    sheet.addEventListener("pointerdown", onPointerDown);
    sheet.addEventListener("pointermove", onPointerMove, { passive: false });
    sheet.addEventListener("touchmove", onTouchMove, {
      passive: false,
      capture: true,
    });
    sheet.addEventListener("pointerup", onPointerUp);
    sheet.addEventListener("pointercancel", onPointerUp);
    sheet.addEventListener("transitionend", onSheetTransitionEnd);
    window.addEventListener("resize", measureSheetHeight);

    return () => {
      sheet.removeEventListener("pointerdown", onPointerDown);
      sheet.removeEventListener("pointermove", onPointerMove);
      sheet.removeEventListener("touchmove", onTouchMove, true);
      sheet.removeEventListener("pointerup", onPointerUp);
      sheet.removeEventListener("pointercancel", onPointerUp);
      sheet.removeEventListener("transitionend", onSheetTransitionEnd);
      window.removeEventListener("resize", measureSheetHeight);
      cleanupBackdrop();
    };
  }, [
    open,
    backdropRef,
    activateDismissDrag,
    cleanupBackdrop,
    clearMotion,
    endDrag,
    finishClose,
    measureSheetHeight,
    moveDrag,
    overlayRef,
    portalRef,
    prepareRootForRecess,
    sheetRef,
  ]);

  return { startClose };
}