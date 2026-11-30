import {
  useCallback,
  useLayoutEffect,
  useRef,
  type CSSProperties,
} from "react";
import {
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  useMotionValueEvent,
} from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import "./FacturationSegmented.css";

const SEGMENTS = ["Devis", "Factures", "Relances"] as const;
const SPRING = { stiffness: 400, damping: 32 };
const TAP_SLOP_PX = 8;
const DRAG_SCALE = 1.04;

const LABEL_INK: CSSProperties = {
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: 0,
  margin: 0,
  padding: "0 4px",
  color: "#000",
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.2,
  letterSpacing: "-0.01em",
};

export type SegmentedSwipeProps = {
  active: number;
  onChange: (index: number) => void;
};

export function SegmentedSwipe({ active, onChange }: SegmentedSwipeProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef(0);
  const trackWidthRef = useRef(0);

  const dragRef = useRef({
    dragging: false,
    pointerId: -1,
    startX: 0,
    startOffset: 0,
    pendingIndex: null as number | null,
  });

  const snapTargetX = useMotionValue(0);
  const springSnapX = useSpring(snapTargetX, SPRING);
  const pillX = useMotionValue(0);
  const scale = useMotionValue(1);
  const springScale = useSpring(scale, SPRING);
  const labelNudge = useTransform(pillX, (v) => -v);

  useMotionValueEvent(springSnapX, "change", (v) => {
    if (!dragRef.current.dragging) {
      pillX.set(v);
    }
  });

  const syncSnap = useCallback(
    (index: number) => {
      const ox = index * segmentRef.current;
      snapTargetX.set(ox);
      if (!dragRef.current.dragging) {
        pillX.set(ox);
      }
    },
    [pillX, snapTargetX],
  );

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    trackWidthRef.current = track.clientWidth;
    segmentRef.current = track.clientWidth / SEGMENTS.length;
    syncSnap(active);
  }, [active, syncSnap]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  useLayoutEffect(() => {
    if (dragRef.current.dragging) return;
    syncSnap(active);
    scale.set(1);
  }, [active, scale, syncSnap]);

  const snapToIndex = (index: number, haptic = true) => {
    const clamped = Math.max(0, Math.min(SEGMENTS.length - 1, index));
    dragRef.current.dragging = false;
    snapTargetX.set(clamped * segmentRef.current);
    scale.set(1);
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
    trackWidthRef.current = track.clientWidth;
    segmentRef.current = track.clientWidth / SEGMENTS.length;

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
      scale.set(DRAG_SCALE);
    }

    const max = segmentRef.current * (SEGMENTS.length - 1);
    const nextX = Math.max(0, Math.min(drag.startOffset + dx, max));
    pillX.set(nextX);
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
      const nearest = Math.round(
        pillX.get() / Math.max(segmentRef.current, 1),
      );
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
  const trackWidth = trackWidthRef.current;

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
        {SEGMENTS.map((label, index) => (
          <button
            key={label}
            type="button"
            role="tab"
            data-segment-index={index}
            aria-selected={index === active}
            className="facturation-seg__btn"
          >
            {label}
          </button>
        ))}
        <motion.div
          className="facturation-seg__capsule"
          style={{
            width: seg || `${100 / SEGMENTS.length}%`,
            x: pillX,
            scale: springScale,
            zIndex: 2,
          }}
        />
        <motion.div
          aria-hidden
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            height: "100%",
            width: seg || `${100 / SEGMENTS.length}%`,
            borderRadius: 15,
            overflow: "hidden",
            zIndex: 3,
            pointerEvents: "none",
            x: pillX,
            scale: springScale,
          }}
        >
          <motion.div
            style={{
              display: "flex",
              alignItems: "stretch",
              width: trackWidth || "100%",
              height: "100%",
              x: labelNudge,
            }}
          >
            {SEGMENTS.map((label) => (
              <span key={label} style={LABEL_INK}>
                {label}
              </span>
            ))}
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}