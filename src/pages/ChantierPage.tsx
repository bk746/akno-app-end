import { forwardRef, useCallback, useRef, type RefObject } from "react";
import { Search } from "lucide-react";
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
import "../components/ChantierFiche/ChantierFiche.css";

export const ChantierTopBar = forwardRef<HTMLElement>(
  function ChantierTopBar(_props, ref) {
    return (
      <header ref={ref} className="top-bar">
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
    <ul className="chantier-sheet-list">
      {sorted.map((c) => {
        const color = CHANTIER_STATUS_COLOR[c.status];
        return (
          <li key={c.id} className="chantier-sheet-list__item">
            <button
              type="button"
              className="chantier-sheet-list__btn"
              onClick={() => onSelect(c)}
            >
              <div className="chantier-sheet-list__top">
                <span
                  className="chantier-sheet-list__dot"
                  style={{ background: color }}
                  aria-hidden
                />
                <div className="chantier-sheet-list__main">
                  <p className="chantier-sheet-list__title">{c.title}</p>
                  <p className="chantier-sheet-list__meta">{c.client}</p>
                  <p className="chantier-sheet-list__meta">{c.address}</p>
                  <div className="chantier-sheet-list__progress">
                    <div className="chantier-sheet-list__track">
                      <div
                        className="chantier-sheet-list__fill"
                        style={{
                          width: `${Math.min(100, Math.max(0, c.progress))}%`,
                          background: color,
                        }}
                      />
                    </div>
                    <span className="chantier-sheet-list__pct">{c.progress} %</span>
                  </div>
                </div>
              </div>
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

  const openChantier = useCallback(
    (c: Chantier) => {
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