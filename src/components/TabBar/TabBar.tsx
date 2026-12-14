import {
  startTransition,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { useArtisanIdentity } from "../../lib/artisanIdentity";
import { motion, useReducedMotion, useSpring } from "motion/react";
import { Calendar, FileText, HardHat, Lock, Phone, Users } from "lucide-react";
import { useReceptionLocked } from "../../lib/receptionLock";
import {
  ReceptionLockSheet,
  ReceptionLockedOverlay,
} from "../Abonnement/ReceptionLock";
import { hapticTap } from "../ClientFiche/haptics";
import "./TabBar.css";

export type TabId =
  | "reception"
  | "agenda"
  | "chantier"
  | "devis"
  | "clients"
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
  { id: "clients", label: "Clients", Icon: Users },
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
  return "";
}

const LAZY_TABS: ReadonlySet<TabId> = new Set<TabId>(["chantier", "devis", "clients"]);

function indexOfTab(id: TabId): number {
  return TABS.findIndex((t) => t.id === id);
}

export function TabBar({ active, onChange }: TabBarProps) {
  // AD-56 · initiales dès le premier rendu (cache mémoire / localStorage / session), revalidées en fond.
  const { identity } = useArtisanIdentity();
  const avatarInitials = identity
    ? artisanInitials(identity.prenom, identity.entreprise)
    : "";
  const reduceMotion = useReducedMotion();

  // Forfait Lite : réceptionniste IA verrouillée (onglet grisé + cadenas, page voilée, carte de déblocage).
  const accountLite = useReceptionLocked();
  const navRef = useRef<HTMLElement>(null);
  const [inOnboarding, setInOnboarding] = useState(false);
  useLayoutEffect(() => {
    // Pendant l'onboarding, la page Réception n'est qu'un décor : on ne la verrouille pas.
    // AD-103 · relu à chaque rendu : la barre n'est plus remontée à la sortie de l'onboarding.
    const next = Boolean(navRef.current?.closest(".app-onboarding-exit"));
    setInOnboarding((prev) => (prev === next ? prev : next));
  });
  const receptionLocked = accountLite && !inOnboarding;
  const [lockSheetOpen, setLockSheetOpen] = useState(false);
  /* AD-103 · couleur active posée dès le toucher (fondu court), sans attendre que l'onglet chargé à la
     demande soit prêt (startTransition garde l'ancien onglet actif jusque-là). */
  const [visualActive, setVisualActive] = useState<TabId>(active);
  useLayoutEffect(() => {
    setVisualActive(active);
  }, [active]);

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
    if (next === "reception" && receptionLocked && active !== "reception") {
      /* AD-103 · Réceptionniste verrouillée (Lite) : on reste sur l'onglet actuel et seule la carte de
         déblocage monte. Avant, l'onglet basculait sous la carte (voile sombre + cadenas + feuille en même
         temps) et, après le X, on restait bloqué sur l'écran « Débloquer ». */
      goToX(targetX(indexOfTab(active)), false);
      if (haptic) void hapticTap("light");
      setLockSheetOpen(true);
      return;
    }
    goToX(targetX(clamped), false);
    setVisualActive(next);
    if (next !== active) {
      if (LAZY_TABS.has(next)) {
        /* Chantier / Facturation sont chargés à la demande (React.lazy + Suspense fallback null dans App).
           Hors transition, React affiche le fallback (écran noir) puis retient la page ~300 ms
           (FALLBACK_THROTTLE_MS) même si le code est déjà en cache. En transition : l'ancienne page reste
           affichée jusqu'à ce que la nouvelle soit prête, puis bascule d'un coup, sans écran noir. */
        startTransition(() => onChange(next));
      } else {
        onChange(next);
      }
      if (haptic) void hapticTap("select");
    } else if (haptic) {
      void hapticTap("light");
    }
    if (next === "reception" && receptionLocked) setLockSheetOpen(true);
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
    <>
    {receptionLocked && active === "reception" ? (
      <ReceptionLockedOverlay onOpen={() => setLockSheetOpen(true)} />
    ) : null}
    <nav ref={navRef} className="tab-bar" aria-label="Navigation principale">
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
          const isActive = tab.id === visualActive;
          const Icon = tab.Icon;
          const locked = tab.id === "reception" && receptionLocked;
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
              className={`tab-bar__btn${isActive ? " tab-bar__btn--active" : ""}${tab.accountAvatar ? " tab-bar__btn--account" : ""}${locked ? " tab-bar__btn--locked" : ""}`}
              aria-current={isActive ? "page" : undefined}
              aria-label={locked ? "Réception, verrouillée (forfait Standard ou Pro)" : undefined}
            >
              <span className="tab-bar__icon" aria-hidden>
                {tab.accountAvatar ? (
                  <span className="tab-bar__avatar">{avatarInitials}</span>
                ) : Icon ? (
                  <Icon size={21} strokeWidth={2} />
                ) : null}
                {locked ? (
                  <span className="tab-bar__lock" aria-hidden>
                    <Lock size={8} strokeWidth={3} />
                  </span>
                ) : null}
              </span>
              <span className="tab-bar__label">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
    <ReceptionLockSheet
      open={lockSheetOpen && receptionLocked}
      onClose={() => setLockSheetOpen(false)}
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