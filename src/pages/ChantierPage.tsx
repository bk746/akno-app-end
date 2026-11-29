import {
  forwardRef,
  useCallback,
  useRef,
  useState,
  type RefObject,
} from "react";
import { ChevronRight, HardHat, Search } from "lucide-react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import {
  ChantierMap,
  type ChantierMapHandle,
} from "../components/ChantierMap/ChantierMap";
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
import "./ChantierPage.css";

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
  const mapRef = useRef<ChantierMapHandle>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const openChantier = useCallback(
    (c: Chantier) => {
      setSelectedId(c.id);
      mapRef.current?.flyToChantier(c, 15);
      openFiche(c.id);
    },
    [openFiche],
  );

  const onPinClick = useCallback(
    (id: string) => {
      const c = chantiers.find((x) => x.id === id);
      if (c) openChantier(c);
    },
    [chantiers, openChantier],
  );

  return (
    <>
      <ChantierMap
        ref={mapRef}
        chantiers={chantiers}
        selectedId={selectedId}
        onPinClick={onPinClick}
      />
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