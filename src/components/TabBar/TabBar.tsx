import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { supabase } from "../../lib/supabase";
import { motion, useReducedMotion, useSpring } from "motion/react";
import { Calendar, FileText, HardHat, Phone } from "lucide-react";
import { hapticTap } from "../ClientFiche/haptics";
import "./TabBar.css";

export type TabId =
  | "reception"
  | "agenda"
  | "chantier"
  | "devis"
  | "compte";

type TabEntry = {
  id: TabId;
  label: string;
  Icon?: ComponentType<{ size?: number; strokeWidth?: number }>;
  accountAvatar?: boolean;
};

const TABS: TabEntry[] = [
  { id: "reception", label: "Réception", Icon: Phone },
  { id: "agenda", label: "Agenda", Icon: Calendar },
  { id: "chantier", label: "Chantier", Icon: HardHat },
  { id: "devis", label: "Facturation", Icon: FileText },
  { id: "compte", label: "Compte", accountAvatar: true },
];

const LAST_TAB_INDEX = TABS.length - 1;

export type TabBarProps = {
  active: TabId;
  onChange: (id: TabId) => void;
};

/** Identique à `FacturationSegmented` (SEG_SPRING). */
const TAB_SPRING = { stiffness: 400, damping: 32 };
const TAP_SLOP_PX = 8;
function artisanInitials(
  prenom?: string | null,
  entreprise?: string | null,
): string {
  const a = (prenom ?? "").trim().charAt(0);
  const b = (entreprise ?? "").trim().charAt(0);
  if (a && b) return `${a}${b}`.toUpperCase();
  if (a) return a.toUpperCase();
  if (b) return b.toUpperCase();
  return "?";
}

function indexOfTab(id: TabId): number {
  return TABS.findIndex((t) => t.id === id);
}

export function TabBar({ active, onChange }: TabBarProps) {
  const [avatarInitials, setAvatarInitials] = useState("?");
  const reduceMotion = useReducedMotion();

  useEffect(() => {
  const load = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await supabase
      .from("artisans")
      .select("prenom, nom_entreprise, entreprise_nom")
      .eq("id", user.id)
      .maybeSingle();
    if (data) {
      const row = data as {
        prenom?: string;
        nom_entreprise?: string;
        entreprise_nom?: string;
      };
      const entreprise = (row.nom_entreprise ?? row.entreprise_nom ?? "").trim();
      setAvatarInitials(artisanInitials(row.prenom, entreprise));
    }
  };
    void load();
  }, []);
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef(0);
  const dragRef = useRef({
    dragging: false,
    pointerId: -1,
    startX: 0,
    startOffset: 0,
    pendingTab: null as TabId | null,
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
    segmentRef.current = track.clientWidth / TABS.length;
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

  const onTrackPointerDown = (e: React.PointerEvent) => {
    const track = trackRef.current;
    if (!track) return;
    e.stopPropagation();
    measureSegmentWidth();
    const btn = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-tab-id]",
    );
    const idx = indexOfTab(active);
    dragRef.current = {
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startOffset: idx * segmentRef.current,
      pendingTab: (btn?.dataset.tabId as TabId | undefined) ?? null,
    };
    track.setPointerCapture(e.pointerId);
  };

  const onTrackPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (e.pointerId !== drag.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startX;

    if (!drag.dragging) {
      if (Math.abs(dx) < TAP_SLOP_PX) return;
      drag.dragging = true;
      drag.pendingTab = null;
    }

    const max = segmentRef.current * LAST_TAB_INDEX;
    goToX(Math.max(0, Math.min(drag.startOffset + dx, max)), true);
  };

  const onTrackPointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (e.pointerId !== drag.pointerId) return;
    e.stopPropagation();

    try {
      trackRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (!drag.dragging && drag.pendingTab) {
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
          className="tab-bar__capsule"
          style={{
            width: seg || `${100 / TABS.length}%`,
            x,
          }}
        />
        {TABS.map((tab) => {
          const isActive = tab.id === active;
          const Icon = tab.Icon;
          return (
            <button
              key={tab.id}
              type="button"
              data-tab-id={tab.id}
              data-tour={
                tab.id === "reception" ||
                tab.id === "agenda" ||
                tab.id === "chantier" ||
                tab.id === "devis" ||
                tab.id === "compte"
                  ? tab.id
                  : undefined
              }
              className={`tab-bar__btn${isActive ? " tab-bar__btn--active" : ""}${tab.accountAvatar ? " tab-bar__btn--account" : ""}`}
              aria-current={isActive ? "page" : undefined}
            >
              <span className="tab-bar__icon" aria-hidden>
                {tab.accountAvatar ? (
                  <span className="tab-bar__avatar">{avatarInitials}</span>
                ) : Icon ? (
                  <Icon size={21} strokeWidth={2} />
                ) : null}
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