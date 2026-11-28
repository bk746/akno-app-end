import { useCallback, useEffect, useRef, useState } from "react";

const SNAP_TRANSITION = "transform 0.5s cubic-bezier(0.32, 0.72, 0, 1)";
const VELOCITY_THRESHOLD = 0.5;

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

export function Sheet() {
  const sheetRef = useRef<HTMLDivElement>(null);
  const limitsRef = useRef({ minY: 0, maxY: 0 });
  const translateRef = useRef(0);
  const dragRef = useRef({
    active: false,
    startY: 0,
    startTranslate: 0,
    samples: [] as { y: number; t: number }[],
  });

  const [translateY, setTranslateY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [animating, setAnimating] = useState(false);
  const reducedMotionRef = useRef(false);

  const measureLimits = useCallback(() => {
    const root = sheetRef.current?.parentElement;
    if (!root) return;
    const height = root.getBoundingClientRect().height;
    const lowTop = height * 0.45;
    const highTop = readSafeAreaInsetTop() + 12;
    limitsRef.current = { minY: highTop - lowTop, maxY: 0 };
  }, []);

  const applyTransform = useCallback((y: number, animate: boolean) => {
    const reduced = reducedMotionRef.current;
    translateRef.current = y;
    setTranslateY(y);
    setAnimating(animate && !reduced);
    if (!animate || reduced) {
      setAnimating(false);
    }
  }, []);

  const snapTo = useCallback(
    (y: number) => {
      applyTransform(y, true);
    },
    [applyTransform],
  );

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
      const y = withRubberBand(raw, limitsRef.current.minY, limitsRef.current.maxY);
      translateRef.current = y;
      setTranslateY(y);

      const now = performance.now();
      const samples = dragRef.current.samples.filter((s) => now - s.t < 120);
      samples.push({ y: touch.clientY, t: now });
      dragRef.current.samples = samples;
    };

    const onTouchEnd = () => {
      if (!dragRef.current.active) return;
      dragRef.current.active = false;
      setDragging(false);

      const { minY, maxY } = limitsRef.current;
      const samples = dragRef.current.samples;
      let velocity = 0;
      if (samples.length >= 2) {
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dt = last.t - first.t;
        if (dt > 0) velocity = (last.y - first.y) / dt;
      }

      let target = maxY;
      if (Math.abs(velocity) > VELOCITY_THRESHOLD) {
        target = velocity > 0 ? maxY : minY;
      } else {
        const mid = (minY + maxY) / 2;
        target = translateRef.current <= mid ? minY : maxY;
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
  }, [measureLimits, snapTo]);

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

  return (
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
  );
}