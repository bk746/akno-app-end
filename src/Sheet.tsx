import { useCallback, useEffect, useRef } from "react";

const SNAP_EASING = "0.5s cubic-bezier(0.32, 0.72, 0, 1)";
const SNAP_TRANSITION = `transform ${SNAP_EASING}`;
const VEIL_TRANSITION = `opacity ${SNAP_EASING}`;
const VELOCITY_THRESHOLD = 0.5;
const GRABBER_DRAG_SLOP = 4;
const SHEET_DRAG_SLOP = 6;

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
  if (y < minY) return minY + (y - minY) / 3;
  return y;
}

function computeVeilOpacity(y: number, midY: number, minY: number): number {
  if (y >= midY) return 0;
  const span = midY - minY;
  if (span === 0) return y <= minY ? 0.4 : 0;
  return 0.4 * ((midY - y) / span);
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

export function Sheet() {
  const sheetRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const grabberRef = useRef<HTMLDivElement>(null);
  const grabberGestureRef = useRef({
    tracking: false,
    startY: 0,
    startTranslate: 0,
  });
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
    mode: "idle" as "idle" | "pending" | "scroll",
    pendingStartY: 0,
  });
  const reducedMotionRef = useRef(false);

  const snapPositions = useCallback((): [number, number, number] => {
    const { minY, midY, maxY } = limitsRef.current;
    return [minY, midY, maxY];
  }, []);

  const getRoot = () => sheetRef.current?.parentElement ?? null;

  const applyVeilPosition = useCallback((y: number, transition: string) => {
    const veil = veilRef.current;
    if (!veil) return;
    const { midY, minY } = limitsRef.current;
    veil.style.opacity = String(computeVeilOpacity(y, midY, minY));
    veil.style.transition = transition;
  }, []);

  const applySheetPosition = useCallback((y: number, transition: string) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const rootHeight = rootHeightRef.current;
    sheet.style.transform = `translateY(${y}px)`;
    if (rootHeight > 0) {
      sheet.style.height = `${rootHeight - rootHeight * 0.45 - y}px`;
    }
    sheet.style.transition = transition;
  }, []);

  const updateContentLock = useCallback(
    (y: number) => {
      const index = nearestSnapIndex(y, snapPositions());
      snapIndexRef.current = index;
      contentRef.current?.classList.toggle(
        "sheet-content--locked",
        index !== 0,
      );
    },
    [snapPositions],
  );

  const setDraggingUi = useCallback((dragging: boolean) => {
    const root = getRoot();
    if (dragging) {
      root?.classList.add("dragging");
      sheetRef.current?.classList.add("sheet--dragging");
    } else {
      root?.classList.remove("dragging");
      sheetRef.current?.classList.remove("sheet--dragging");
    }
  }, []);

  const clearSnapAnimation = useCallback(() => {
    sheetRef.current?.classList.remove("sheet--animating");
    veilRef.current?.classList.remove("sheet-veil--animating");
  }, []);

  const applyTransform = useCallback(
    (y: number, animate: boolean) => {
      translateRef.current = y;
      applySheetPosition(
        y,
        animate && !reducedMotionRef.current
          ? `${SNAP_TRANSITION}, height ${SNAP_EASING}`
          : "none",
      );
      applyVeilPosition(
        y,
        animate && !reducedMotionRef.current ? VEIL_TRANSITION : "none",
      );
      updateContentLock(y);

      if (animate && !reducedMotionRef.current) {
        const sheet = sheetRef.current;
        if (!sheet) return;
        sheet.classList.add("sheet--animating");
        veilRef.current?.classList.add("sheet-veil--animating");

        const onEnd = (e: TransitionEvent) => {
          if (e.propertyName !== "transform") return;
          clearSnapAnimation();
          sheet.removeEventListener("transitionend", onEnd);
        };
        sheet.addEventListener("transitionend", onEnd);
      } else {
        clearSnapAnimation();
      }
    },
    [
      applySheetPosition,
      applyVeilPosition,
      clearSnapAnimation,
      updateContentLock,
    ],
  );

  const snapTo = useCallback(
    (y: number) => {
      applyTransform(y, true);
    },
    [applyTransform],
  );

  const measureLimits = useCallback(() => {
    const root = sheetRef.current?.parentElement;
    if (!root) return;
    const height = root.getBoundingClientRect().height;
    rootHeightRef.current = height;
    const lowTop = height * 0.45;
    const midTop = height * 0.2;
    const highTop = readSafeAreaInsetTop() + 12;
    limitsRef.current = {
      minY: highTop - lowTop,
      midY: midTop - lowTop,
      maxY: 0,
    };
    applyVeilPosition(translateRef.current, "none");
    updateContentLock(translateRef.current);
    applySheetPosition(translateRef.current, "none");
  }, [applySheetPosition, applyVeilPosition, updateContentLock]);

  const beginSheetDrag = useCallback(() => {
    clearSnapAnimation();
    setDraggingUi(true);
    const sheet = sheetRef.current;
    const veil = veilRef.current;
    sheet?.style.setProperty("transition", "none");
    veil?.style.setProperty("transition", "none");
  }, [clearSnapAnimation, setDraggingUi]);

  const moveSheetDrag = useCallback(
    (clientY: number) => {
      const dy = clientY - dragRef.current.startY;
      const raw = dragRef.current.startTranslate + dy;
      const { minY, maxY } = limitsRef.current;
      const y = withRubberBand(raw, minY, maxY);
      translateRef.current = y;
      applySheetPosition(y, "none");
      applyVeilPosition(y, "none");

      const now = performance.now();
      const samples = dragRef.current.samples.filter((s) => now - s.t < 120);
      samples.push({ y: clientY, t: now });
      dragRef.current.samples = samples;
    },
    [applySheetPosition, applyVeilPosition],
  );

  const finishSheetDrag = useCallback(() => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDraggingUi(false);

    const positions = snapPositions();
    const samples = dragRef.current.samples;
    let velocity = 0;
    if (samples.length >= 2) {
      const first = samples[0];
      const last = samples[samples.length - 1];
      const dt = last.t - first.t;
      if (dt > 0) velocity = (last.y - first.y) / dt;
    }

    const currentIndex = nearestSnapIndex(translateRef.current, positions);
    let target = positions[currentIndex];

    if (Math.abs(velocity) > VELOCITY_THRESHOLD) {
      if (velocity > 0) {
        target = positions[Math.min(2, currentIndex + 1)];
      } else {
        target = positions[Math.max(0, currentIndex - 1)];
      }
    } else {
      target = positions[nearestSnapIndex(translateRef.current, positions)];
    }

    snapTo(target);
  }, [setDraggingUi, snapPositions, snapTo]);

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
    const grabber = grabberRef.current;
    if (!grabber) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      measureLimits();
      const y = e.touches[0].clientY;
      grabberGestureRef.current = {
        tracking: true,
        startY: y,
        startTranslate: translateRef.current,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!grabberGestureRef.current.tracking || e.touches.length !== 1) return;
      const touchY = e.touches[0].clientY;
      const dy = touchY - grabberGestureRef.current.startY;

      if (!dragRef.current.active) {
        if (Math.abs(dy) < GRABBER_DRAG_SLOP) return;
        dragRef.current = {
          active: true,
          startY: grabberGestureRef.current.startY,
          startTranslate: grabberGestureRef.current.startTranslate,
          samples: [{ y: touchY, t: performance.now() }],
        };
        beginSheetDrag();
      }

      e.preventDefault();
      moveSheetDrag(touchY);
    };

    const onTouchEnd = () => {
      grabberGestureRef.current.tracking = false;
      if (dragRef.current.active) {
        finishSheetDrag();
      }
    };

    grabber.addEventListener("touchstart", onTouchStart, { passive: false });
    grabber.addEventListener("touchmove", onTouchMove, { passive: false });
    grabber.addEventListener("touchend", onTouchEnd, { passive: false });
    grabber.addEventListener("touchcancel", onTouchEnd, { passive: false });

    return () => {
      grabber.removeEventListener("touchstart", onTouchStart);
      grabber.removeEventListener("touchmove", onTouchMove);
      grabber.removeEventListener("touchend", onTouchEnd);
      grabber.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [beginSheetDrag, finishSheetDrag, measureLimits, moveSheetDrag]);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      measureLimits();

      if (snapIndexRef.current !== 0) {
        dragRef.current = {
          active: true,
          startY: e.touches[0].clientY,
          startTranslate: translateRef.current,
          samples: [{ y: e.touches[0].clientY, t: performance.now() }],
        };
        beginSheetDrag();
        return;
      }

      if (content.scrollTop > 0) {
        gestureRef.current.mode = "scroll";
        return;
      }

      gestureRef.current.mode = "pending";
      gestureRef.current.pendingStartY = e.touches[0].clientY;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;

      if (dragRef.current.active) {
        e.preventDefault();
        moveSheetDrag(e.touches[0].clientY);
        return;
      }

      if (gestureRef.current.mode === "scroll") return;

      if (gestureRef.current.mode === "pending") {
        const dy = e.touches[0].clientY - gestureRef.current.pendingStartY;
        if (dy > SHEET_DRAG_SLOP) {
          e.preventDefault();
          dragRef.current = {
            active: true,
            startY: gestureRef.current.pendingStartY,
            startTranslate: translateRef.current,
            samples: [{ y: e.touches[0].clientY, t: performance.now() }],
          };
          beginSheetDrag();
          moveSheetDrag(e.touches[0].clientY);
          return;
        }
        if (dy < -SHEET_DRAG_SLOP) {
          gestureRef.current.mode = "scroll";
          return;
        }
        return;
      }

      if (snapIndexRef.current !== 0) {
        e.preventDefault();
        if (!dragRef.current.active) {
          dragRef.current = {
            active: true,
            startY: e.touches[0].clientY,
            startTranslate: translateRef.current,
            samples: [{ y: e.touches[0].clientY, t: performance.now() }],
          };
          beginSheetDrag();
        }
        moveSheetDrag(e.touches[0].clientY);
      }
    };

    const onTouchEnd = () => {
      if (dragRef.current.active) {
        finishSheetDrag();
      }
      gestureRef.current.mode = "idle";
    };

    content.addEventListener("touchstart", onTouchStart, { passive: false });
    content.addEventListener("touchmove", onTouchMove, { passive: false });
    content.addEventListener("touchend", onTouchEnd, { passive: false });
    content.addEventListener("touchcancel", onTouchEnd, { passive: false });

    return () => {
      content.removeEventListener("touchstart", onTouchStart);
      content.removeEventListener("touchmove", onTouchMove);
      content.removeEventListener("touchend", onTouchEnd);
      content.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [
    beginSheetDrag,
    finishSheetDrag,
    measureLimits,
    moveSheetDrag,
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