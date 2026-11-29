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
import { ChantierCard } from "../components/ChantierCard";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import ChMap, {
  TILES,
  type MapApi,
} from "../components/ChantierMap/ChMap";
import AppleMap from "../components/ChantierMap/AppleMap";
import {
  ChantierFicheProvider,
  useOpenChantierFiche,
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

function sheetBottomPaddingPx() {
  return Math.round(window.innerHeight * 0.35 + 24);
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

function ChantierCardCarousel({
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

  const pickCentered = useCallback(() => {
    const root = scrollRef.current;
    if (!root) return;
    const mid = root.scrollLeft + root.clientWidth / 2;
    let bestId: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const c of sorted) {
      const el = cardRefs.current.get(c.id);
      if (!el) continue;
      const cardMid = el.offsetLeft + el.offsetWidth / 2;
      const dist = Math.abs(cardMid - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = c.id;
      }
    }
    if (!bestId || bestId === centeredIdRef.current) return;
    centeredIdRef.current = bestId;
    const ch = sorted.find((x) => x.id === bestId);
    if (ch) onCentered(ch);
  }, [onCentered, sorted]);

  const onScroll = useCallback(() => {
    if (scrollRaf.current != null) return;
    scrollRaf.current = requestAnimationFrame(() => {
      scrollRaf.current = null;
      pickCentered();
    });
  }, [pickCentered]);

  useEffect(() => {
    const id = requestAnimationFrame(() => pickCentered());
    return () => cancelAnimationFrame(id);
  }, [pickCentered]);

  return (
    <div
      ref={scrollRef}
      onScroll={onScroll}
      style={{
        display: "flex",
        gap: 12,
        overflowX: "auto",
        overflowY: "hidden",
        scrollSnapType: "x mandatory",
        WebkitOverflowScrolling: "touch",
        padding: "4px 7.5vw 12px",
        margin: "0 -7.5vw",
        scrollbarWidth: "none",
      }}
    >
      {sorted.map((c) => (
        <div
          key={c.id}
          ref={(node) => {
            if (node) cardRefs.current.set(c.id, node);
            else cardRefs.current.delete(c.id);
          }}
          style={{
            flex: "0 0 85vw",
            width: "85vw",
            scrollSnapAlign: "center",
            scrollSnapStop: "always",
          }}
        >
          <ChantierCard chantier={c} onClick={() => onSelect(c)} />
        </div>
      ))}
    </div>
  );
}

function ChantierPageContent({ headerRef }: ChantierPageProps) {
  const { chantiers } = useChantiers();
  const openFiche = useOpenChantierFiche();
  const mapRef = useRef<MapApi>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [attribOpen, setAttribOpen] = useState(false);
  const [mapkitFailed, setMapkitFailed] = useState(false);
  const fittedRef = useRef(false);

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
    if (fittedRef.current || chantiers.length === 0) return;
    const id = requestAnimationFrame(() => {
      mapRef.current?.fit(
        chantiers.map((c) => ({ lat: c.lat, lng: c.lng })),
        { top: 100, bottom: sheetBottomPaddingPx() },
      );
      fittedRef.current = true;
    });
    return () => cancelAnimationFrame(id);
  }, [chantiers, mapkitFailed]);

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
    const offsetY = Math.round(window.innerHeight * 0.12);
    mapRef.current?.flyTo(c.lat, c.lng, { zoom: 15, offsetY });
  }, []);

  const openChantier = useCallback(
    (c: Chantier) => {
      flyToChantier(c);
      openFiche(c.id);
    },
    [flyToChantier, openFiche],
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
            ref={mapRef}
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
      <AppleSheet title="Chantiers en cours" headerRef={headerRef}>
        <ChantierCardCarousel
          chantiers={chantiers}
          onSelect={openChantier}
          onCentered={flyToChantier}
        />
      </AppleSheet>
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