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
import { ChevronRight, HardHat, Layers, Search } from "lucide-react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import ChMap, {
  TILES,
  type MapApi,
  type MapLayer,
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

function ChantierSheetList({
  chantiers,
  onSelect,
}: {
  chantiers: Chantier[];
  onSelect: (c: Chantier) => void;
}) {
  const sorted = [...chantiers].sort((a, b) => {
    const order = { "En cours": 0, "À venir": 1, Terminé: 2 };
    return order[a.status] - order[b.status] || a.title.localeCompare(b.title, "fr");
  });

  return (
    <ul className="chantier-ios-list">
      {sorted.map((c) => {
        const color = CHANTIER_STATUS_COLOR[c.status];
        return (
          <li key={c.id} className="chantier-ios-list__item">
            <button
              type="button"
              className="chantier-ios-list__row"
              onClick={() => onSelect(c)}
            >
              <span
                className="chantier-ios-list__icon"
                style={{ background: color }}
                aria-hidden
              >
                <HardHat size={16} strokeWidth={2.2} color="#fff" />
              </span>
              <span className="chantier-ios-list__body">
                <span className="chantier-ios-list__title">{c.title}</span>
                <span className="chantier-ios-list__client">{c.client}</span>
              </span>
              <span className="chantier-ios-list__pct">{c.progress} %</span>
              <ChevronRight
                className="chantier-ios-list__chevron"
                size={20}
                strokeWidth={2}
                aria-hidden
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ChantierPageContent({ headerRef }: ChantierPageProps) {
  const { chantiers } = useChantiers();
  const openFiche = useOpenChantierFiche();
  const mapRef = useRef<MapApi>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [layer, setLayer] = useState<MapLayer>("plan");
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
    if (layer === "sat") {
      title.style.color = "#ffffff";
      title.style.textShadow = "0 1px 4px rgba(0,0,0,.45)";
    } else {
      title.style.color = "#1c1c1e";
      title.style.textShadow = "none";
    }
  }, [layer, headerRef]);

  const openChantier = useCallback(
    (c: Chantier) => {
      setSelectedId(c.id);
      const offsetY = Math.round(window.innerHeight * 0.12);
      mapRef.current?.flyTo(c.lat, c.lng, { zoom: 15, offsetY });
      openFiche(c.id);
    },
    [openFiche],
  );

  const onMapSelect = useCallback(
    (id: string) => {
      const c = chantiers.find((x) => x.id === id);
      if (c) openChantier(c);
    },
    [chantiers, openChantier],
  );

  const attributionText = TILES[layer].attr;

  return (
    <>
      <div className="chantier-map-root">
        {mapkitFailed ? (
          <ChMap
            ref={mapRef}
            items={mapItems}
            selected={selectedId}
            layer={layer}
            me={null}
            initial={{ lat: 45.8992, lng: 6.1294, zoom: 12 }}
            onSelect={onMapSelect}
          />
        ) : (
          <AppleMap
            ref={mapRef}
            items={mapItems}
            selected={selectedId}
            layer={layer}
            me={null}
            initial={{ lat: 45.8992, lng: 6.1294, zoom: 12 }}
            onSelect={onMapSelect}
            onUnavailable={handleMapkitUnavailable}
          />
        )}
      </div>
      <button
        type="button"
        className="chantier-map__layers-btn"
        aria-label={layer === "plan" ? "Passer en vue Satellite" : "Passer en vue Plan"}
        onClick={() => setLayer((l) => (l === "plan" ? "sat" : "plan"))}
      >
        <Layers size={20} strokeWidth={2} aria-hidden />
      </button>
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
        <ChantierSheetList chantiers={chantiers} onSelect={openChantier} />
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