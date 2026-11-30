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
  AnimatePresence,
  motion,
  useAnimationControls,
  useDragControls,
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
  type ChantierFicheProps,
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
const DETAIL_SPRING = {
  type: "spring",
  stiffness: 320,
  damping: 34,
  mass: 0.9,
} as const;
const DETAIL_HALF_RATIO = 0.55;
const SHEET_SWIPE_OFFSET_PX = 120;
const SHEET_SWIPE_VELOCITY = 600;
const SHEET_EXPAND_OFFSET_PX = 80;
const SHEET_EXPAND_VELOCITY = 500;
const CAROUSEL_FADE = { duration: 0.22, ease: "easeOut" } as const;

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
  return (
    <AnimatePresence>
      {chantier ? (
        <ChantierDetailSheetPanel
          key="chantier-detail-sheet"
          chantier={chantier}
          onClose={close}
          onOpenEmployee={openEmployee}
        />
      ) : null}
    </AnimatePresence>
  );
}

function ChantierDetailSheetPanel({
  chantier,
  onClose,
  onOpenEmployee,
}: {
  chantier: Chantier;
  onClose: () => void;
  onOpenEmployee: ChantierFicheProps["onOpenEmployee"];
}) {
  const [snap, setSnap] = useState<DetailSnap>("half");
  const snapRef = useRef<DetailSnap>("half");
  const sheetRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const controls = useAnimationControls();
  const dragControls = useDragControls();
  const closingRef = useRef(false);
  const pendingPointerRef = useRef<{ event: PointerEvent; y: number } | null>(
    null,
  );

  const sheetHeight = () =>
    sheetRef.current?.offsetHeight || window.innerHeight;

  const snapOffset = useCallback((to: DetailSnap) => {
    if (to === "full") return 0;
    return Math.max(0, sheetHeight() - window.innerHeight * DETAIL_HALF_RATIO);
  }, []);

  const goTo = useCallback(
    (to: DetailSnap) => {
      snapRef.current = to;
      setSnap(to);
      if (to === "half") contentRef.current?.scrollTo({ top: 0 });
      void controls.start({ y: snapOffset(to), transition: DETAIL_SPRING });
    },
    [controls, snapOffset],
  );

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    onClose();
  }, [onClose]);

  useEffect(() => {
    goTo("half");
  }, [chantier.id, goTo]);

  const startSheetDrag = useCallback(
    (e: React.PointerEvent | PointerEvent) => {
      dragControls.start(e);
    },
    [dragControls],
  );

  const onDragEnd = useCallback(
    (_e: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) => {
      pendingPointerRef.current = null;
      const dy = info.offset.y;
      const v = info.velocity.y;
      const swipeDown = dy > SHEET_SWIPE_OFFSET_PX || v > SHEET_SWIPE_VELOCITY;
      if (snapRef.current === "full") {
        goTo(swipeDown ? "half" : "full");
        return;
      }
      if (swipeDown) {
        requestClose();
        return;
      }
      const swipeUp =
        dy < -SHEET_EXPAND_OFFSET_PX || v < -SHEET_EXPAND_VELOCITY;
      goTo(swipeUp ? "full" : "half");
    },
    [goTo, requestClose],
  );

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return undefined;
    let startY: number | null = null;
    let dragging = false;

    const onTouchStart = (e: TouchEvent) => {
      startY = e.touches[0]?.clientY ?? null;
      dragging = false;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (snapRef.current !== "full" || startY == null) return;
      if (dragging) {
        e.preventDefault();
        return;
      }
      const t = e.touches[0];
      const pending = pendingPointerRef.current;
      if (!t || !pending) return;
      if (el.scrollTop <= 0 && t.clientY - startY > 4) {
        e.preventDefault();
        dragging = true;
        startSheetDrag(pending.event);
      }
    };
    const onTouchEnd = () => {
      startY = null;
      dragging = false;
      pendingPointerRef.current = null;
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [startSheetDrag]);

  const onContentPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (snapRef.current === "half") {
      startSheetDrag(e);
      return;
    }
    pendingPointerRef.current = { event: e.nativeEvent, y: e.clientY };
  };

  const onContentPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    const pending = pendingPointerRef.current;
    const el = contentRef.current;
    if (!pending || !el || snapRef.current !== "full") return;
    if (el.scrollTop <= 0 && e.clientY - pending.y > 4) {
      pendingPointerRef.current = null;
      startSheetDrag(pending.event);
    }
  };

  return (
    <motion.div
      ref={sheetRef}
      role="dialog"
      aria-label={chantier.title}
      initial={{ y: "100%" }}
      animate={controls}
      exit={{ y: "100%", transition: DETAIL_SPRING }}
      drag="y"
      dragControls={dragControls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: sheetHeight() }}
      dragElastic={{ top: 0.15, bottom: 0.15 }}
      dragMomentum={false}
      onDragEnd={onDragEnd}
      style={{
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
        onPointerDown={startSheetDrag}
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
        onPointerDown={onContentPointerDown}
        onPointerMove={onContentPointerMove}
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
          chantier={chantier}
          onOpenEmployee={onOpenEmployee}
          onClose={requestClose}
          onHeaderPointerDown={(e) => {
            e.stopPropagation();
            pendingPointerRef.current = null;
            startSheetDrag(e);
          }}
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