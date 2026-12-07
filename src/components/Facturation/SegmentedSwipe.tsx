import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import "./FacturationSegmented.css";

const SEGMENTS = ["Devis", "Factures", "Relances"] as const;
const SEGMENT_COUNT = SEGMENTS.length;
const SPRING = { stiffness: 400, damping: 32 };
const TAP_SLOP_PX = 8;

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
  const [loupe, setLoupe] = useState(false);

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
  const labelNudge = useTransform(springX, (v) => -v);

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    segmentRef.current = track.clientWidth / SEGMENT_COUNT;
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
  }, [active, x, scale]);

  const snapToIndex = (index: number, haptic = true) => {
    const clamped = Math.max(0, Math.min(SEGMENT_COUNT - 1, index));
    x.set(clamped * segmentRef.current);
    scale.set(1);
    setLoupe(false);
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
    const startOffset = active * segmentRef.current;

    dragRef.current = {
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startOffset,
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
      scale.set(1.15);
    }

    const max = segmentRef.current * (SEGMENT_COUNT - 1);
    x.set(Math.max(0, Math.min(drag.startOffset + dx, max)));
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
  const pillShare = seg ? `${seg}px` : `${100 / SEGMENT_COUNT}%`;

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
            data-tour={
              index === 0
                ? "mission-facturation-devis"
                : index === 2
                  ? "relances"
                  : undefined
            }
            aria-selected={index === active}
            className="facturation-seg__btn"
          >
            {label}
          </button>
        ))}
        <motion.div
          className={`facturation-seg__capsule${loupe ? " facturation-seg__capsule--loupe" : ""}`}
          style={{
            width: pillShare,
            x: springX,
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
            width: pillShare,
            borderRadius: 15,
            overflow: "hidden",
            zIndex: 3,
            pointerEvents: "none",
            x: springX,
            scale: springScale,
          }}
        >
          <motion.div
            style={{
              display: "flex",
              alignItems: "stretch",
              width: `${SEGMENT_COUNT * 100}%`,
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