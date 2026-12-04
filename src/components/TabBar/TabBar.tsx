import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { AccountPage } from "./AccountPage";
import { motion, useReducedMotion, useSpring } from "motion/react";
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

/** 4 onglets + créneau Compte (sans pastille). */
const TRACK_SLOT_COUNT = TABS.length + 1;
const LAST_TAB_INDEX = TABS.length - 1;

export type TabBarProps = {
  active: TabId;
  onChange: (id: TabId) => void;
};

/** Identique à `FacturationSegmented` (SEG_SPRING). */
const TAB_SPRING = { stiffness: 400, damping: 32 };
const TAP_SLOP_PX = 8;
const DEMO_INITIALS = "KB";

function indexOfTab(id: TabId): number {
  return TABS.findIndex((t) => t.id === id);
}

export function TabBar({ active, onChange }: TabBarProps) {
  const [accountOpen, setAccountOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef(0);
  const dragRef = useRef({
    dragging: false,
    pointerId: -1,
    startX: 0,
    startOffset: 0,
    pendingTab: null as TabId | null,
    pendingAccount: false,
  });

  const x = useSpring(0, TAB_SPRING);

  const targetX = useCallback(
    (index: number) => index * segmentRef.current,
    [],
  );

  const goToX = useCallback(
    (value: number, instant: boolean) => {
      if (instant || reduceMotion) {
        x.jump(value);
      } else {
        x.set(value);
      }
    },
    [reduceMotion, x],
  );

  const measureSegmentWidth = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    segmentRef.current = track.clientWidth / TRACK_SLOT_COUNT;
  }, []);

  useLayoutEffect(() => {
    measureSegmentWidth();
    const onResize = () => {
      measureSegmentWidth();
      goToX(targetX(indexOfTab(active)), reduceMotion === true);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [active, goToX, measureSegmentWidth, reduceMotion, targetX]);

  useLayoutEffect(() => {
    if (dragRef.current.dragging) return;
    goToX(targetX(indexOfTab(active)), reduceMotion === true);
  }, [active, goToX, reduceMotion, targetX]);

  const selectIndex = (index: number, haptic = true) => {
    const clamped = Math.max(0, Math.min(LAST_TAB_INDEX, index));
    const next = TABS[clamped]!.id;
    goToX(targetX(clamped), false);
    if (next !== active) {
      onChange(next);
      if (haptic) void hapticTap("select");
    } else if (haptic) {
      void hapticTap("light");
    }
  };

  const openAccount = () => {
    if (accountOpen) return;
    setAccountOpen(true);
    void hapticTap("light");
  };

  const onTrackPointerDown = (e: React.PointerEvent) => {
    const track = trackRef.current;
    if (!track) return;
    measureSegmentWidth();
    const accountBtn = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-tab-action='account']",
    );
    const btn = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-tab-id]",
    );
    const idx = indexOfTab(active);
    dragRef.current = {
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startOffset: idx * segmentRef.current,
      pendingTab: accountBtn
        ? null
        : ((btn?.dataset.tabId as TabId | undefined) ?? null),
      pendingAccount: Boolean(accountBtn),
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
      drag.pendingAccount = false;
    }

    const max = segmentRef.current * LAST_TAB_INDEX;
    goToX(Math.max(0, Math.min(drag.startOffset + dx, max)), true);
  };

  const onTrackPointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (e.pointerId !== drag.pointerId) return;

    try {
      trackRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (!drag.dragging && drag.pendingAccount) {
      openAccount();
    } else if (!drag.dragging && drag.pendingTab) {
      selectIndex(indexOfTab(drag.pendingTab));
    } else if (drag.dragging) {
      const nearest = Math.round(
        x.get() / Math.max(segmentRef.current, 1),
      );
      selectIndex(nearest);
    }

    dragRef.current = {
      dragging: false,
      pointerId: -1,
      startX: 0,
      startOffset: 0,
      pendingTab: null,
      pendingAccount: false,
    };
  };

  const seg = segmentRef.current;

  return (
    <>
      <nav
        className={`tab-bar${accountOpen ? " tab-bar--account-open" : ""}`}
        aria-label="Navigation principale"
      >
        <div
          ref={trackRef}
          className="tab-bar__track"
          onPointerDown={onTrackPointerDown}
          onPointerMove={onTrackPointerMove}
          onPointerUp={onTrackPointerUp}
          onPointerCancel={onTrackPointerUp}
        >
          <motion.div
            className="tab-bar__capsule"
            style={{
              width: seg || `${100 / TRACK_SLOT_COUNT}%`,
              x,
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
          <button
            type="button"
            className="tab-bar__btn tab-bar__btn--account"
            data-tab-action="account"
            aria-label="Compte"
          >
            <span className="tab-bar__icon" aria-hidden>
              <span className="tab-bar__avatar">{DEMO_INITIALS}</span>
            </span>
            <span className="tab-bar__label">Compte</span>
          </button>
        </div>
      </nav>
      <AccountPage
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
      />
    </>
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