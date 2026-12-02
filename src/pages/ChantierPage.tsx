import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { History, Navigation, Settings } from "lucide-react";
import { motion } from "motion/react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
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
import {
  CHANTIER_FILTER_IDS,
  ChantierFilters,
  type ChantierFilterId,
} from "../components/ChantierFilters/ChantierFilters";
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

const CAROUSEL_CARD_WIDTH = "calc(100vw - 64px)";
/** Bord haut de la feuille détail à l'ouverture (fraction de l'écran). */
const DETAIL_HALF_RATIO = 0.5;
const CAROUSEL_FADE = { duration: 0.22, ease: "easeOut" } as const;
const FILTER_STORAGE_KEY = "akno-chantier-filter";
const FILTER_BAR_TOP =
  "calc(env(safe-area-inset-top, 0px) + 6px + 44px + 8px)";

/** Liste carte / carrousel selon la pastille (Tous = actifs, hors Terminé). */
function chantiersForFilter(
  list: Chantier[],
  filter: ChantierFilterId,
): Chantier[] {
  if (filter === "all") {
    return list.filter((c) => getStatus(c) !== "Terminé");
  }
  return list.filter((c) => getStatus(c) === filter);
}

function readStoredFilter(): ChantierFilterId {
  try {
    const v = localStorage.getItem(FILTER_STORAGE_KEY);
    if (v && (CHANTIER_FILTER_IDS as string[]).includes(v)) {
      return v as ChantierFilterId;
    }
  } catch {
    /* ignore */
  }
  return "all";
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
  return Math.round(96 + 200 + 40 + 24);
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

type CarouselItemProps = {
  chantier: Chantier;
  distanceLabel: string | null;
  onSelect: (c: Chantier) => void;
};

/** Carte du carrousel : ne se re-rend que si ses données changent. */
const CarouselItem = memo(function CarouselItem({
  chantier,
  distanceLabel,
  onSelect,
}: CarouselItemProps) {
  const shown = useMemo(
    () =>
      distanceLabel
        ? { ...chantier, client: `${chantier.client} · ${distanceLabel}` }
        : chantier,
    [chantier, distanceLabel],
  );
  const handleClick = useCallback(
    () => onSelect(chantier),
    [onSelect, chantier],
  );
  return <ChantierCard chantier={shown} onClick={handleClick} />;
});

function ChantierFloatingCarousel({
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
  const activeIndexRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const centeredIdRef = useRef<string | null>(null);
  const scrollRaf = useRef<number | null>(null);
  const [activeIndex, setActiveIndexState] = useState(0);
  /** N'appelle setState que si l'index change réellement. */
  const setActiveIndex = useCallback((index: number) => {
    if (activeIndexRef.current === index) return;
    activeIndexRef.current = index;
    setActiveIndexState(index);
  }, []);

  useEffect(() => {
    if (resetKey === 0) return undefined;
    const first = sorted[0];
    centeredIdRef.current = first ? first.id : null;
    setActiveIndex(0);
    const id = requestAnimationFrame(() => {
      if (!first) return;
      cardRefs.current.get(first.id)?.scrollIntoView({
        behavior: "auto",
        inline: "center",
        block: "nearest",
      });
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useEffect(() => {
    if (!scrollToId) return undefined;
    const id = requestAnimationFrame(() => {
      cardRefs.current.get(scrollToId)?.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    });
    return () => cancelAnimationFrame(id);
  }, [scrollToId]);

  const measureCentered = useCallback(() => {
    const root = scrollRef.current;
    if (!root) return null;
    const mid = root.scrollLeft + root.clientWidth / 2;
    let bestId: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    let bestIndex = 0;
    sorted.forEach((c, index) => {
      const el = cardRefs.current.get(c.id);
      if (!el) return;
      const cardMid = el.offsetLeft + el.offsetWidth / 2;
      const dist = Math.abs(cardMid - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = c.id;
        bestIndex = index;
      }
    });
    return { bestId, bestIndex };
  }, [sorted]);

  const updatePagination = useCallback(() => {
    const hit = measureCentered();
    if (hit) setActiveIndex(hit.bestIndex);
  }, [measureCentered, setActiveIndex]);

  const commitCentered = useCallback(() => {
    const hit = measureCentered();
    if (!hit?.bestId) return;
    setActiveIndex(hit.bestIndex);
    if (hit.bestId === centeredIdRef.current) return;
    centeredIdRef.current = hit.bestId;
    const ch = sorted.find((x) => x.id === hit.bestId);
    if (ch) onCentered(ch);
  }, [measureCentered, onCentered, setActiveIndex, sorted]);

  useEffect(() => {
    const styleId = "chantier-carousel-scrollbar";
    if (!document.getElementById(styleId)) {
      const style = document.createElement("style");
      style.id = styleId;
      style.textContent =
        ".chantier-carousel-scroll::-webkit-scrollbar{display:none;width:0;height:0}";
      document.head.appendChild(style);
    }
  }, []);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return undefined;

    const supportsScrollEnd = "onscrollend" in root;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const onScrollForDots = () => {
      if (scrollRaf.current != null) return;
      scrollRaf.current = requestAnimationFrame(() => {
        scrollRaf.current = null;
        updatePagination();
      });
    };

    const onScrollEnd = () => {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      commitCentered();
    };

    const onScrollFallback = () => {
      onScrollForDots();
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
  }, [commitCentered, updatePagination]);

  return (
    <div
      style={{
        pointerEvents: interactive ? "auto" : "none",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 10,
        width: "100%",
        willChange: "transform",
      }}
    >
      <div
        ref={scrollRef}
        style={{
          display: "flex",
          gap: 12,
          width: "100%",
          maxWidth: "100%",
          boxSizing: "border-box",
          overflowX: "auto",
          overflowY: "hidden",
          scrollSnapType: "x mandatory",
          scrollPaddingInline: 24,
          WebkitOverflowScrolling: "touch",
          paddingInline: 24,
          scrollbarWidth: "none",
          msOverflowStyle: "none",
          contain: "layout paint",
        }}
        className="chantier-carousel-scroll"
      >
        <div aria-hidden style={{ flex: "0 0 24px", width: 24, flexShrink: 0 }} />
        {sorted.map((c) => (
          <div
            key={c.id}
            ref={(node) => {
              if (node) cardRefs.current.set(c.id, node);
              else cardRefs.current.delete(c.id);
            }}
            style={{
              flex: `0 0 ${CAROUSEL_CARD_WIDTH}`,
              width: CAROUSEL_CARD_WIDTH,
              scrollSnapAlign: "center",
              scrollSnapStop: "always",
            }}
          >
            <CarouselItem
              chantier={c}
              distanceLabel={distanceLabels.get(c.id) ?? null}
              onSelect={onSelect}
            />
          </div>
        ))}
        <div aria-hidden style={{ flex: "0 0 24px", width: 24, flexShrink: 0 }} />
      </div>
      <div
        role="tablist"
        aria-label="Chantiers"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
        }}
      >
        {sorted.map((c, i) => (
          <span
            key={c.id}
            role="tab"
            aria-selected={i === activeIndex}
            aria-label={c.title}
            style={{
              display: "block",
              width: i === activeIndex ? 18 : 6,
              height: 6,
              borderRadius: 999,
              background: "#FFFFFF",
              opacity: i === activeIndex ? 1 : 0.45,
              transition: "width 0.25s ease, opacity 0.25s ease",
              boxShadow: "0 1px 4px rgba(0,0,0,0.25)",
            }}
          />
        ))}
      </div>
    </div>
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
  const [filter, setFilter] = useState<ChantierFilterId>(readStoredFilter);
  const [carouselResetKey, setCarouselResetKey] = useState(0);
  const [userLoc, setUserLoc] = useState<UserLoc | null>(null);
  const [locDenied, setLocDenied] = useState(false);
  const locTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const placedIdRef = useRef<string | null>(null);
  const initialPlacedRef = useRef(false);

  const visibleChantiers = useMemo(
    () => chantiersForFilter(chantiers, filter),
    [chantiers, filter],
  );

  const filterCounts = useMemo(() => {
    const counts = {
      all: chantiers.filter((c) => getStatus(c) !== "Terminé").length,
    } as Record<ChantierFilterId, number>;
    for (const id of CHANTIER_FILTER_IDS) {
      if (id !== "all") {
        counts[id] = chantiers.filter((c) => getStatus(c) === id).length;
      }
    }
    return counts;
  }, [chantiers]);
  const [scrollToId, setScrollToId] = useState<string | null>(null);
  const employeeMember = useMemo(
    () =>
      employeeId ? members.find((m) => m.id === employeeId) ?? null : null,
    [employeeId, members],
  );
  const mapRef = useRef<MapApi>(null);
  const appleMapRef = useRef<AppleMapApi>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [attribOpen, setAttribOpen] = useState(false);
  const [mapkitFailed, setMapkitFailed] = useState(false);
  const fittedRef = useRef(false);
  const carouselDockRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);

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
      carousel: carouselDockRef.current,
    };
  }, [ficheChantier, headerRef]);

  const mapItems = useMemo(
    () =>
      visibleChantiers.map((c) => ({
        id: c.id,
        lat: c.lat,
        lng: c.lng,
        color: CHANTIER_STATUS_COLOR[c.status],
        label: c.title,
      })),
    [visibleChantiers],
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
      setSelectedId(null);
      setCarouselResetKey((k) => k + 1);
    });
  }, []);

  useEffect(
    () => () => {
      if (locTimerRef.current) clearTimeout(locTimerRef.current);
    },
    [],
  );

  const handleFilterChange = useCallback(
    (next: ChantierFilterId) => {
      setFilter(next);
      try {
        localStorage.setItem(FILTER_STORAGE_KEY, next);
      } catch {
        /* ignore */
      }
      setSelectedId(null);
      setCarouselResetKey((k) => k + 1);
      fitVisible(chantiersForFilter(chantiers, next));
    },
    [chantiers, fitVisible],
  );

  useEffect(() => {
    const toFit = chantiersForFilter(chantiers, filter);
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
  }, [chantiers, filter, mapkitFailed, ficheChantier]);

  // Ouverture : un seul cadrage, direct, sur la première carte du carrousel.
  useEffect(() => {
    if (initialPlacedRef.current || mapkitFailed || ficheChantier) return;
    const first = sortChantiers(visibleChantiers)[0];
    if (!first) return;
    initialPlacedRef.current = true;
    placedIdRef.current = first.id;
    setSelectedId(first.id);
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
    setSelectedId(c.id);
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
      setFilter("all");
      try {
        localStorage.setItem(FILTER_STORAGE_KEY, "all");
      } catch {
        /* ignore */
      }
      setNewOpen(false);
      setScrollToId(created.id);
      flyToChantier(created);
    },
    [addChantier, flyToChantier],
  );

  const openChantier = useCallback(
    (c: Chantier) => {
      placedIdRef.current = c.id;
      setSelectedId(c.id);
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
      const c = chantiers.find((x) => x.id === id);
      if (c) openChantier(c);
    },
    [chantiers, openChantier],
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
        <Settings
          className="top-bar__icon"
          size={22}
          strokeWidth={2.2}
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
            selected={selectedId}
            layer="sat"
            me={null}
            initial={{ lat: 45.8992, lng: 6.1294, zoom: 12 }}
            onSelect={onMapSelect}
          />
        ) : (
          <AppleMap
            ref={appleMapRef}
            items={mapItems}
            selected={selectedId}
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
      <motion.div
        initial={false}
        animate={
          ficheChantier && !closing ? { opacity: 0, y: -8 } : { opacity: 1, y: 0 }
        }
        transition={CAROUSEL_FADE}
        style={{
          position: "fixed",
          top: FILTER_BAR_TOP,
          left: 0,
          right: 0,
          zIndex: 5,
          pointerEvents: ficheChantier ? "none" : "auto",
        }}
      >
        <ChantierFilters
          value={filter}
          onChange={handleFilterChange}
          counts={filterCounts}
        />
      </motion.div>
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
            bottom: "calc(96px + 160px + 12px + env(safe-area-inset-bottom, 0px))",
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
        ref={carouselDockRef}
        initial={false}
        animate={ficheChantier && !closing ? { opacity: 0, y: 24 } : { opacity: 1, y: 0 }}
        transition={CAROUSEL_FADE}
        aria-hidden={ficheChantier ? true : undefined}
        style={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: "calc(96px + env(safe-area-inset-bottom, 0px))",
          zIndex: 5,
          pointerEvents: "none",
          width: "100%",
          maxWidth: "100%",
          boxSizing: "border-box",
        }}
      >
        <ChantierFloatingCarousel
          chantiers={visibleChantiers}
          resetKey={carouselResetKey}
          userLoc={userLoc}
          onSelect={openChantier}
          onCentered={onCarouselCentered}
          interactive={!ficheChantier}
          scrollToId={scrollToId}
        />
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