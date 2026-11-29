import { useCallback, useEffect, useRef, type RefObject } from "react";

const SNAP_EASING = "0.45s cubic-bezier(0.32, 0.72, 0, 1)";
const SNAP_DURATION_MS = 450;
const SNAP_TRANSITION = `transform ${SNAP_EASING}`;
const VEIL_TRANSITION = `opacity ${SNAP_EASING}`;
const BAR_TRANSITION = `opacity ${SNAP_EASING}, transform ${SNAP_EASING}`;
const VELOCITY_WINDOW_MS = 80;
const VELOCITY_PROJECTION_MS = 200;
const GESTURE_SLOP = 4;
const HIGH_SNAP_TOLERANCE = 2;
const TOP_OVERSCROLL_MAX = 8;
const TOP_OVERSCROLL_RESISTANCE = 60;

type SnapLimits = {
  minY: number;
  midY: number;
  maxY: number;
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

function withRubberBand(y: number, minY: number, maxY: number): number {
  if (y > maxY) return maxY + (y - maxY) / 3;
  if (y < minY) {
    const pull = minY - y;
    const offset =
      TOP_OVERSCROLL_MAX *
      (1 - 1 / (pull / TOP_OVERSCROLL_RESISTANCE + 1));
    return minY - offset;
  }
  return y;
}

function computeVeilOpacity(y: number, midY: number, minY: number): number {
  if (y >= midY) return 0;
  const span = midY - minY;
  if (span === 0) return y <= minY ? 0.4 : 0;
  return 0.4 * ((midY - y) / span);
}

function isAtHighSnap(y: number, minY: number): boolean {
  return Math.abs(y - minY) <= HIGH_SNAP_TOLERANCE;
}

function computeBarProgress(y: number, midY: number, minY: number): number {
  if (y >= midY) return 0;
  if (y <= minY) return 1;
  const span = midY - minY;
  if (span === 0) return 0;
  return (midY - y) / span;
}

function readTranslateYFromTransform(transform: string): number | null {
  if (!transform || transform === "none") return 0;
  const match = transform.match(/^matrix3d\((.+)\)$/);
  if (match) {
    const parts = match[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[13]) ? parts[13] : null;
  }
  const match2d = transform.match(/^matrix\((.+)\)$/);
  if (match2d) {
    const parts = match2d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[5]) ? parts[5] : null;
  }
  return null;
}

function nearestSnapIndex(y: number, positions: [number, number, number]): number {
  let index = 0;
  let best = Infinity;
  positions.forEach((p, i) => {
    const d = Math.abs(y - p);
    if (d < best) {
      best = d;
      index = i;
    }
  });
  return index;
}

const RECALL_ITEMS: {
  name: string;
  motif: string;
  time: string;
  initials: string;
}[] = [
  {
    name: "Isabelle Roche",
    motif: "Panne électrique",
    time: "09:12",
    initials: "IR",
  },
  {
    name: "Julien Morel",
    motif: "Fuite sous évier",
    time: "10:40",
    initials: "JM",
  },
  { name: "Karim Haddad", motif: "WC bouché", time: "11:50", initials: "KH" },
  {
    name: "Inès Fontaine",
    motif: "Entretien chaudière",
    time: "Hier",
    initials: "IF",
  },
  {
    name: "Sophie Bernard",
    motif: "Radiateur froid",
    time: "08:05",
    initials: "SB",
  },
  {
    name: "Marc Legrand",
    motif: "Prise défectueuse",
    time: "14:22",
    initials: "ML",
  },
  {
    name: "Camille Petit",
    motif: "Installation lave-linge",
    time: "15:10",
    initials: "CP",
  },
  {
    name: "Thomas Girard",
    motif: "Dépannage urgence",
    time: "16:33",
    initials: "TG",
  },
  {
    name: "Léa Martin",
    motif: "Fuite chauffe-eau",
    time: "17:45",
    initials: "LM",
  },
  {
    name: "Omar Benali",
    motif: "Révision annuelle",
    time: "18:02",
    initials: "OB",
  },
  {
    name: "Nathalie Durand",
    motif: "Devis remplacement",
    time: "19:18",
    initials: "ND",
  },
  {
    name: "06 71 98 50 83",
    motif: "Demande d'intervention",
    time: "23 nov.",
    initials: "06",
  },
];

type SheetProps = {
  topBarRef: RefObject<HTMLElement | null>;
};

export function Sheet({ topBarRef }: SheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const grabberRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const rootHeightRef = useRef(0);
  const limitsRef = useRef<SnapLimits>({ minY: 0, midY: 0, maxY: 0 });
  const translateRef = useRef(0);
  const snapIndexRef = useRef(2);
  const dragRef = useRef({
    active: false,
    startY: 0,
    startTranslate: 0,
    samples: [] as { y: number; t: number }[],
  });
  const gestureRef = useRef({
    tracking: false,
    mode: null as null | "scroll" | "sheet-drag",
    fromGrabber: false,
    startY: 0,
    startScrollTop: 0,
    lastTouchY: 0,
  });
  const reducedMotionRef = useRef(false);
  const pendingYRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const listScrollResetRef = useRef<{
    timer: ReturnType<typeof setTimeout>;
    onEnd: (e: TransitionEvent) => void;
  } | null>(null);
  const snapTransitionEndRef = useRef<((e: TransitionEvent) => void) | null>(
    null,
  );

  const snapPositions = useCallback((): [number, number, number] => {
    const { minY, midY, maxY } = limitsRef.current;
    return [minY, midY, maxY];
  }, []);

  const paintMotionFrame = useCallback(
    (
      y: number,
      transitions: {
        sheet: string;
        veil: string;
        bar: string;
      },
    ) => {
      const sheet = sheetRef.current;
      const veil = veilRef.current;
      const bar = topBarRef.current;
      const { midY, minY } = limitsRef.current;

      if (sheet) {
        sheet.style.transform = `translate3d(0, ${y}px, 0)`;
        sheet.style.transition = transitions.sheet;
      }
      if (veil) {
        veil.style.opacity = String(computeVeilOpacity(y, midY, minY));
        veil.style.transition = transitions.veil;
      }
      if (bar) {
        const p = computeBarProgress(y, midY, minY);
        bar.style.opacity = String(1 - p);
        bar.style.transform = `translateY(${-8 * p}px) scale(${1 - 0.04 * p})`;
        bar.style.transition = transitions.bar;
        bar.style.pointerEvents = p >= 1 ? "none" : "";
      }
    },
    [topBarRef],
  );

  const cancelScheduledFrame = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingYRef.current = null;
  }, []);

  const scheduleMotionFrame = useCallback(
    (y: number) => {
      pendingYRef.current = y;
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const nextY = pendingYRef.current;
        if (nextY === null) return;
        pendingYRef.current = null;
        paintMotionFrame(nextY, {
          sheet: "none",
          veil: "none",
          bar: "none",
        });
      });
    },
    [paintMotionFrame],
  );

  const updateContentLock = useCallback(
    (y: number) => {
      snapIndexRef.current = nearestSnapIndex(y, snapPositions());
      contentRef.current?.classList.toggle(
        "sheet-content--locked",
        snapIndexRef.current !== 0,
      );
    },
    [snapPositions],
  );

  const isSheetAtHigh = useCallback(
    () =>
      snapIndexRef.current === 0 &&
      isAtHighSnap(translateRef.current, limitsRef.current.minY),
    [],
  );

  const setDraggingUi = useCallback((dragging: boolean) => {
    if (dragging) {
      sheetRef.current?.classList.add("sheet--dragging");
    } else {
      sheetRef.current?.classList.remove("sheet--dragging");
    }
  }, []);

  const removeSnapTransitionEnd = useCallback(() => {
    const sheet = sheetRef.current;
    const handler = snapTransitionEndRef.current;
    if (sheet && handler) {
      sheet.removeEventListener("transitionend", handler);
      snapTransitionEndRef.current = null;
    }
  }, []);

  const clearSnapAnimation = useCallback(() => {
    removeSnapTransitionEnd();
    sheetRef.current?.classList.remove("sheet--animating");
    veilRef.current?.classList.remove("sheet-veil--animating");
    setDraggingUi(false);
  }, [removeSnapTransitionEnd, setDraggingUi]);

  const applyTransform = useCallback(
    (y: number, animate: boolean) => {
      translateRef.current = y;
      const useMotion = animate && !reducedMotionRef.current;
      paintMotionFrame(y, {
        sheet: useMotion ? SNAP_TRANSITION : "none",
        veil: useMotion ? VEIL_TRANSITION : "none",
        bar: useMotion ? BAR_TRANSITION : "none",
      });
      updateContentLock(y);

      if (useMotion) {
        const sheet = sheetRef.current;
        if (!sheet) return;
        removeSnapTransitionEnd();
        sheet.classList.add("sheet--animating");
        veilRef.current?.classList.add("sheet-veil--animating");

        const onEnd = (e: TransitionEvent) => {
          if (e.propertyName !== "transform") return;
          clearSnapAnimation();
        };
        snapTransitionEndRef.current = onEnd;
        sheet.addEventListener("transitionend", onEnd);
      } else {
        clearSnapAnimation();
      }
    },
    [clearSnapAnimation, paintMotionFrame, removeSnapTransitionEnd, updateContentLock],
  );

  const cancelPendingListScrollReset = useCallback(() => {
    const pending = listScrollResetRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    sheetRef.current?.removeEventListener("transitionend", pending.onEnd);
    listScrollResetRef.current = null;
  }, []);

  const scheduleListScrollResetAfterLowSnap = useCallback(() => {
    cancelPendingListScrollReset();
    const list = contentRef.current;
    const sheet = sheetRef.current;
    if (!list) return;

    const run = () => {
      if (dragRef.current.active || gestureRef.current.tracking) return;
      list.scrollTo({ top: 0, behavior: "smooth" });
    };

    const useMotion = !reducedMotionRef.current;
    if (useMotion && sheet) {
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        const pending = listScrollResetRef.current;
        if (pending) {
          clearTimeout(pending.timer);
          sheet.removeEventListener("transitionend", pending.onEnd);
          listScrollResetRef.current = null;
        }
        run();
      };
      const onEnd = (e: TransitionEvent) => {
        if (e.propertyName !== "transform") return;
        settle();
      };
      const timer = window.setTimeout(settle, SNAP_DURATION_MS);
      sheet.addEventListener("transitionend", onEnd);
      listScrollResetRef.current = { timer, onEnd };
    } else {
      requestAnimationFrame(run);
    }
  }, [cancelPendingListScrollReset]);

  const snapTo = useCallback(
    (y: number) => {
      cancelPendingListScrollReset();
      const { maxY } = limitsRef.current;
      const toLow = Math.abs(y - maxY) <= HIGH_SNAP_TOLERANCE;
      applyTransform(y, true);
      if (toLow) {
        scheduleListScrollResetAfterLowSnap();
      }
    },
    [applyTransform, cancelPendingListScrollReset, scheduleListScrollResetAfterLowSnap],
  );

  const measureLimits = useCallback(() => {
    const root = sheetRef.current?.parentElement;
    if (!root) return;
    const height = root.getBoundingClientRect().height;
    rootHeightRef.current = height;
    const lowTop = height * 0.65;
    const midTop = height * 0.2;
    const highTop = readSafeAreaInsetTop() + 12;
    limitsRef.current = {
      minY: highTop - lowTop,
      midY: midTop - lowTop,
      maxY: 0,
    };
    if (dragRef.current.active) return;
    const y = snapPositions()[snapIndexRef.current];
    translateRef.current = y;
    paintMotionFrame(y, { sheet: "none", veil: "none", bar: "none" });
    updateContentLock(y);
  }, [snapPositions, paintMotionFrame, updateContentLock]);

  const beginSheetDrag = useCallback(() => {
    cancelScheduledFrame();
    sheetRef.current?.classList.remove("sheet--animating");
    veilRef.current?.classList.remove("sheet-veil--animating");
    setDraggingUi(true);
    const sheet = sheetRef.current;
    const veil = veilRef.current;
    sheet?.style.setProperty("transition", "none");
    veil?.style.setProperty("transition", "none");
    topBarRef.current?.style.setProperty("transition", "none");
  }, [cancelScheduledFrame, setDraggingUi, topBarRef]);

  const moveSheetDrag = useCallback(
    (clientY: number) => {
      const dy = clientY - dragRef.current.startY;
      const raw = dragRef.current.startTranslate + dy;
      const { minY, maxY } = limitsRef.current;
      const y = withRubberBand(raw, minY, maxY);
      translateRef.current = y;
      scheduleMotionFrame(y);

      const now = performance.now();
      const samples = dragRef.current.samples.filter(
        (s) => now - s.t < VELOCITY_WINDOW_MS * 2,
      );
      samples.push({ y: clientY, t: now });
      dragRef.current.samples = samples;
    },
    [scheduleMotionFrame],
  );

  const finishSheetDrag = useCallback(() => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;

    cancelScheduledFrame();

    const releaseY = translateRef.current;
    paintMotionFrame(releaseY, {
      sheet: "none",
      veil: "none",
      bar: "none",
    });
    const sheet = sheetRef.current;
    if (sheet) void sheet.offsetHeight;

    const positions = snapPositions();
    const now = performance.now();
    const recent = dragRef.current.samples.filter(
      (s) => now - s.t <= VELOCITY_WINDOW_MS,
    );
    let velocity = 0;
    if (recent.length >= 2) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const dt = last.t - first.t;
      if (dt > 0) velocity = (last.y - first.y) / dt;
    }

    const projectedY = translateRef.current + velocity * VELOCITY_PROJECTION_MS;
    const target = positions[nearestSnapIndex(projectedY, positions)];

    snapTo(target);
  }, [cancelScheduledFrame, paintMotionFrame, snapPositions, snapTo]);

  useEffect(() => {
    reducedMotionRef.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => {
      reducedMotionRef.current = mq.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    measureLimits();
    window.addEventListener("resize", measureLimits);
    return () => window.removeEventListener("resize", measureLimits);
  }, [measureLimits]);

  useEffect(() => {
    const sheet = sheetRef.current;
    const content = contentRef.current;
    if (!sheet || !content) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (sheet.classList.contains("sheet--animating")) {
        removeSnapTransitionEnd();
        cancelPendingListScrollReset();
        const y = readTranslateYFromTransform(
          getComputedStyle(sheet).transform,
        );
        if (y !== null) {
          translateRef.current = y;
          paintMotionFrame(y, {
            sheet: "none",
            veil: "none",
            bar: "none",
          });
          updateContentLock(y);
        }
        clearSnapAnimation();
      }
      const target = e.target as Node;
      const touchY = e.touches[0].clientY;
      gestureRef.current = {
        tracking: true,
        mode: null,
        fromGrabber: !content.contains(target),
        startY: touchY,
        startScrollTop: content.scrollTop,
        lastTouchY: touchY,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const gesture = gestureRef.current;
      if (!gesture.tracking || e.touches.length !== 1) return;

      const touchY = e.touches[0].clientY;

      if (gesture.mode === "scroll") {
        const dy = touchY - gesture.lastTouchY;
        gesture.lastTouchY = touchY;
        if (isSheetAtHigh() && content.scrollTop <= 0 && dy > 0) {
          gesture.mode = "sheet-drag";
          dragRef.current = {
            active: true,
            startY: touchY,
            startTranslate: translateRef.current,
            samples: [{ y: touchY, t: performance.now() }],
          };
          beginSheetDrag();
          e.preventDefault();
          moveSheetDrag(touchY);
        }
        return;
      }

      if (gesture.mode === "sheet-drag") {
        gesture.lastTouchY = touchY;
        e.preventDefault();
        moveSheetDrag(touchY);
        return;
      }

      if (gesture.mode === null) {
        const dy = touchY - gesture.startY;
        if (Math.abs(dy) <= GESTURE_SLOP) return;

        const sheetDrag =
          gesture.fromGrabber ||
          !isSheetAtHigh() ||
          (content.scrollTop <= 0 && dy > 0);

        if (!sheetDrag) {
          gesture.mode = "scroll";
          return;
        }

        gesture.mode = "sheet-drag";
        dragRef.current = {
          active: true,
          startY: gesture.startY,
          startTranslate: translateRef.current,
          samples: [{ y: touchY, t: performance.now() }],
        };
        beginSheetDrag();
        gesture.lastTouchY = touchY;
        e.preventDefault();
        moveSheetDrag(touchY);
      }
    };

    const onTouchEnd = () => {
      const wasDragging = gestureRef.current.mode === "sheet-drag";
      gestureRef.current.tracking = false;
      gestureRef.current.mode = null;
      if (wasDragging && dragRef.current.active) {
        finishSheetDrag();
      }
    };

    sheet.addEventListener("touchstart", onTouchStart, { passive: false });
    sheet.addEventListener("touchmove", onTouchMove, { passive: false });
    sheet.addEventListener("touchend", onTouchEnd, { passive: false });
    sheet.addEventListener("touchcancel", onTouchEnd, { passive: false });

    return () => {
      sheet.removeEventListener("touchstart", onTouchStart);
      sheet.removeEventListener("touchmove", onTouchMove);
      sheet.removeEventListener("touchend", onTouchEnd);
      sheet.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [
    beginSheetDrag,
    cancelPendingListScrollReset,
    clearSnapAnimation,
    finishSheetDrag,
    isSheetAtHigh,
    moveSheetDrag,
    paintMotionFrame,
    removeSnapTransitionEnd,
    updateContentLock,
  ]);

  return (
    <>
      <div ref={veilRef} className="sheet-veil" />
      <div ref={sheetRef} className="sheet">
        <div ref={grabberRef} className="sheet-grabber">
          <div className="sheet-handle" />
          <h2 className="recall-title">À rappeler</h2>
        </div>
        <div
          ref={contentRef}
          className="sheet-content sheet-content--locked"
        >
          <ul className="recall-list">
            {RECALL_ITEMS.map((item) => (
              <li key={`${item.name}-${item.time}`} className="recall-row">
                <div className="recall-avatar" aria-hidden>
                  {item.initials}
                </div>
                <div className="recall-body">
                  <p className="recall-name">{item.name}</p>
                  <p className="recall-motif">{item.motif}</p>
                </div>
                <div className="recall-side">
                  <span className="recall-time">{item.time}</span>
                  <span className="recall-info" aria-hidden>
                    i
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}