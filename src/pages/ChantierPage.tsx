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
import {
  animate,
  motion,
  useDragControls,
  useMotionValue,
  type PanInfo,
} from "motion/react";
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
const DETAIL_SPRING = { type: "spring", stiffness: 380, damping: 36 } as const;
const DETAIL_HALF_RATIO = 0.55;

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

type DetailSnap = "half" | "full";

function ChantierDetailSheet() {
  const { chantier, close, openEmployee } = useChantierFiche();
  const [shown, setShown] = useState<Chantier | null>(chantier);
  const [snap, setSnap] = useState<DetailSnap>("half");
  const sheetRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const y = useMotionValue(window.innerHeight);
  const dragControls = useDragControls();
  const closingRef = useRef(false);

  const metrics = useCallback(() => {
    const sheetH = sheetRef.current?.offsetHeight || window.innerHeight;
    return {
      full: 0,
      half: Math.max(0, sheetH - window.innerHeight * DETAIL_HALF_RATIO),
      closed: sheetH,
    };
  }, []);

  const goTo = useCallback(
    (to: DetailSnap) => {
      setSnap(to);
      if (to === "half") contentRef.current?.scrollTo({ top: 0 });
      animate(y, metrics()[to], DETAIL_SPRING);
    },
    [metrics, y],
  );

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    animate(y, metrics().closed, DETAIL_SPRING).then(() => {
      closingRef.current = false;
      setShown(null);
      close();
    });
  }, [close, metrics, y]);

  useEffect(() => {
    if (chantier) {
      const isNew = !shown;
      setShown(chantier);
      closingRef.current = false;
      if (isNew) {
        requestAnimationFrame(() => {
          y.set(metrics().closed);
          goTo("half");
        });
      } else if (shown?.id !== chantier.id) {
        goTo("half");
      }
    } else if (shown && !closingRef.current) {
      requestClose();
    }
  }, [chantier]); // eslint-disable-line react-hooks/exhaustive-deps

  const onDragEnd = useCallback(
    (_e: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) => {
      const m = metrics();
      const cur = y.get();
      const v = info.velocity.y;
      if (v > 900 || cur > m.half + (m.closed - m.half) * 0.4) {
        requestClose();
      } else if (v < -500 || cur < m.half / 2) {
        goTo("full");
      } else {
        goTo("half");
      }
    },
    [goTo, metrics, requestClose, y],
  );

  if (!shown) return null;

  return (
    <motion.div
      ref={sheetRef}
      role="dialog"
      aria-label={shown.title}
      drag="y"
      dragControls={dragControls}
      dragListener={snap === "half"}
      dragConstraints={{ top: 0, bottom: metrics().closed }}
      dragElastic={{ top: 0.06, bottom: 0.2 }}
      dragMomentum={false}
      onDragEnd={onDragEnd}
      style={{
        y,
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 10,
        height: "calc(100dvh - env(safe-area-inset-top, 0px) - 12px)",
        display: "flex",
        flexDirection: "column",
        background: "#FFFFFF",
        borderRadius: "40px 40px 0 0",
        boxShadow: "0 -4px 24px rgba(0, 0, 0, 0.12)",
        overflow: "hidden",
        touchAction: "none",
      }}
    >
      <div
        onPointerDown={(e) => dragControls.start(e)}
        style={{
          flex: "none",
          display: "flex",
          justifyContent: "center",
          paddingTop: 8,
          height: 28,
          boxSizing: "border-box",
          cursor: "grab",
          touchAction: "none",
        }}
      >
        <div
          style={{
            width: 36,
            height: 5,
            borderRadius: 3,
            background: "rgba(60, 60, 67, 0.3)",
          }}
        />
      </div>
      <div
        ref={contentRef}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: snap === "full" ? "auto" : "hidden",
          WebkitOverflowScrolling: "touch",
          overscrollBehavior: "contain",
          touchAction: snap === "full" ? "pan-y" : "none",
        }}
      >
        <ChantierFiche
          chantier={shown}
          onOpenEmployee={openEmployee}
          onClose={requestClose}
        />
      </div>
    </motion.div>
  );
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
}: {
  chantiers: Chantier[];
  onSelect: (c: Chantier) => void;
  onCentered: (c: Chantier) => void;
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
        pointerEvents: "auto",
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
  const { open: openFiche, chantier: ficheChantier } = useChantierFiche();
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
      {!ficheChantier ? (
        <div
          ref={carouselDockRef}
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
          />
        </div>
      ) : null}
      <ChantierDetailSheet />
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