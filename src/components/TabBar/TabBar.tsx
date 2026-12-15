import {
  startTransition,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { useArtisanIdentity } from "../../lib/artisanIdentity";
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
} from "motion/react";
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
/* Pastille iOS 26 : un peu plus large qu'un onglet (entoure icône + libellé, comme l'app Téléphone). */
const PILL_GROW = 1.16;
/* Lentille de verre pendant le changement d'onglet : grossit, s'étire avec la vitesse, puis se repose. */
/* Bulle de verre : plus large (×1,55) et plus haute (×1,4 : déborde de la capsule) que la pastille. */
const LENS_W = 1.55;
const LENS_H = 1.4;
/* Effet loupe : les onglets sous la lentille grossissent (au centre jusqu'à ×1,14), sans copie ni découpe. */
const LENS_MAGNIFY = 0.42;
const LENS_RADIUS_SEGS = 0.9;
const LENS_AMOUNT_SPRING = { stiffness: 420, damping: 42 };

type MotionNum = ReturnType<typeof useMotionValue<number>>;

function TabMagnifier({
  index,
  seg,
  pillW,
  pillX,
  amount,
  children,
}: {
  index: number;
  seg: number;
  pillW: number;
  pillX: MotionNum;
  amount: MotionNum;
  children: React.ReactNode;
}) {
  const scale = useTransform([pillX, amount], ([px, a]) => {
    const k = a as number;
    if (k <= 0.001 || seg <= 0) return 1;
    const center = (index + 0.5) * seg;
    const lensCenter = (px as number) + pillW / 2;
    const d = Math.abs(center - lensCenter) / (seg * LENS_RADIUS_SEGS);
    const falloff = d >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d);
    return 1 + LENS_MAGNIFY * k * falloff;
  });
  return (
    <motion.span className="tab-bar__mag" style={{ scale }}>
      {children}
    </motion.span>
  );
}
/* La lentille redevient pastille dès qu'elle est posée (à 1,5 px de l'onglet), sinon au plus tard après ce délai. */
const LENS_ARRIVED_PX = 1.5;
const LENS_MAX_MS = 700;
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
  const [geom, setGeom] = useState({ seg: 0, track: 0 });
  const geomRef = useRef(geom);
  const pillX = useMotionValue(0);
  const pillWidth = (g: { seg: number; track: number }) =>
    Math.min(g.seg * PILL_GROW, g.track);
  const syncPill = useCallback(
    (v: number) => {
      const g = geomRef.current;
      const w = pillWidth(g);
      const extra = w - g.seg;
      pillX.set(Math.max(0, Math.min(v - extra / 2, g.track - w)));
    },
    [pillX],
  );
  useLayoutEffect(() => {
    syncPill(x.get());
    return x.on("change", syncPill);
  }, [syncPill, x]);
  const lensAmount = useSpring(0, LENS_AMOUNT_SPRING);
  const velocity = useVelocity(x);
  /* Une seule valeur pilote tout : lentille, grossissement des onglets et pastille grise restent synchronisés. */
  const lensOpacity = useTransform(lensAmount, (k) => Math.max(0, Math.min(1, k * 1.6)));
  const capsuleOpacity = useTransform(lensAmount, (k) => 1 - Math.max(0, Math.min(1, k * 1.6)));
  const lensWidth = useTransform([lensAmount, velocity], ([k, v]) => {
    const stretch = 1 + Math.min(Math.abs(v as number) / 2600, 0.24);
    return pillWidth(geomRef.current) * (1 + (LENS_W - 1) * (k as number)) * stretch;
  });
  const lensX = useTransform([pillX, lensWidth], ([px, w]) =>
    (px as number) + (pillWidth(geomRef.current) - (w as number)) / 2,
  );
  const lensHeight = useTransform([lensAmount, velocity], ([k, v]) => {
    const squash = 1 - Math.min(Math.abs(v as number) / 7000, 0.07);
    return `${(1 + (LENS_H - 1) * (k as number)) * squash * 100}%`;
  });
  const [lensOn, setLensOn] = useState(false);
  const lensReleasedRef = useRef(true);
  const lensTimerRef = useRef<number | undefined>(undefined);
  const lensOff = useCallback(() => {
    window.clearTimeout(lensTimerRef.current);
    lensAmount.set(0);
    setLensOn(false);
  }, [lensAmount]);
  const lensTargetRef = useRef(0);
  const armLensSettle = useCallback(() => {
    window.clearTimeout(lensTimerRef.current);
    if (Math.abs(x.get() - lensTargetRef.current) < LENS_ARRIVED_PX) {
      lensTimerRef.current = window.setTimeout(lensOff, 60);
    } else {
      lensTimerRef.current = window.setTimeout(lensOff, LENS_MAX_MS);
    }
  }, [lensOff, x]);
  useLayoutEffect(() => {
    if (!lensOn) return;
    return x.on("change", (v) => {
      if (
        lensReleasedRef.current &&
        Math.abs(v - lensTargetRef.current) < LENS_ARRIVED_PX
      ) {
        window.clearTimeout(lensTimerRef.current);
        lensOff();
      }
    });
  }, [lensOff, lensOn, x]);
  useLayoutEffect(() => () => window.clearTimeout(lensTimerRef.current), []);
  const lensStart = () => {
    if (reduceMotion) return;
    window.clearTimeout(lensTimerRef.current);
    lensReleasedRef.current = false;
    lensAmount.set(1);
    setLensOn(true);
  };

  const targetX = useCallback(
    (index: number) => index * segmentRef.current,
    [],
  );

  const goToX = useCallback(
    (value: number, instant: boolean) => {
      lensTargetRef.current = value;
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
    const g = { seg: segmentRef.current, track: track.clientWidth };
    if (g.seg !== geomRef.current.seg || g.track !== geomRef.current.track) {
      geomRef.current = g;
      setGeom(g);
      syncPill(x.get());
    }
  }, [syncPill, x]);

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
    lensStart();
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
    if (lensOn || !lensReleasedRef.current) {
      lensReleasedRef.current = true;
      armLensSettle();
    }
  };

  const pillW = pillWidth(geom);

  const renderTabContent = (tab: TabEntry, locked: boolean) => {
    const Icon = tab.Icon;
    return (
      <>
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
      </>
    );
  };

  const tabClass = (tab: TabEntry, isActive: boolean, locked: boolean) =>
    `tab-bar__btn${isActive ? " tab-bar__btn--active" : ""}${tab.accountAvatar ? " tab-bar__btn--account" : ""}${locked ? " tab-bar__btn--locked" : ""}`;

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
            width: pillW || `${100 / TABS.length}%`,
            x: pillX,
            opacity: capsuleOpacity,
          }}
        />
        {TABS.map((tab, index) => {
          const isActive = tab.id === visualActive;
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
              className={tabClass(tab, isActive, locked)}
              aria-current={isActive ? "page" : undefined}
              aria-label={locked ? "Réception, verrouillée (forfait Standard ou Pro)" : undefined}
            >
              <TabMagnifier
                index={index}
                seg={geom.seg}
                pillW={pillW}
                pillX={pillX}
                amount={lensAmount}
              >
                {renderTabContent(tab, locked)}
              </TabMagnifier>
            </button>
          );
        })}
        {/* Lentille Liquid Glass : bulle de verre transparente, entièrement SOUS les icônes et libellés
            (rien ne les masque) ; les onglets dessous grossissent (TabMagnifier). */}
        {pillW > 0 ? (
          <motion.div
            className="tab-bar__lens"
            aria-hidden
            style={{ width: lensWidth, height: lensHeight, x: lensX, opacity: lensOpacity }}
          />
        ) : null}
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