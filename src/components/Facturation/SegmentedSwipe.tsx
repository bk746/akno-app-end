import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { motion, useMotionValue, useSpring } from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import "./FacturationSegmented.css";

const SEGMENTS = ["Devis", "Factures", "Relances"] as const;
const SPRING = { stiffness: 400, damping: 32 };
const TAP_SLOP_PX = 8;
const DRAG_SCALE = 1.04;

export type SegmentedSwipeProps = {
  active: number;
  onChange: (index: number) => void;
};

export function SegmentedSwipe({ active, onChange }: SegmentedSwipeProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef(0);
  const [loupe, setLoupe] = useState(false);
  const [liveIndex, setLiveIndex] = useState(active);

  const dragRef = useRef({
    dragging: false,
    pointerId: -1,
    startX: 0,
    startOffset: 0,
    pendingIndex: null as number | null,
  });

  const x = useMotionValue(0);
  const springX = useSpring(x, SPRING);
  const scale = useMotionValue(1);
  const springScale = useSpring(scale, SPRING);

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    segmentRef.current = track.clientWidth / SEGMENTS.length;
    x.set(active * segmentRef.current);
  }, [active, x]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  useLayoutEffect(() => {
    if (dragRef.current.dragging) return;
    x.set(active * segmentRef.current);
    scale.set(1);
    setLoupe(false);
    setLiveIndex(active);
  }, [active, x, scale]);

  const snapToIndex = (index: number, haptic = true) => {
    const clamped = Math.max(0, Math.min(SEGMENTS.length - 1, index));
    x.set(clamped * segmentRef.current);
    scale.set(1);
    setLoupe(false);
    setLiveIndex(clamped);
    if (clamped !== active) {
      onChange(clamped);
      if (haptic) void hapticTap("select");
    } else if (haptic) {
      void hapticTap("light");
    }
  };

  const onTrackPointerDown = (e: React.PointerEvent) => {
    const track = trackRef.current;
    if (!track) return;
    measure();
    const btn = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-segment-index]",
    );
    const pendingRaw = btn?.dataset.segmentIndex;
    const pendingIndex =
      pendingRaw !== undefined ? Number.parseInt(pendingRaw, 10) : null;

    dragRef.current = {
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startOffset: active * segmentRef.current,
      pendingIndex:
        pendingIndex !== null && !Number.isNaN(pendingIndex)
          ? pendingIndex
          : null,
    };
    track.setPointerCapture(e.pointerId);
  };

  const onTrackPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;

    if (!drag.dragging) {
      if (Math.abs(dx) < TAP_SLOP_PX) return;
      drag.dragging = true;
      drag.pendingIndex = null;
      setLoupe(true);
      scale.set(DRAG_SCALE);
    }

    const max = segmentRef.current * (SEGMENTS.length - 1);
    const nextX = Math.max(0, Math.min(drag.startOffset + dx, max));
    x.set(nextX);
    const nearest = Math.round(nextX / Math.max(segmentRef.current, 1));
    setLiveIndex(
      Math.max(0, Math.min(SEGMENTS.length - 1, nearest)),
    );
  };

  const onTrackPointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (e.pointerId !== drag.pointerId) return;

    try {
      trackRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (!drag.dragging && drag.pendingIndex !== null) {
      snapToIndex(drag.pendingIndex);
    } else if (drag.dragging) {
      const nearest = Math.round(x.get() / Math.max(segmentRef.current, 1));
      snapToIndex(nearest);
    }

    dragRef.current = {
      dragging: false,
      pointerId: -1,
      startX: 0,
      startOffset: 0,
      pendingIndex: null,
    };
  };

  const seg = segmentRef.current;
  const highlightIndex = loupe ? liveIndex : active;

  return (
    <div
      className="facturation-seg"
      role="tablist"
      aria-label="Vue facturation"
      style={{
        touchAction: "none",
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
    >
      <div
        ref={trackRef}
        className="facturation-seg__track"
        onPointerDown={onTrackPointerDown}
        onPointerMove={onTrackPointerMove}
        onPointerUp={onTrackPointerUp}
        onPointerCancel={onTrackPointerUp}
      >
        <motion.div
          className="facturation-seg__capsule"
          style={{
            width: seg || `${100 / SEGMENTS.length}%`,
            x: loupe ? x : springX,
            scale: springScale,
          }}
        />
        {SEGMENTS.map((label, index) => {
          const isActive = index === highlightIndex;
          return (
            <button
              key={label}
              type="button"
              role="tab"
              data-segment-index={index}
              aria-selected={index === active}
              className={`facturation-seg__btn${isActive ? " facturation-seg__btn--active" : ""}`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}