import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { History, Navigation } from "lucide-react";
import { motion, useReducedMotion, useSpring } from "motion/react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import { MOTION_FADE, MOTION_SPRING_STANDARD } from "../lib/motion";
import { ChantierCard } from "../components/ChantierCard";
import ChMap, {
  TILES,
  type MapApi,
} from "../components/ChantierMap/ChMap";
import AppleMap, {
  bootstrapMapkitEarly,
  type AppleMapApi,
  type ChantierMapAnchors,
  type UserLocateResult,
} from "../components/ChantierMap/AppleMap";

bootstrapMapkitEarly();
import {
  ChantierFiche,
  ChantierFicheProvider,
  useChantierFiche,
} from "../components/ChantierFiche/ChantierFiche";
import { ChantierHistory } from "../components/ChantierHistory/ChantierHistory";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import {
  NewChantier,
  type NewChantierDraft,
} from "../components/NewChantier/NewChantier";
import { PushPage } from "../components/PushPage/PushPage";
import { ReglagesChantier } from "../ReglagesChantier";
import { EmployeeFiche } from "../components/EmployeeFiche/EmployeeFiche";
import {
  CHANTIER_STATUS_COLOR,
  ChantiersProvider,
  getStatus,
  useChantiers,
  type Chantier,
} from "../store/chantiers";
import { useTeam } from "../store/team";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import "../components/ChantierMap/ChantierMap.css";
import "./ChantierPage.css";

/** Monte la liste dans `.app-pages` : même parent que Réception pour AppleSheet. */
const APP_PAGES_LIST_SHEET_MOUNT = "chantier-page-list-sheet-mount";

const APP_PAGES_LIST_SHEET_CSS = `
.${APP_PAGES_LIST_SHEET_MOUNT} {
  position: absolute;
  inset: 0;
  z-index: 4;
  pointer-events: none;
}
.${APP_PAGES_LIST_SHEET_MOUNT} .agenda-seg {
  pointer-events: auto;
}
.${APP_PAGES_LIST_SHEET_MOUNT} .sheet {
  pointer-events: auto;
}
.${APP_PAGES_LIST_SHEET_MOUNT}--pushed {
  pointer-events: none;
}
.${APP_PAGES_LIST_SHEET_MOUNT}--pushed .sheet,
.${APP_PAGES_LIST_SHEET_MOUNT}--pushed .sheet-veil {
  pointer-events: none;
}
.${APP_PAGES_LIST_SHEET_MOUNT}--pushed .sheet-veil {
  opacity: 0 !important;
}
`;

function useAppPagesMount() {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = document.querySelector(".app-pages");
    setNode(el instanceof HTMLElement ? el : null);
  }, []);
  return node;
}

/** Bord haut de la feuille détail à l'ouverture (fraction de l'écran). */
const DETAIL_HALF_RATIO = 0.5;
const CAROUSEL_FADE = { duration: 0.22, ease: "easeOut" } as const;
/** Pas de spring sur Y : évite un overshoot vers le haut sur la feuille liste. */
const LIST_SHEET_Y_TRANSITION = {
  type: "tween" as const,
  duration: 0.45,
  ease: [0.32, 0.72, 0, 1] as const,
};
const MAP_CONTROLS_TOP =
  "calc(env(safe-area-inset-top, 0px) + 6px + 44px + 8px)";

type ListSheetSegment = "En cours" | "En retard" | "À venir";

const LIST_SHEET_SEGMENTS: ListSheetSegment[] = [
  "En cours",
  "En retard",
  "À venir",
];

const LIST_SHEET_SEGMENT_LABELS: Record<ListSheetSegment, string> = {
  "En cours": "En cours",
  "En retard": "En retard",
  "À venir": "À venir",
};

const LIST_SHEET_TITLE: Record<ListSheetSegment, string> = {
  "En cours": "Chantiers en cours",
  "En retard": "Chantiers en retard",
  "À venir": "Chantiers à venir",
};

/** Aligné sur `AgendaPage.css` / `AgendaSegmented` (lecture seule). */
const CHANTIER_MAP_SEG_SPRING = { stiffness: 400, damping: 32 } as const;

/** Même ancrage qu’Agenda : enfant de `.app-pages`, `bottom: calc(35% + 10px)`. */
const CHANTIER_MAP_SEG_CSS = `
.agenda-seg {
  position: absolute;
  z-index: 1;
  left: 20px;
  right: 20px;
  bottom: calc(35% + 10px);
  box-sizing: border-box;
  height: 36px;
  padding: 3px;
  border-radius: 18px;
  border: 0.5px solid rgba(255, 255, 255, 0.1);
  background: #1c1c1e;
  touch-action: manipulation;
}
.agenda-seg__track {
  position: relative;
  display: flex;
  align-items: stretch;
  width: 100%;
  height: 100%;
}
.agenda-seg__capsule {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  border-radius: 15px;
  background: #fff;
  pointer-events: none;
}
.agenda-seg__btn {
  position: relative;
  z-index: 1;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-width: 0;
  margin: 0;
  padding: 0 4px;
  border: none;
  background: transparent;
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.2;
  letter-spacing: -0.01em;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  font-family: inherit;
}
.agenda-seg__btn--active {
  color: #000;
  font-weight: 600;
}
`;

/** Échelle du pin quand la fiche chantier est ouverte (carte MapKit). */
const MAP_PIN_FICHE_SCALE = 1.2;

function mapPinTransformTransition(reduceMotion: boolean): string {
  if (reduceMotion) {
    const d =
      typeof MOTION_FADE.duration === "number" ? MOTION_FADE.duration : 0.22;
    return `transform ${d}s ease`;
  }
  return "transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1)";
}

function syncMapFichePinScale(
  ficheOpen: boolean,
  reduceMotion: boolean,
  boostedRef: { current: HTMLElement | null },
) {
  const transition = mapPinTransformTransition(reduceMotion);
  const release = () => {
    const el = boostedRef.current;
    if (!el) return;
    el.style.transition = transition;
    el.style.transform = "";
    boostedRef.current = null;
  };
  if (!ficheOpen) {
    release();
    return;
  }
  const root = document.querySelector(".chantier-map-root");
  if (!root) return;
  const pins = root.querySelectorAll<HTMLElement>(
    'div[style*="will-change: transform"]',
  );
  for (const pin of pins) {
    const tr = pin.style.transform.replace(/\s/g, "");
    if (tr === "scale(1)" || tr === "scale(1.2)") {
      if (boostedRef.current && boostedRef.current !== pin) release();
      pin.style.transition = transition;
      pin.style.transform = `scale(${MAP_PIN_FICHE_SCALE})`;
      boostedRef.current = pin;
      return;
    }
  }
}

function useMapFichePinScale(
  ficheId: string | null,
  closing: boolean,
  reduceMotion: boolean,
  mapkitFailed: boolean,
  mapItemsLength: number,
) {
  const boostedPinRef = useRef<HTMLElement | null>(null);
  const ficheOpen = Boolean(ficheId && !closing && !mapkitFailed);

  useLayoutEffect(() => {
    let cancelled = false;
    const run = () => {
      if (!cancelled) syncMapFichePinScale(ficheOpen, reduceMotion, boostedPinRef);
    };
    run();
    const id = requestAnimationFrame(() => {
      run();
      requestAnimationFrame(run);
    });
    const t = window.setTimeout(run, 100);
    return () => {
      cancelled = true;
      cancelAnimationFrame(id);
      window.clearTimeout(t);
      syncMapFichePinScale(false, reduceMotion, boostedPinRef);
    };
  }, [ficheOpen, ficheId, reduceMotion, mapItemsLength]);

  useEffect(() => {
    if (!ficheOpen) return undefined;
    const root = document.querySelector(".chantier-map-root");
    if (!root) return undefined;
    const obs = new MutationObserver(() => {
      syncMapFichePinScale(true, reduceMotion, boostedPinRef);
    });
    obs.observe(root, {
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
    });
    return () => obs.disconnect();
  }, [ficheOpen, reduceMotion]);
}

function chantiersForListSegment(
  list: Chantier[],
  segment: ListSheetSegment,
): Chantier[] {
  return list.filter((c) => getStatus(c) === segment);
}

/** Même lecture que `useSheetGesture` (feuille verrouillée). */
function readSheetTranslateY(transform: string): number {
  if (!transform || transform === "none") return 0;
  const match3d = transform.match(/^matrix3d\((.+)\)$/);
  if (match3d) {
    const parts = match3d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[13]) ? parts[13] : 0;
  }
  const match2d = transform.match(/^matrix\((.+)\)$/);
  if (match2d) {
    const parts = match2d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[5]) ? parts[5] : 0;
  }
  const matchY = transform.match(/translate3d\([^,]+,\s*([^,]+)/);
  if (matchY) {
    const y = parseFloat(matchY[1]);
    return Number.isFinite(y) ? y : 0;
  }
  return 0;
}

/**
 * Agenda : le sélecteur a `bottom: calc(35% + 10px)` et partage le déplacement
 * vertical de la feuille via le même `transform` (collé au bord haut, 10 px).
 */
function useChantierSegmentSheetSync(
  mountRef: RefObject<HTMLDivElement | null>,
  segmentRef: RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    if (!enabled) return undefined;
    const mount = mountRef.current;
    const seg = segmentRef.current;
    if (!mount || !seg) return undefined;

    let rafId = 0;
    let sheetObs: MutationObserver | null = null;

    const apply = () => {
      const sheet = mount.querySelector<HTMLElement>(".sheet");
      if (!sheet) return;
      const y = readSheetTranslateY(getComputedStyle(sheet).transform);
      const sheetTransition =
        sheet.style.transition || getComputedStyle(sheet).transition;
      const matchTransform = sheetTransition.match(/transform\s+([^,]+)/);
      seg.style.transform = `translate3d(0, ${y}px, 0)`;
      seg.style.transition =
        sheetTransition === "none" || !matchTransform
          ? "none"
          : `transform ${matchTransform[1]}`;
    };

    const bindSheet = () => {
      sheetObs?.disconnect();
      const sheet = mount.querySelector<HTMLElement>(".sheet");
      if (!sheet) return;
      sheetObs = new MutationObserver(apply);
      sheetObs.observe(sheet, {
        attributes: true,
        attributeFilter: ["style", "class"],
      });
      apply();
    };

    bindSheet();
    const mountObs = new MutationObserver(bindSheet);
    mountObs.observe(mount, { childList: true, subtree: true });

    const tick = () => {
      apply();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      mountObs.disconnect();
      sheetObs?.disconnect();
      seg.style.transform = "";
      seg.style.transition = "";
    };
  }, [enabled, mountRef, segmentRef]);
}

function ChantierMapSegmented({
  active,
  onChange,
  motionRef,
}: {
  active: number;
  onChange: (index: number) => void;
  motionRef?: RefObject<HTMLDivElement | null>;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef(0);
  const x = useSpring(0, CHANTIER_MAP_SEG_SPRING);
  const count = LIST_SHEET_SEGMENTS.length;

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    segmentRef.current = track.clientWidth / count;
    x.set(active * segmentRef.current);
  }, [active, count, x]);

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
      ref={motionRef}
      className="agenda-seg"
      role="tablist"
      aria-label="Filtrer les chantiers"
    >
      <div ref={trackRef} className="agenda-seg__track">
        <motion.div
          className="agenda-seg__capsule"
          style={{
            width: seg || `${100 / count}%`,
            x,
          }}
        />
        {LIST_SHEET_SEGMENTS.map((id, index) => {
          const isActive = index === active;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`agenda-seg__btn${isActive ? " agenda-seg__btn--active" : ""}`}
              onClick={() => onChange(index)}
            >
              {LIST_SHEET_SEGMENT_LABELS[id]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const SHEET_HOST = "chantier-fiche-sheet";
const SHEET_HOST_CSS = [
  `.${SHEET_HOST} .sheet{pointer-events:auto}`,
  `.${SHEET_HOST} .recall-title{display:none}`,
  `.${SHEET_HOST} .sheet,.${SHEET_HOST} .sheet::after,.${SHEET_HOST} .sheet-header{background:#F2F2F7}`,
  `.${SHEET_HOST} .sheet-header--elevated{background:rgba(242,242,247,.72)}`,
].join("");

function mapBottomInsetPx() {
  const h = typeof window !== "undefined" ? window.innerHeight : 800;
  return Math.round(h * 0.35 + 96);
}

function carouselFlyOffsetY() {
  return Math.round(mapBottomInsetPx() / 2);
}

/** Décalage pour centrer le repère dans la zone de carte au-dessus de la feuille détail. */
function detailOffsetY() {
  const h = window.innerHeight;
  const visible = h * (1 - DETAIL_HALF_RATIO);
  return Math.round(h / 2 - visible / 2);
}

/** Pont entre la top bar (hors provider) et le formulaire « Nouveau chantier ». */
let openNewChantierHandler: (() => void) | null = null;
let openHistoryHandler: (() => void) | null = null;

const ANNECY = { lat: 45.8992, lng: 6.1294 };
const GEOCODE_TIMEOUT_MS = 6000;

function geocodeAddress(address: string): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (window as any).mapkit;
    if (!mk?.Geocoder) {
      resolve(ANNECY);
      return;
    }
    let done = false;
    const finish = (v: { lat: number; lng: number }) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(v);
    };
    const timer = window.setTimeout(() => finish(ANNECY), GEOCODE_TIMEOUT_MS);
    try {
      new mk.Geocoder({ language: "fr-FR" }).lookup(
        address,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (error: unknown, data: any) => {
          const coord = data?.results?.[0]?.coordinate;
          if (error || !coord) {
            finish(ANNECY);
            return;
          }
          finish({ lat: coord.latitude, lng: coord.longitude });
        },
      );
    } catch {
      finish(ANNECY);
    }
  });
}

export const ChantierTopBar = forwardRef<HTMLDivElement>(
  function ChantierTopBar(_props, ref) {
    return (
      <header className="top-bar chantier-page__top-bar">
        <h1 className="top-bar__title">Chantier</h1>
        <div ref={ref} className="top-bar__motion">
        <div className="top-bar__pill">
          <button
            type="button"
            className="top-bar__btn"
            aria-label="Ajouter"
            onClick={(e) => {
              e.stopPropagation();
              openNewChantierHandler?.();
            }}
          >
            <PlusIcon
              className="top-bar__icon top-bar__icon--plus"
              aria-hidden
            />
          </button>
          <button
            type="button"
            className="top-bar__btn"
            aria-label="Historique"
            onClick={(e) => {
              e.stopPropagation();
              openHistoryHandler?.();
            }}
          >
            <History
              className="top-bar__icon top-bar__icon--plus"
              size={17}
              strokeWidth={2.5}
              aria-hidden
            />
          </button>
          <button type="button" className="top-bar__btn" aria-label="Plus">
            <EllipsisIcon
              className="top-bar__icon top-bar__icon--ellipsis"
              aria-hidden
            />
          </button>
        </div>
        </div>
      </header>
    );
  },
);

type ChantierPageProps = {
  headerRef: RefObject<HTMLElement | null>;
  /** Page montée mais cachée quand un autre onglet est actif. */
  active?: boolean;
};

function sortChantiers(chantiers: Chantier[]) {
  return [...chantiers].sort((a, b) => {
    const order = { "En retard": -1, "En cours": 0, "À venir": 1, Terminé: 2 };
    return order[a.status] - order[b.status] || a.title.localeCompare(b.title, "fr");
  });
}

type UserLoc = { lat: number; lng: number };

function distanceKm(a: UserLoc, b: UserLoc) {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function formatDistance(km: number) {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  return `${km.toFixed(1).replace(".", ",")} km`;
}

function ChantierInsetList({
  chantiers,
  onSelect,
  onCentered,
  interactive = true,
  scrollToId = null,
  resetKey = 0,
  userLoc = null,
}: {
  /** Position utilisateur : tri par distance + distance affichée sur les cartes. */
  userLoc?: UserLoc | null;
  scrollToId?: string | null;
  /** Change → retour à la première carte (sans déclencher de recentrage carte). */
  resetKey?: number;
  chantiers: Chantier[];
  onSelect: (c: Chantier) => void;
  onCentered: (c: Chantier) => void;
  interactive?: boolean;
}) {
  const { sorted, distanceLabels } = useMemo(() => {
    const labels = new Map<string, string>();
    if (!userLoc) {
      return { sorted: sortChantiers(chantiers), distanceLabels: labels };
    }
    const km = new Map<string, number>();
    for (const c of chantiers) {
      const d = distanceKm(userLoc, c);
      km.set(c.id, d);
      labels.set(c.id, formatDistance(d));
    }
    return {
      sorted: [...chantiers].sort(
        (a, b) => (km.get(a.id) ?? 0) - (km.get(b.id) ?? 0),
      ),
      distanceLabels: labels,
    };
  }, [chantiers, userLoc]);
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const centeredIdRef = useRef<string | null>(null);
  const scrollRaf = useRef<number | null>(null);

  const sheetScrollRef = useCallback(() => {
    const first = cardRefs.current.values().next().value as
      | HTMLButtonElement
      | undefined;
    return first?.closest<HTMLElement>(".sheet-content") ?? null;
  }, []);

  useEffect(() => {
    if (resetKey === 0) return undefined;
    const first = sorted[0];
    centeredIdRef.current = first ? first.id : null;
    const id = requestAnimationFrame(() => {
      const root = sheetScrollRef();
      if (root) root.scrollTop = 0;
      if (first) {
        cardRefs.current.get(first.id)?.scrollIntoView({
          behavior: "auto",
          block: "nearest",
        });
      }
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useEffect(() => {
    if (!scrollToId) return undefined;
    const id = requestAnimationFrame(() => {
      cardRefs.current.get(scrollToId)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
    return () => cancelAnimationFrame(id);
  }, [scrollToId]);

  const commitCentered = useCallback(() => {
    const root = sheetScrollRef();
    if (!root) return;
    const mid = root.scrollTop + root.clientHeight / 2;
    let bestId: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    sorted.forEach((c) => {
      const el = cardRefs.current.get(c.id);
      if (!el) return;
      const cardMid = el.offsetTop + el.offsetHeight / 2;
      const dist = Math.abs(cardMid - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = c.id;
      }
    });
    if (!bestId || bestId === centeredIdRef.current) return;
    centeredIdRef.current = bestId;
    const ch = sorted.find((x) => x.id === bestId);
    if (ch) onCentered(ch);
  }, [onCentered, sheetScrollRef, sorted]);

  useEffect(() => {
    const root = sheetScrollRef();
    if (!root) return undefined;

    const supportsScrollEnd = "onscrollend" in root;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const onScrollEnd = () => {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (interactive) commitCentered();
    };

    const onScrollFallback = () => {
      if (scrollRaf.current != null) return;
      scrollRaf.current = requestAnimationFrame(() => {
        scrollRaf.current = null;
      });
      if (supportsScrollEnd) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(onScrollEnd, 120);
    };

    root.addEventListener("scroll", onScrollFallback, { passive: true });
    if (supportsScrollEnd) {
      root.addEventListener("scrollend", onScrollEnd, { passive: true });
    }

    const boot = window.setTimeout(onScrollEnd, 0);

    return () => {
      window.clearTimeout(boot);
      if (debounceTimer) clearTimeout(debounceTimer);
      root.removeEventListener("scroll", onScrollFallback);
      if (supportsScrollEnd) root.removeEventListener("scrollend", onScrollEnd);
      if (scrollRaf.current != null) {
        cancelAnimationFrame(scrollRaf.current);
        scrollRaf.current = null;
      }
    };
  }, [commitCentered, interactive, sheetScrollRef, sorted.length]);

  if (sorted.length === 0) {
    return (
      <p
        style={{
          margin: "12px 20px 24px",
          fontSize: 17,
          color: "#8e8e93",
          textAlign: "center",
        }}
      >
        Aucun chantier
      </p>
    );
  }

  return (
    <ul className="chantier-sheet-list">
      {sorted.map((c) => (
        <ChantierCard
          key={c.id}
          variant="list"
          chantier={c}
          distanceLabel={distanceLabels.get(c.id) ?? null}
          onClick={() => {
            if (!interactive) return;
            onSelect(c);
          }}
          rowRef={(node) => {
            if (node) cardRefs.current.set(c.id, node);
            else cardRefs.current.delete(c.id);
          }}
        />
      ))}
    </ul>
  );
}

function ChantierPageContent({ headerRef, active = true }: ChantierPageProps) {
  const { chantiers } = useChantiers();
  const {
    open: openFiche,
    chantier: ficheChantier,
    close: closeFiche,
    openEmployee,
    closeEmployee,
    employeeId,
  } = useChantierFiche();
  const { members } = useTeam();
  const { addChantier } = useChantiers();
  const [newOpen, setNewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [topBarPill, setTopBarPill] = useState<HTMLElement | null>(null);
  const [listSegment, setListSegment] = useState<ListSheetSegment>("En cours");
  const [listResetKey, setListResetKey] = useState(0);
  const [userLoc, setUserLoc] = useState<UserLoc | null>(null);
  const [locDenied, setLocDenied] = useState(false);
  const locTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const placedIdRef = useRef<string | null>(null);
  const initialPlacedRef = useRef(false);

  const visibleChantiers = useMemo(
    () => chantiersForListSegment(chantiers, listSegment),
    [chantiers, listSegment],
  );

  const listChantiers = visibleChantiers;
  const [scrollToId, setScrollToId] = useState<string | null>(null);
  const employeeMember = useMemo(
    () =>
      employeeId ? members.find((m) => m.id === employeeId) ?? null : null,
    [employeeId, members],
  );
  const mapRef = useRef<MapApi>(null);
  const appleMapRef = useRef<AppleMapApi>(null);
  const [attribOpen, setAttribOpen] = useState(false);
  const [mapkitFailed, setMapkitFailed] = useState(false);
  const fittedRef = useRef(false);
  const listSheetHostRef = useRef<HTMLDivElement>(null);
  const segmentMotionRef = useRef<HTMLDivElement>(null);
  const pendingOpenChantierRef = useRef<Chantier | null>(null);
  const listMotionIntentRef = useRef<"to-off" | "to-on" | null>(null);
  const [closing, setClosing] = useState(false);
  const [listHidingForFiche, setListHidingForFiche] = useState(false);
  const [listSheetEpoch, setListSheetEpoch] = useState(0);
  const [sheetFlow, setSheetFlow] = useState<
    "idle" | "opening-list" | "closing-fiche" | "showing-list"
  >("idle");
  const reduceMotion = useReducedMotion() ?? false;
  const listSheetOffscreen =
    listHidingForFiche || Boolean(ficheChantier && !closing);
  const listSheetYTransition = reduceMotion ? MOTION_FADE : LIST_SHEET_Y_TRANSITION;
  const sheetTransitionBusy = sheetFlow !== "idle";
  const appPagesMount = useAppPagesMount();
  const mapPinSelectedId =
    ficheChantier && !closing ? ficheChantier.id : null;

  useChantierSegmentSheetSync(
    listSheetHostRef,
    segmentMotionRef,
    active && !listSheetOffscreen && sheetFlow === "idle",
  );

  const resetListSheetChrome = useCallback(() => {
    const seg = segmentMotionRef.current;
    if (seg) {
      seg.style.transform = "";
      seg.style.transition = "";
    }
    const mount = listSheetHostRef.current;
    const sheet = mount?.querySelector<HTMLElement>(".sheet");
    if (sheet && sheet.style.transition === "none") {
      sheet.style.transition = "";
    }
  }, []);

  const handleListSheetMotionComplete = useCallback(() => {
    const intent = listMotionIntentRef.current;
    if (
      intent === "to-off" &&
      sheetFlow === "opening-list" &&
      listSheetOffscreen &&
      pendingOpenChantierRef.current
    ) {
      const c = pendingOpenChantierRef.current;
      pendingOpenChantierRef.current = null;
      listMotionIntentRef.current = null;
      setListHidingForFiche(false);
      openFiche(c.id);
      setSheetFlow("idle");
      return;
    }
    if (intent === "to-on" && sheetFlow === "showing-list" && !listSheetOffscreen) {
      listMotionIntentRef.current = null;
      setSheetFlow("idle");
      setScrollToId(null);
      pendingOpenChantierRef.current = null;
      setListSheetEpoch((k) => k + 1);
      resetListSheetChrome();
    }
  }, [listSheetOffscreen, openFiche, resetListSheetChrome, sheetFlow]);

  const handleSheetDismissed = useCallback(() => {
    pendingOpenChantierRef.current = null;
    setListHidingForFiche(false);
    closeFiche();
    setClosing(false);
    listMotionIntentRef.current = "to-on";
    setSheetFlow("showing-list");
    resetListSheetChrome();
  }, [closeFiche, resetListSheetChrome]);

  const ficheUiOpen = Boolean(ficheChantier && !closing);

  useLayoutEffect(() => {
    if (!active) return;
    const header = headerRef.current?.closest("header.top-bar") as HTMLElement | null;
    if (!header) return;
    const motion = header.querySelector(".top-bar__motion") as HTMLElement | null;
    if (!ficheUiOpen) return;
    header.style.opacity = "0";
    header.style.pointerEvents = "none";
    if (motion) {
      motion.style.opacity = "0";
      motion.style.transform = "translateY(-8px) scale(0.96)";
      motion.style.pointerEvents = "none";
    }
  }, [active, ficheUiOpen, headerRef]);

  useEffect(() => {
    if (!active || ficheUiOpen) return undefined;
    let raf = 0;
    const keepTopBarVisible = () => {
      const header = headerRef.current?.closest("header.top-bar") as HTMLElement | null;
      const motion = header?.querySelector(".top-bar__motion") as HTMLElement | null;
      if (header) {
        header.style.opacity = "1";
        header.style.pointerEvents = "";
      }
      if (motion) {
        motion.style.opacity = "1";
        motion.style.transform = "";
        motion.style.pointerEvents = "";
      }
      raf = requestAnimationFrame(keepTopBarVisible);
    };
    raf = requestAnimationFrame(keepTopBarVisible);
    return () => cancelAnimationFrame(raf);
  }, [active, ficheUiOpen, headerRef]);

  useEffect(() => {
    if (!active) return undefined;
    const mount = listSheetHostRef.current;
    if (!mount) return undefined;

    const blockSheetDragFromLineTap = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (!target.closest("button.chantier-sheet-line__hit")) return;
      if (sheetTransitionBusy || closing || ficheChantier) {
        e.preventDefault();
      }
      e.stopPropagation();
    };

    mount.addEventListener("pointerdown", blockSheetDragFromLineTap, true);
    return () =>
      mount.removeEventListener("pointerdown", blockSheetDragFromLineTap, true);
  }, [
    active,
    closing,
    ficheChantier,
    listSheetEpoch,
    sheetTransitionBusy,
  ]);

  useEffect(() => {
    if (!reduceMotion) return undefined;
    if (sheetFlow !== "opening-list" || !listHidingForFiche) return undefined;
    const id = requestAnimationFrame(() => {
      if (pendingOpenChantierRef.current) handleListSheetMotionComplete();
    });
    return () => cancelAnimationFrame(id);
  }, [
    handleListSheetMotionComplete,
    listHidingForFiche,
    reduceMotion,
    sheetFlow,
  ]);

  useEffect(() => {
    const header = headerRef.current?.closest("header.top-bar");
    if (!header) return;
    const ellipsis = header.querySelector(".top-bar__pill")?.lastElementChild;
    if (ellipsis instanceof HTMLElement) ellipsis.style.display = "none";
    const pill = header.querySelector(".top-bar__pill");
    if (pill instanceof HTMLElement) setTopBarPill(pill);
    return () => {
      if (ellipsis instanceof HTMLElement) ellipsis.style.display = "";
      setTopBarPill(null);
    };
  }, [headerRef]);

  const getMapAnchors = useCallback((): ChantierMapAnchors => {
    if (ficheChantier) {
      return {
        topBar: headerRef.current,
        carousel: null,
        mapAreaBottom: window.innerHeight * (1 - DETAIL_HALF_RATIO),
      };
    }
    return {
      topBar: headerRef.current,
      carousel: listSheetHostRef.current,
    };
  }, [ficheChantier, headerRef]);

  const mapItems = useMemo(
    () =>
      listChantiers.map((c) => ({
        id: c.id,
        lat: c.lat,
        lng: c.lng,
        color: CHANTIER_STATUS_COLOR[c.status],
        label: c.title,
      })),
    [listChantiers],
  );

  useMapFichePinScale(
    ficheChantier?.id ?? null,
    closing,
    reduceMotion,
    mapkitFailed,
    mapItems.length,
  );

  const fitVisible = useCallback(
    (list: Chantier[]) => {
      if (list.length === 0) return;
      const pts = list.map((c) => ({ lat: c.lat, lng: c.lng }));
      const pad = { top: 72 + 44, bottom: mapBottomInsetPx() };
      if (!mapkitFailed) appleMapRef.current?.fit(pts, pad);
      else mapRef.current?.fit(pts, pad);
    },
    [mapkitFailed],
  );

  const handleLocate = useCallback(() => {
    appleMapRef.current?.locateUser((r: UserLocateResult) => {
      if (r === "denied") {
        setLocDenied(true);
        if (locTimerRef.current) clearTimeout(locTimerRef.current);
        locTimerRef.current = setTimeout(() => setLocDenied(false), 3500);
        return;
      }
      setLocDenied(false);
      setUserLoc(r);
      setListResetKey((k) => k + 1);
    });
  }, []);

  useEffect(
    () => () => {
      if (locTimerRef.current) clearTimeout(locTimerRef.current);
    },
    [],
  );

  const handleListSegmentChange = useCallback(
    (next: ListSheetSegment) => {
      setListSegment(next);
      setListResetKey((k) => k + 1);
      fitVisible(chantiersForListSegment(chantiers, next));
    },
    [chantiers, fitVisible],
  );

  useEffect(() => {
    const toFit = chantiersForListSegment(chantiers, listSegment);
    if (fittedRef.current || toFit.length === 0 || ficheChantier) return;
    if (!mapkitFailed) {
      fittedRef.current = true;
      return undefined;
    }
    const id = requestAnimationFrame(() => {
      mapRef.current?.fit(
        toFit.map((c) => ({ lat: c.lat, lng: c.lng })),
        { top: 72, bottom: mapBottomInsetPx() },
      );
      fittedRef.current = true;
    });
    return () => cancelAnimationFrame(id);
  }, [chantiers, listSegment, mapkitFailed, ficheChantier]);

  // Ouverture : un seul cadrage, direct, sur la première carte du carrousel.
  useEffect(() => {
    if (initialPlacedRef.current || mapkitFailed || ficheChantier) return;
    const first = sortChantiers(visibleChantiers)[0];
    if (!first) return;
    initialPlacedRef.current = true;
    placedIdRef.current = first.id;
    appleMapRef.current?.flyToChantier(first.lat, first.lng, getMapAnchors(), {
      instant: true,
    });
  }, [visibleChantiers, mapkitFailed, ficheChantier, getMapAnchors]);

  const handleMapkitUnavailable = useCallback(() => {
    fittedRef.current = false;
    setMapkitFailed(true);
  }, []);

  useLayoutEffect(() => {
    if (!active) return;
    const title = headerRef.current
      ?.closest(".top-bar")
      ?.querySelector(".top-bar__title") as HTMLElement | null;
    if (!title) return;
    title.style.transition = "color .25s ease, text-shadow .25s ease";
    title.style.color = "#ffffff";
    title.style.textShadow = "0 1px 4px rgba(0,0,0,.45)";
  }, [active, headerRef]);

  const flyToChantier = useCallback((c: Chantier) => {
    placedIdRef.current = c.id;
    const offsetY = carouselFlyOffsetY();
    if (!mapkitFailed) {
      appleMapRef.current?.flyToChantier(c.lat, c.lng, getMapAnchors());
      return;
    }
    mapRef.current?.flyTo(c.lat, c.lng, { offsetY });
  }, [getMapAnchors, mapkitFailed]);

  useEffect(() => {
    openNewChantierHandler = () => setNewOpen(true);
    openHistoryHandler = () => setHistoryOpen(true);
    return () => {
      openNewChantierHandler = null;
      openHistoryHandler = null;
    };
  }, []);

  const handleCreateChantier = useCallback(
    async (draft: NewChantierDraft) => {
      const { lat, lng } = await geocodeAddress(draft.adresse);
      const created = addChantier({ ...draft, lat, lng });
      setNewOpen(false);
      setScrollToId(created.id);
      flyToChantier(created);
    },
    [addChantier, flyToChantier],
  );

  const openChantier = useCallback(
    (c: Chantier) => {
      if (sheetFlow !== "idle" || closing || listHidingForFiche || ficheChantier) {
        return;
      }

      listMotionIntentRef.current = "to-off";
      setSheetFlow("opening-list");
      pendingOpenChantierRef.current = c;
      setListHidingForFiche(true);
      placedIdRef.current = c.id;
      setScrollToId(c.id);
      const offsetY = detailOffsetY();
      if (!mapkitFailed) {
        appleMapRef.current?.flyToChantier(c.lat, c.lng, {
          topBar: headerRef.current,
          carousel: null,
          mapAreaBottom: window.innerHeight * (1 - DETAIL_HALF_RATIO),
        });
      } else {
        mapRef.current?.flyTo(c.lat, c.lng, { offsetY });
      }
    },
    [
      closing,
      ficheChantier,
      headerRef,
      listHidingForFiche,
      mapkitFailed,
      sheetFlow,
    ],
  );

  const onCarouselCentered = useCallback(
    (c: Chantier) => {
      // Chantier déjà cadré à l'ouverture : pas de vol.
      if (placedIdRef.current === c.id) return;
      if (!ficheChantier) flyToChantier(c);
    },
    [ficheChantier, flyToChantier],
  );

  const closeNew = useCallback(() => setNewOpen(false), []);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);
  const startClosingFiche = useCallback(() => {
    if (sheetFlow === "closing-fiche" || sheetFlow === "opening-list") return;
    pendingOpenChantierRef.current = null;
    setListHidingForFiche(false);
    setSheetFlow("closing-fiche");
    setClosing(true);
  }, [sheetFlow]);
  const selectFromHistory = useCallback(
    (c: Chantier) => {
      setHistoryOpen(false);
      openChantier(c);
    },
    [openChantier],
  );

  const onMapSelect = useCallback(
    (id: string) => {
      const c = listChantiers.find((x) => x.id === id);
      if (c) openChantier(c);
    },
    [listChantiers, openChantier],
  );

  const attributionText = TILES.sat.attr;

  const listAppleSheet =
    active && appPagesMount ? (
      <motion.div
        key={listSheetEpoch}
        ref={listSheetHostRef}
        className={`${APP_PAGES_LIST_SHEET_MOUNT}${
          listSheetOffscreen ? ` ${APP_PAGES_LIST_SHEET_MOUNT}--pushed` : ""
        }`}
        initial={false}
        animate={{
          y: listSheetOffscreen ? "100%" : 0,
        }}
        transition={{
          y: listSheetYTransition,
        }}
        onAnimationComplete={handleListSheetMotionComplete}
        aria-hidden={listSheetOffscreen || undefined}
      >
        <style>{APP_PAGES_LIST_SHEET_CSS}</style>
        <style>{CHANTIER_MAP_SEG_CSS}</style>
        <ChantierMapSegmented
          motionRef={segmentMotionRef}
          active={Math.max(0, LIST_SHEET_SEGMENTS.indexOf(listSegment))}
          onChange={(index) => {
            const next = LIST_SHEET_SEGMENTS[index];
            if (next) handleListSegmentChange(next);
          }}
        />
        <AppleSheet
          title={LIST_SHEET_TITLE[listSegment]}
          headerRef={headerRef}
        >
          <ChantierInsetList
            chantiers={listChantiers}
            resetKey={listResetKey}
            userLoc={userLoc}
            onSelect={openChantier}
            onCentered={onCarouselCentered}
            interactive={!ficheChantier && !sheetTransitionBusy}
            scrollToId={scrollToId}
          />
        </AppleSheet>
      </motion.div>
    ) : null;

  const reglagesButton =
    topBarPill &&
    createPortal(
      <button
        type="button"
        className="top-bar__btn"
        aria-label="Réglages"
        onPointerUp={(e) => {
          e.stopPropagation();
          setReglagesOpen(true);
        }}
      >
        <EllipsisIcon
          className="top-bar__icon top-bar__icon--ellipsis"
          aria-hidden
        />
      </button>,
      topBarPill,
    );

  return (
    <>
      {reglagesButton}
      {listAppleSheet && appPagesMount
        ? createPortal(listAppleSheet, appPagesMount)
        : null}
      <div className="chantier-map-root" style={{ background: "#E5E5EA" }}>
        {mapkitFailed ? (
          <ChMap
            ref={mapRef}
            items={mapItems}
            selected={mapPinSelectedId}
            layer="sat"
            me={null}
            initial={{ lat: 45.8992, lng: 6.1294, zoom: 12 }}
            onSelect={onMapSelect}
          />
        ) : (
          <AppleMap
            ref={appleMapRef}
            items={mapItems}
            selected={mapPinSelectedId}
            layer="sat"
            me={null}
            initial={{ lat: 45.8992, lng: 6.1294, zoom: 12 }}
            onSelect={onMapSelect}
            onUnavailable={handleMapkitUnavailable}
            active={active}
          />
        )}
      </div>
      <button
        type="button"
        className="chantier-map__attrib-btn"
        aria-label="Attribution carte"
        aria-expanded={attribOpen}
        onClick={() => setAttribOpen((o) => !o)}
      >
        i
      </button>
      {attribOpen ? (
        <div
          className="chantier-map__attrib-panel"
          role="dialog"
          aria-label="Attribution"
        >
          <p>{attributionText}</p>
        </div>
      ) : null}
      {!mapkitFailed ? (
        <motion.div
          initial={false}
          animate={
            ficheChantier && !closing
              ? { opacity: 0, y: 24 }
              : { opacity: 1, y: 0 }
          }
          transition={CAROUSEL_FADE}
          style={{
            position: "fixed",
            right: 16,
            top: MAP_CONTROLS_TOP,
            zIndex: 5,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-end",
            gap: 8,
            pointerEvents: ficheChantier ? "none" : "auto",
          }}
        >
          {locDenied ? (
            <div
              role="status"
              style={{
                padding: "8px 12px",
                borderRadius: 12,
                background: "#FFFFFF",
                boxShadow: "0 2px 8px rgba(0, 0, 0, 0.15)",
                fontSize: 14,
                fontWeight: 500,
                color: "#000",
              }}
            >
              Active la localisation dans Réglages
            </div>
          ) : null}
          <button
            type="button"
            aria-label="Ma position"
            onClick={handleLocate}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 44,
              height: 44,
              margin: 0,
              padding: 0,
              border: "none",
              borderRadius: "50%",
              background: "#FFFFFF",
              boxShadow: "0 2px 8px rgba(0, 0, 0, 0.15)",
              color: "#007AFF",
              cursor: "pointer",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            <Navigation size={20} strokeWidth={2.2} fill="#007AFF" aria-hidden />
          </button>
        </motion.div>
      ) : null}
      {ficheChantier ? (
        <div
          className={SHEET_HOST}
          role="dialog"
          aria-label={ficheChantier.title}
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 10,
            pointerEvents: "none",
          }}
        >
          <style>{SHEET_HOST_CSS}</style>
          <AppleSheet
            title=""
            headerRef={headerRef}
            openTop={DETAIL_HALF_RATIO}
            animateIn
            closing={closing}
            onDismiss={handleSheetDismissed}
          >
            <ChantierFiche
              chantier={ficheChantier}
              onOpenEmployee={openEmployee}
              onClose={startClosingFiche}
            />
          </AppleSheet>
        </div>
      ) : null}
      <ModalSheet
        open={newOpen}
        onClose={closeNew}
        title=""
        headerBackground="#F2F2F7"
      >
        {newOpen ? (
          <NewChantier
            onClose={closeNew}
            onSave={handleCreateChantier}
          />
        ) : null}
      </ModalSheet>
      <ModalSheet
        open={historyOpen}
        onClose={closeHistory}
        title=""
        headerBackground="#F2F2F7"
      >
        {historyOpen ? (
          <ChantierHistory
            chantiers={chantiers}
            onClose={closeHistory}
            onSelect={selectFromHistory}
          />
        ) : null}
      </ModalSheet>
      <PushPage
        open={!!employeeMember}
        onClose={closeEmployee}
        title=""
        transparentHeader
      >
        {employeeMember ? (
          <EmployeeFiche
            member={employeeMember}
            onClose={closeEmployee}
          />
        ) : null}
      </PushPage>
      <PushPage
        open={reglagesOpen}
        onClose={() => setReglagesOpen(false)}
        title=""
        transparentHeader
      >
        {reglagesOpen ? <ReglagesChantier /> : null}
      </PushPage>
    </>
  );
}

export function ChantierPage({ headerRef, active = true }: ChantierPageProps) {
  return (
    <ChantiersProvider>
      <ChantierFicheProvider>
        <ChantierPageContent headerRef={headerRef} active={active} />
      </ChantierFicheProvider>
    </ChantiersProvider>
  );
}