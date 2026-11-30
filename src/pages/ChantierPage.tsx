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
import { Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import { ChantierCard } from "../components/ChantierCard";
import ChMap, {
  TILES,
  type MapApi,
} from "../components/ChantierMap/ChMap";
import AppleMap, {
  type AppleMapApi,
  type ChantierMapAnchors,
} from "../components/ChantierMap/AppleMap";
import {
  ChantierFiche,
  ChantierFicheProvider,
  useChantierFiche,
} from "../components/ChantierFiche/ChantierFiche";
import {
  CHANTIER_STATUS_COLOR,
  ChantiersProvider,
  useChantiers,
  type Chantier,
} from "../store/chantiers";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import "../components/ChantierMap/ChantierMap.css";
import "./ChantierPage.css";

const CAROUSEL_CARD_WIDTH = "calc(100vw - 64px)";
/** Bord haut de la feuille détail (aligné sur la position d'ouverture). */
const DETAIL_HALF_RATIO = 0.5;
const CAROUSEL_FADE = { duration: 0.22, ease: "easeOut" } as const;
/** Position CSS de AppleSheet (`.sheet { top: 65% }`, verrouillé). */
const APPLE_SHEET_LOW_TOP = 0.65;
/** Bord haut cible au tap sur une carte. */
const CHANTIER_SHEET_OPEN_TOP = 0.5;
const SHEET_SNAP_MS = 450;
const SYNTHETIC_POINTER_ID = 9_731;
const SHEET_CLOSE_THRESHOLD_PX = 24;
const SHEET_SPRING = {
  type: "spring",
  stiffness: 320,
  damping: 34,
  mass: 0.9,
} as const;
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

function readSheetTranslateY(sheet: HTMLElement): number | null {
  const m = sheet.style.transform.match(
    /translate3d\(\s*0(?:px)?\s*,\s*(-?[\d.]+)px/,
  );
  if (!m) return null;
  const y = parseFloat(m[1]);
  return Number.isFinite(y) ? y : null;
}

function dragAppleSheetBy(grabber: HTMLElement, dy: number) {
  const r = grabber.getBoundingClientRect();
  const base: PointerEventInit = {
    pointerId: SYNTHETIC_POINTER_ID,
    pointerType: "touch",
    isPrimary: true,
    bubbles: true,
    cancelable: true,
    clientX: r.left + r.width / 2,
  };
  const y0 = r.top + r.height / 2;
  grabber.dispatchEvent(
    new PointerEvent("pointerdown", { ...base, clientY: y0 }),
  );
  grabber.dispatchEvent(
    new PointerEvent("pointermove", { ...base, clientY: y0 + dy }),
  );
  grabber.dispatchEvent(
    new PointerEvent("pointerup", { ...base, clientY: y0 + dy }),
  );
}

function snapChantierSheetToHalf(host: HTMLDivElement) {
  const sheet = host.querySelector<HTMLElement>(".sheet");
  const grabber = sheet?.querySelector<HTMLElement>(".sheet-grabber");
  if (!sheet || !grabber) return;

  const hostH = host.getBoundingClientRect().height;
  const targetY = (CHANTIER_SHEET_OPEN_TOP - APPLE_SHEET_LOW_TOP) * hostH;
  const currentY = readSheetTranslateY(sheet) ?? 0;
  const dy = targetY - currentY;
  if (Number.isFinite(dy) && Math.abs(dy) > 2) dragAppleSheetBy(grabber, dy);
}

function ChantierSheetHalfOpenController({
  hostRef,
  entranceReady,
  onClose,
}: {
  hostRef: RefObject<HTMLDivElement | null>;
  entranceReady: boolean;
  onClose: () => void;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!entranceReady) return undefined;
    const host = hostRef.current;
    const sheet = host?.querySelector<HTMLElement>(".sheet");
    if (!host || !sheet) return undefined;

    let lastY = readSheetTranslateY(sheet) ?? 0;
    let closeWatchEnabled = false;
    let closed = false;

    const enableCloseWatch = () => {
      lastY = readSheetTranslateY(sheet) ?? 0;
      closeWatchEnabled = lastY < -SHEET_CLOSE_THRESHOLD_PX;
    };

    const snapTimer = window.setTimeout(() => {
      snapChantierSheetToHalf(host);
      window.setTimeout(enableCloseWatch, SHEET_SNAP_MS + 16);
    }, 0);

    const observer = new MutationObserver(() => {
      if (!closeWatchEnabled || closed) return;
      if (sheet.classList.contains("sheet--dragging")) return;
      const y = readSheetTranslateY(sheet);
      if (y == null) return;
      if (
        y >= -1 &&
        lastY < -SHEET_CLOSE_THRESHOLD_PX &&
        !sheet.classList.contains("sheet--animating")
      ) {
        closed = true;
        onCloseRef.current();
        return;
      }
      lastY = y;
    });
    observer.observe(sheet, {
      attributes: true,
      attributeFilter: ["style", "class"],
    });

    return () => {
      window.clearTimeout(snapTimer);
      observer.disconnect();
    };
  }, [entranceReady, hostRef]);

  return null;
}

function ChantierFicheSheetLayer({
  chantier,
  headerRef,
  onClose,
  onOpenEmployee,
}: {
  chantier: Chantier;
  headerRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onOpenEmployee: (member: import("../store/team").TeamMember) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [entranceReady, setEntranceReady] = useState(false);
  const keepOpenRef = useRef(true);

  useEffect(() => {
    keepOpenRef.current = true;
    setEntranceReady(false);
  }, [chantier.id]);

  return (
    <motion.div
      ref={hostRef}
      key="chantier-fiche-sheet"
      className={SHEET_HOST}
      role="dialog"
      aria-label={chantier.title}
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      exit={{ y: "100%" }}
      transition={SHEET_SPRING}
      onAnimationComplete={() => {
        if (keepOpenRef.current) setEntranceReady(true);
      }}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 10,
        pointerEvents: "none",
      }}
    >
      <style>{SHEET_HOST_CSS}</style>
      <AppleSheet title="" headerRef={headerRef}>
        <ChantierFiche
          chantier={chantier}
          onOpenEmployee={onOpenEmployee}
          onClose={onClose}
        />
      </AppleSheet>
      <ChantierSheetHalfOpenController
        hostRef={hostRef}
        entranceReady={entranceReady}
        onClose={onClose}
      />
    </motion.div>
  );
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

export const ChantierTopBar = forwardRef<HTMLElement>(
  function ChantierTopBar(_props, ref) {
    return (
      <header ref={ref} className="top-bar chantier-page__top-bar">
        <h1 className="top-bar__title">Chantier</h1>
        <div className="top-bar__pill">
          <button
            type="button"
            className="top-bar__btn"
            aria-label="Ajouter"
          >
            <PlusIcon
              className="top-bar__icon top-bar__icon--plus"
              aria-hidden
            />
          </button>
          <button type="button" className="top-bar__btn" aria-label="Rechercher">
            <Search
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
      </header>
    );
  },
);

type ChantierPageProps = {
  headerRef: RefObject<HTMLElement | null>;
};

function sortChantiers(chantiers: Chantier[]) {
  return [...chantiers].sort((a, b) => {
    const order = { "En cours": 0, "À venir": 1, Terminé: 2 };
    return order[a.status] - order[b.status] || a.title.localeCompare(b.title, "fr");
  });
}

function ChantierFloatingCarousel({
  chantiers,
  onSelect,
  onCentered,
  interactive = true,
}: {
  chantiers: Chantier[];
  onSelect: (c: Chantier) => void;
  onCentered: (c: Chantier) => void;
  interactive?: boolean;
}) {
  const sorted = sortChantiers(chantiers);
  const scrollRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const centeredIdRef = useRef<string | null>(null);
  const scrollRaf = useRef<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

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
  }, [measureCentered]);

  const commitCentered = useCallback(() => {
    const hit = measureCentered();
    if (!hit?.bestId) return;
    setActiveIndex(hit.bestIndex);
    if (hit.bestId === centeredIdRef.current) return;
    centeredIdRef.current = hit.bestId;
    const ch = sorted.find((x) => x.id === hit.bestId);
    if (ch) onCentered(ch);
  }, [measureCentered, onCentered, sorted]);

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
            <ChantierCard chantier={c} onClick={() => onSelect(c)} />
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

function ChantierPageContent({ headerRef }: ChantierPageProps) {
  const { chantiers } = useChantiers();
  const {
    open: openFiche,
    chantier: ficheChantier,
    close: closeFiche,
    openEmployee,
  } = useChantierFiche();
  const mapRef = useRef<MapApi>(null);
  const appleMapRef = useRef<AppleMapApi>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [attribOpen, setAttribOpen] = useState(false);
  const [mapkitFailed, setMapkitFailed] = useState(false);
  const fittedRef = useRef(false);
  const carouselDockRef = useRef<HTMLDivElement>(null);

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
      chantiers.map((c) => ({
        id: c.id,
        lat: c.lat,
        lng: c.lng,
        color: CHANTIER_STATUS_COLOR[c.status],
        label: c.title,
      })),
    [chantiers],
  );

  useEffect(() => {
    if (fittedRef.current || chantiers.length === 0 || ficheChantier) return;
    if (!mapkitFailed) {
      fittedRef.current = true;
      return undefined;
    }
    const id = requestAnimationFrame(() => {
      mapRef.current?.fit(
        chantiers.map((c) => ({ lat: c.lat, lng: c.lng })),
        { top: 72, bottom: mapBottomInsetPx() },
      );
      fittedRef.current = true;
    });
    return () => cancelAnimationFrame(id);
  }, [chantiers, mapkitFailed, ficheChantier]);

  const handleMapkitUnavailable = useCallback(() => {
    fittedRef.current = false;
    setMapkitFailed(true);
  }, []);

  useLayoutEffect(() => {
    const title = headerRef.current?.querySelector(
      ".top-bar__title",
    ) as HTMLElement | null;
    if (!title) return;
    title.style.transition = "color .25s ease, text-shadow .25s ease";
    title.style.color = "#ffffff";
    title.style.textShadow = "0 1px 4px rgba(0,0,0,.45)";
  }, [headerRef]);

  const flyToChantier = useCallback((c: Chantier) => {
    setSelectedId(c.id);
    const offsetY = carouselFlyOffsetY();
    if (!mapkitFailed) {
      appleMapRef.current?.flyToChantier(c.lat, c.lng, getMapAnchors());
      return;
    }
    mapRef.current?.flyTo(c.lat, c.lng, { offsetY });
  }, [getMapAnchors, mapkitFailed]);

  const openChantier = useCallback(
    (c: Chantier) => {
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
      if (!ficheChantier) flyToChantier(c);
    },
    [ficheChantier, flyToChantier],
  );

  const onMapSelect = useCallback(
    (id: string) => {
      const c = chantiers.find((x) => x.id === id);
      if (c) openChantier(c);
    },
    [chantiers, openChantier],
  );

  const attributionText = TILES.sat.attr;

  return (
    <>
      <div className="chantier-map-root">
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
        ref={carouselDockRef}
        initial={false}
        animate={ficheChantier ? { opacity: 0, y: 24 } : { opacity: 1, y: 0 }}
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
          chantiers={chantiers}
          onSelect={openChantier}
          onCentered={onCarouselCentered}
          interactive={!ficheChantier}
        />
      </motion.div>
      <AnimatePresence onExitComplete={() => resetTopBar(headerRef.current)}>
        {ficheChantier ? (
          <ChantierFicheSheetLayer
            chantier={ficheChantier}
            headerRef={headerRef}
            onClose={closeFiche}
            onOpenEmployee={openEmployee}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
}

export function ChantierPage({ headerRef }: ChantierPageProps) {
  return (
    <ChantiersProvider>
      <ChantierFicheProvider>
        <ChantierPageContent headerRef={headerRef} />
      </ChantierFicheProvider>
    </ChantiersProvider>
  );
}