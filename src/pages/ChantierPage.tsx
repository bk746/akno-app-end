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
import { History, Navigation, Search, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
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

const LIST_SHEET_HOST = "chantier-list-sheet-host";

/** Bord haut de la feuille détail à l'ouverture (fraction de l'écran). */
const DETAIL_HALF_RATIO = 0.5;
const CAROUSEL_FADE = { duration: 0.22, ease: "easeOut" } as const;
const MAP_CONTROLS_TOP =
  "calc(env(safe-area-inset-top, 0px) + 6px + 44px + 8px)";

type ListSheetSegment = "En cours" | "En retard" | "Terminé" | "Tous";

const LIST_SHEET_SEGMENTS: ListSheetSegment[] = [
  "En cours",
  "En retard",
  "Terminé",
  "Tous",
];

const LIST_SHEET_SEGMENT_LABELS: Record<ListSheetSegment, string> = {
  "En cours": "En cours",
  "En retard": "En retard",
  Terminé: "Terminés",
  Tous: "Tous",
};

const LIST_SHEET_TITLE: Record<ListSheetSegment, string> = {
  "En cours": "Chantiers en cours",
  "En retard": "Chantiers en retard",
  Terminé: "Chantiers terminés",
  Tous: "Tous les chantiers",
};

const LIST_SHEET_TOOLBAR_CSS = `
.chantier-list-sheet__search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  margin: 0 16px 10px;
  padding: 0 10px;
  border-radius: 10px;
  background: rgba(118, 118, 128, 0.12);
  box-sizing: border-box;
}
.chantier-list-sheet__search-icon {
  flex: none;
  color: #8e8e93;
}
.chantier-list-sheet__search input {
  flex: 1;
  border: none;
  background: transparent;
  font-size: 17px;
  outline: none;
  min-width: 0;
  color: #000;
  font-family: inherit;
}
.chantier-list-sheet__search input::placeholder {
  color: rgba(60, 60, 67, 0.4);
}
.chantier-list-sheet__search input::-webkit-search-cancel-button {
  display: none;
}
.chantier-list-sheet__search-clear {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: rgba(120, 120, 128, 0.35);
  color: rgba(60, 60, 67, 0.75);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.chantier-list-sheet__segmented {
  position: relative;
  display: flex;
  gap: 0;
  height: 32px;
  margin: 0 16px 8px;
  padding: 2px;
  box-sizing: border-box;
  border-radius: 9px;
  background: rgba(118, 118, 128, 0.12);
}
.chantier-list-sheet__segmented-btn {
  position: relative;
  z-index: 1;
  flex: 1;
  margin: 0;
  padding: 0 4px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: #000;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  font-family: inherit;
}
.chantier-list-sheet__segmented-thumb {
  position: absolute;
  z-index: 0;
  left: 2px;
  top: 2px;
  bottom: 2px;
  width: calc(25% - 1.5px);
  border-radius: 7px;
  background: #fff;
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.12),
    0 0.5px 1px rgba(0, 0, 0, 0.08);
  pointer-events: none;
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
  if (segment === "Tous") return list;
  return list.filter((c) => getStatus(c) === segment);
}

function chantierMatchesSearch(c: Chantier, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("fr");
  if (!q) return true;
  const hay = [c.title, c.client, c.adresse, c.address]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("fr");
  return hay.includes(q);
}

function filterChantiersSearch(list: Chantier[], query: string): Chantier[] {
  if (!query.trim()) return list;
  return list.filter((c) => chantierMatchesSearch(c, query));
}

function ChantierListSheetToolbar({
  query,
  onQueryChange,
  segment,
  onSegmentChange,
  reduceMotion,
}: {
  query: string;
  onQueryChange: (q: string) => void;
  segment: ListSheetSegment;
  onSegmentChange: (s: ListSheetSegment) => void;
  reduceMotion: boolean;
}) {
  const segmentIndex = LIST_SHEET_SEGMENTS.indexOf(segment);
  const thumbTransition = reduceMotion ? MOTION_FADE : MOTION_SPRING_STANDARD;

  return (
    <>
      <style>{LIST_SHEET_TOOLBAR_CSS}</style>
      <label className="chantier-list-sheet__search">
        <Search
          size={17}
          strokeWidth={2.2}
          className="chantier-list-sheet__search-icon"
          aria-hidden
        />
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Rechercher"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        {query.length > 0 ? (
          <button
            type="button"
            className="chantier-list-sheet__search-clear"
            aria-label="Effacer la recherche"
            onClick={() => onQueryChange("")}
          >
            <X size={12} strokeWidth={2.5} aria-hidden />
          </button>
        ) : null}
      </label>
      <div
        className="chantier-list-sheet__segmented"
        role="tablist"
        aria-label="Filtrer les chantiers"
      >
        <motion.div
          className="chantier-list-sheet__segmented-thumb"
          initial={false}
          animate={{
            x:
              segmentIndex <= 0
                ? 0
                : `calc(${segmentIndex * 100}% + ${segmentIndex}px)`,
          }}
          transition={thumbTransition}
        />
        {LIST_SHEET_SEGMENTS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={segment === id}
            className="chantier-list-sheet__segmented-btn"
            onClick={() => onSegmentChange(id)}
          >
            {LIST_SHEET_SEGMENT_LABELS[id]}
          </button>
        ))}
      </div>
    </>
  );
}

const SHEET_HOST = "chantier-fiche-sheet";
const SHEET_HOST_CSS = [
  `.${SHEET_HOST} .sheet{pointer-events:auto}`,
  `.${SHEET_HOST} .recall-title{display:none}`,
  `.${SHEET_HOST} .sheet,.${SHEET_HOST} .sheet::after,.${SHEET_HOST} .sheet-header{background:#F2F2F7}`,
  `.${SHEET_HOST} .sheet-header--elevated{background:rgba(242,242,247,.72)}`,
].join("");

function resetTopBar(bar: HTMLElement | null) {
  if (!bar) return;
  bar.style.transition = "opacity 0.3s ease, transform 0.3s ease";
  bar.style.opacity = "";
  bar.style.transform = "";
  bar.style.pointerEvents = "";
}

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
  const [listSearch, setListSearch] = useState("");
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

  const listChantiers = useMemo(
    () => filterChantiersSearch(visibleChantiers, listSearch),
    [visibleChantiers, listSearch],
  );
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
  const [closing, setClosing] = useState(false);
  const reduceMotion = useReducedMotion() ?? false;
  const listSheetPushed = Boolean(ficheChantier && !closing);
  const listSheetTransition = reduceMotion ? MOTION_FADE : MOTION_SPRING_STANDARD;
  const mapPinSelectedId =
    ficheChantier && !closing ? ficheChantier.id : null;

  const handleSheetDismissed = useCallback(() => {
    closeFiche();
    setClosing(false);
  }, [closeFiche]);

  useEffect(() => {
    if (active && !ficheChantier) resetTopBar(headerRef.current);
  }, [active, ficheChantier, headerRef]);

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

  const handleListSearchChange = useCallback((q: string) => {
    setListSearch(q);
    setListResetKey((k) => k + 1);
  }, []);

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
      openFiche(c.id);
    },
    [headerRef, mapkitFailed, openFiche],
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
  const startClosingFiche = useCallback(() => setClosing(true), []);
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
      <motion.div
        ref={listSheetHostRef}
        className={`${LIST_SHEET_HOST}${listSheetPushed ? ` ${LIST_SHEET_HOST}--pushed` : ""}`}
        initial={false}
        animate={{
          y: listSheetPushed ? "100%" : 0,
          opacity: listSheetPushed ? 0 : 1,
        }}
        transition={listSheetTransition}
        aria-hidden={listSheetPushed || undefined}
      >
        <AppleSheet
          title={LIST_SHEET_TITLE[listSegment]}
          headerRef={headerRef}
        >
          <ChantierListSheetToolbar
            query={listSearch}
            onQueryChange={handleListSearchChange}
            segment={listSegment}
            onSegmentChange={handleListSegmentChange}
            reduceMotion={reduceMotion}
          />
          <ChantierInsetList
            chantiers={listChantiers}
            resetKey={listResetKey}
            userLoc={userLoc}
            onSelect={openChantier}
            onCentered={onCarouselCentered}
            interactive={!ficheChantier}
            scrollToId={scrollToId}
          />
        </AppleSheet>
      </motion.div>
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