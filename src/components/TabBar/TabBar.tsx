import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { motion, useMotionValue, useSpring } from "motion/react";
import { Calendar, FileText, HardHat, Phone } from "lucide-react";
import { hapticTap } from "../ClientFiche/haptics";
import "./TabBar.css";

export type TabId = "reception" | "agenda" | "chantier" | "devis";

const TABS: {
  id: TabId;
  label: string;
  Icon: ComponentType<{ size?: number; strokeWidth?: number }>;
}[] = [
  { id: "reception", label: "Réception", Icon: Phone },
  { id: "agenda", label: "Agenda", Icon: Calendar },
  { id: "chantier", label: "Chantier", Icon: HardHat },
  { id: "devis", label: "Facturation", Icon: FileText },
];

export type TabBarProps = {
  active: TabId;
  onChange: (id: TabId) => void;
};

const SPRING = { stiffness: 400, damping: 32 };
const TAP_SLOP_PX = 8;

function indexOfTab(id: TabId): number {
  return TABS.findIndex((t) => t.id === id);
}

export function TabBar({ active, onChange }: TabBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef(0);
  const [loupe, setLoupe] = useState(false);
  const dragRef = useRef({
    dragging: false,
    pointerId: -1,
    startX: 0,
    startOffset: 0,
    pendingTab: null as TabId | null,
  });

  const x = useMotionValue(0);
  const springX = useSpring(x, SPRING);
  const scale = useMotionValue(1);
  const springScale = useSpring(scale, SPRING);

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const inner = track.clientWidth;
    segmentRef.current = inner / TABS.length;
    const idx = indexOfTab(active);
    x.set(idx * segmentRef.current);
  }, [active, x]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  useLayoutEffect(() => {
    if (dragRef.current.dragging) return;
    const idx = indexOfTab(active);
    x.set(idx * segmentRef.current);
    scale.set(1);
    setLoupe(false);
  }, [active, x, scale]);

  const snapToIndex = (index: number, haptic = true) => {
    const clamped = Math.max(0, Math.min(TABS.length - 1, index));
    const next = TABS[clamped]!.id;
    x.set(clamped * segmentRef.current);
    scale.set(1);
    setLoupe(false);
    if (next !== active) {
      onChange(next);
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
      "[data-tab-id]",
    );
    const idx = indexOfTab(active);
    const startOffset = idx * segmentRef.current;

    dragRef.current = {
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startOffset,
      pendingTab: (btn?.dataset.tabId as TabId | undefined) ?? null,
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
      drag.pendingTab = null;
      setLoupe(true);
      scale.set(1.15);
    }

    const max = segmentRef.current * (TABS.length - 1);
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

    if (!drag.dragging && drag.pendingTab) {
      snapToIndex(indexOfTab(drag.pendingTab));
    } else if (drag.dragging) {
      const nearest = Math.round(x.get() / Math.max(segmentRef.current, 1));
      snapToIndex(nearest);
    }

    dragRef.current = {
      dragging: false,
      pointerId: -1,
      startX: 0,
      startOffset: 0,
      pendingTab: null,
    };
  };

  const seg = segmentRef.current;

  return (
    <nav className="tab-bar" aria-label="Navigation principale">
      <div
        ref={trackRef}
        className="tab-bar__track"
        onPointerDown={onTrackPointerDown}
        onPointerMove={onTrackPointerMove}
        onPointerUp={onTrackPointerUp}
        onPointerCancel={onTrackPointerUp}
      >
        <motion.div
          className={`tab-bar__capsule${loupe ? " tab-bar__capsule--loupe" : ""}`}
          style={{
            width: seg || "25%",
            x: springX,
            scale: springScale,
          }}
        />
        {TABS.map((tab) => {
          const isActive = tab.id === active;
          return (
            <button
              key={tab.id}
              type="button"
              data-tab-id={tab.id}
              className={`tab-bar__btn${isActive ? " tab-bar__btn--active" : ""}`}
              aria-current={isActive ? "page" : undefined}
            >
              <span className="tab-bar__icon" aria-hidden>
                <tab.Icon size={21} strokeWidth={2} />
              </span>
              <span className="tab-bar__label">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function TabPlaceholder({ title }: { title: string }) {
  return (
    <div className="tab-placeholder">
      <h1 className="tab-placeholder__title">{title}</h1>
    </div>
  );
}

export default TabBar;