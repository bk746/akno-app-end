import { useCallback, useEffect, useRef, useState } from "react";

const SNAP_EASING = "0.5s cubic-bezier(0.32, 0.72, 0, 1)";
const SNAP_TRANSITION = `transform ${SNAP_EASING}`;
const VEIL_TRANSITION = `opacity ${SNAP_EASING}`;
const VELOCITY_THRESHOLD = 0.5;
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
  const handleRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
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

  const [rootHeight, setRootHeight] = useState(0);
  const [translateY, setTranslateY] = useState(0);
  const [veilOpacity, setVeilOpacity] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [contentLocked, setContentLocked] = useState(true);
  const reducedMotionRef = useRef(false);

  const snapPositions = useCallback((): [number, number, number] => {
    const { minY, midY, maxY } = limitsRef.current;
    return [minY, midY, maxY];
  }, []);

  const refreshSnapIndex = useCallback(
    (y: number) => {
      const index = nearestSnapIndex(y, snapPositions());
      snapIndexRef.current = index;
      setContentLocked(index !== 0);
    },
    [snapPositions],
  );

  const syncVeil = useCallback((y: number) => {
    const { midY, minY } = limitsRef.current;
    setVeilOpacity(computeVeilOpacity(y, midY, minY));
  }, []);

  const measureLimits = useCallback(() => {
    const root = sheetRef.current?.parentElement;
    if (!root) return;
    const height = root.getBoundingClientRect().height;
    setRootHeight(height);
    const lowTop = height * 0.45;
    const midTop = height * 0.2;
    const highTop = readSafeAreaInsetTop() + 12;
    limitsRef.current = {
      minY: highTop - lowTop,
      midY: midTop - lowTop,
      maxY: 0,
    };
    syncVeil(translateRef.current);
    refreshSnapIndex(translateRef.current);
  }, [refreshSnapIndex, syncVeil]);

  const applyTransform = useCallback(
    (y: number, animate: boolean) => {
      const reduced = reducedMotionRef.current;
      translateRef.current = y;
      setTranslateY(y);
      syncVeil(y);
      refreshSnapIndex(y);
      setAnimating(animate && !reduced);
      if (!animate || reduced) {
        setAnimating(false);
      }
    },
    [refreshSnapIndex, syncVeil],
  );

  const snapTo = useCallback(
    (y: number) => {
      applyTransform(y, true);
    },
    [applyTransform],
  );

  const beginSheetDrag = useCallback((clientY: number) => {
    dragRef.current = {
      active: true,
      startY: clientY,
      startTranslate: translateRef.current,
      samples: [{ y: clientY, t: performance.now() }],
    };
    gestureRef.current.mode = "idle";
    setDragging(true);
    setAnimating(false);
  }, []);

  const moveSheetDrag = useCallback(
    (clientY: number) => {
      const dy = clientY - dragRef.current.startY;
      const raw = dragRef.current.startTranslate + dy;
      const { minY, maxY } = limitsRef.current;
      const y = withRubberBand(raw, minY, maxY);
      translateRef.current = y;
      setTranslateY(y);
      syncVeil(y);

      const now = performance.now();
      const samples = dragRef.current.samples.filter((s) => now - s.t < 120);
      samples.push({ y: clientY, t: now });
      dragRef.current.samples = samples;
    },
    [syncVeil],
  );

  const finishSheetDrag = useCallback(() => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);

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
  }, [snapPositions, snapTo]);

  const resetGesture = useCallback(() => {
    gestureRef.current.mode = "idle";
    if (!dragRef.current.active) return;
    finishSheetDrag();
  }, [finishSheetDrag]);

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
    const handle = handleRef.current;
    if (!handle) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      measureLimits();
      beginSheetDrag(e.touches[0].clientY);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!dragRef.current.active || e.touches.length !== 1) return;
      e.preventDefault();
      moveSheetDrag(e.touches[0].clientY);
    };

    const onTouchEnd = () => {
      resetGesture();
    };

    handle.addEventListener("touchstart", onTouchStart, { passive: false });
    handle.addEventListener("touchmove", onTouchMove, { passive: false });
    handle.addEventListener("touchend", onTouchEnd, { passive: false });
    handle.addEventListener("touchcancel", onTouchEnd, { passive: false });

    return () => {
      handle.removeEventListener("touchstart", onTouchStart);
      handle.removeEventListener("touchmove", onTouchMove);
      handle.removeEventListener("touchend", onTouchEnd);
      handle.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [beginSheetDrag, measureLimits, moveSheetDrag, resetGesture]);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      measureLimits();

      if (snapIndexRef.current !== 0) {
        beginSheetDrag(e.touches[0].clientY);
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
          beginSheetDrag(gestureRef.current.pendingStartY);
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
          beginSheetDrag(e.touches[0].clientY);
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

  useEffect(() => {
    const el = sheetRef.current;
    if (!el || !animating) return;
    const onEnd = (e: TransitionEvent) => {
      if (e.propertyName !== "transform") return;
      setAnimating(false);
    };
    el.addEventListener("transitionend", onEnd);
    return () => el.removeEventListener("transitionend", onEnd);
  }, [animating]);

  const sheetClass = [
    "sheet",
    dragging ? "sheet--dragging" : "",
    animating ? "sheet--animating" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const veilClass = [
    "sheet-veil",
    dragging ? "sheet-veil--dragging" : "",
    animating ? "sheet-veil--animating" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const contentClass = [
    "sheet-content",
    contentLocked ? "sheet-content--locked" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <div
        className={veilClass}
        style={{
          opacity: veilOpacity,
          transition: animating ? VEIL_TRANSITION : "none",
        }}
      />
      <div
        ref={sheetRef}
        className={sheetClass}
        style={{
          transform: `translateY(${translateY}px)`,
          transition: animating
            ? `${SNAP_TRANSITION}, height ${SNAP_EASING}`
            : "none",
          height:
            rootHeight > 0
              ? `${rootHeight - rootHeight * 0.45 - translateY}px`
              : undefined,
        }}
      >
        <div ref={handleRef} className="sheet-handle" />
        <h2 className="recall-title">À rappeler</h2>
        <div ref={contentRef} className={contentClass}>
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