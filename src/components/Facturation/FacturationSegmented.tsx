import {
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { motion, useSpring } from "motion/react";
import "./FacturationSegmented.css";

const SEGMENTS = ["Devis", "Factures", "Relances"] as const;
const SEG_SPRING = { stiffness: 400, damping: 32 };

export type FacturationSegmentedProps = {
  active: number;
  onChange: (index: number) => void;
};

export function FacturationSegmented({
  active,
  onChange,
}: FacturationSegmentedProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef(0);
  const x = useSpring(0, SEG_SPRING);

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
    x.set(active * segmentRef.current);
  }, [active, x]);

  const seg = segmentRef.current;

  return (
    <div
      className="facturation-seg"
      role="tablist"
      aria-label="Vue facturation"
    >
      <div ref={trackRef} className="facturation-seg__track">
        <motion.div
          className="facturation-seg__capsule"
          style={{
            width: seg || `${100 / SEGMENTS.length}%`,
            x,
          }}
        />
        {SEGMENTS.map((label, index) => {
          const isActive = index === active;
          return (
            <button
              key={label}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`facturation-seg__btn${isActive ? " facturation-seg__btn--active" : ""}`}
              onClick={() => onChange(index)}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}