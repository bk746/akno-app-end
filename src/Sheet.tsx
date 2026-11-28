import { useCallback, useEffect, useRef, useState } from "react";

const SNAP_EASING = "0.5s cubic-bezier(0.32, 0.72, 0, 1)";
const SNAP_TRANSITION = `transform ${SNAP_EASING}`;
const VEIL_TRANSITION = `opacity ${SNAP_EASING}`;
const VELOCITY_THRESHOLD = 0.5;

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

export function Sheet() {
  const sheetRef = useRef<HTMLDivElement>(null);
  const limitsRef = useRef<SnapLimits>({ minY: 0, midY: 0, maxY: 0 });
  const translateRef = useRef(0);
  const dragRef = useRef({
    active: false,
    startY: 0,
    startTranslate: 0,
    samples: [] as { y: number; t: number }[],
  });

  const [translateY, setTranslateY] = useState(0);
  const [veilOpacity, setVeilOpacity] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [animating, setAnimating] = useState(false);
  const reducedMotionRef = useRef(false);

  const syncVeil = useCallback((y: number) => {
    const { midY, minY } = limitsRef.current;
    setVeilOpacity(computeVeilOpacity(y, midY, minY));
  }, []);

  const measureLimits = useCallback(() => {
    const root = sheetRef.current?.parentElement;
    if (!root) return;
    const height = root.getBoundingClientRect().height;
    const lowTop = height * 0.45;
    const midTop = height * 0.2;
    const highTop = readSafeAreaInsetTop() + 12;
    limitsRef.current = {
      minY: highTop - lowTop,
      midY: midTop - lowTop,
      maxY: 0,
    };
    syncVeil(translateRef.current);
  }, [syncVeil]);

  const applyTransform = useCallback(
    (y: number, animate: boolean) => {
      const reduced = reducedMotionRef.current;
      translateRef.current = y;
      setTranslateY(y);
      syncVeil(y);
      setAnimating(animate && !reduced);
      if (!animate || reduced) {
        setAnimating(false);
      }
    },
    [syncVeil],
  );

  const snapTo = useCallback(
    (y: number) => {
      applyTransform(y, true);
    },
    [applyTransform],
  );

  const snapPositions = useCallback((): [number, number, number] => {
    const { minY, midY, maxY } = limitsRef.current;
    return [minY, midY, maxY];
  }, []);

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
    const el = sheetRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      measureLimits();
      dragRef.current = {
        active: true,
        startY: e.touches[0].clientY,
        startTranslate: translateRef.current,
        samples: [{ y: e.touches[0].clientY, t: performance.now() }],
      };
      setDragging(true);
      setAnimating(false);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!dragRef.current.active || e.touches.length !== 1) return;
      e.preventDefault();
      const touch = e.touches[0];
      const dy = touch.clientY - dragRef.current.startY;
      const raw = dragRef.current.startTranslate + dy;
      const { minY, maxY } = limitsRef.current;
      const y = withRubberBand(raw, minY, maxY);
      translateRef.current = y;
      setTranslateY(y);
      syncVeil(y);

      const now = performance.now();
      const samples = dragRef.current.samples.filter((s) => now - s.t < 120);
      samples.push({ y: touch.clientY, t: now });
      dragRef.current.samples = samples;
    };

    const onTouchEnd = () => {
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
    };

    el.addEventListener("touchstart", onTouchStart, { passive: false });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: false });
    el.addEventListener("touchcancel", onTouchEnd, { passive: false });

    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [measureLimits, snapPositions, snapTo, syncVeil]);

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
          transition: animating ? SNAP_TRANSITION : "none",
        }}
      >
        <div className="sheet-handle" />
      </div>
    </>
  );
}