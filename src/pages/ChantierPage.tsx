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
import { History } from "lucide-react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import { ChantierCard } from "../components/ChantierCard";
import ChMap, { type MapApi } from "../components/ChantierMap/ChMap";
import AppleMap, {
  bootstrapMapkitEarly,
  type AppleMapApi,
} from "../components/ChantierMap/AppleMap";

bootstrapMapkitEarly();
import { ChantierFicheProvider } from "../components/ChantierFiche/ChantierFiche";
import { ChantierHistory } from "../components/ChantierHistory/ChantierHistory";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import {
  NewChantier,
  type NewChantierDraft,
} from "../components/NewChantier/NewChantier";
import { PushPage } from "../components/PushPage/PushPage";
import { ReglagesChantier } from "../ReglagesChantier";
import {
  CHANTIER_STATUS_COLOR,
  ChantiersProvider,
  getStatus,
  useChantiers,
  type Chantier,
} from "../store/chantiers";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import "../components/ChantierMap/ChantierMap.css";
import "./ChantierPage.css";

let openNewChantierHandler: (() => void) | null = null;
let openHistoryHandler: (() => void) | null = null;

const ANNECY = { lat: 45.8992, lng: 6.1294 };
const GEOCODE_TIMEOUT_MS = 6000;

function useAppPagesMount() {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = document.querySelector(".app-pages");
    setNode(el instanceof HTMLElement ? el : null);
  }, []);
  return node;
}

function sortChantiersEnCours(chantiers: Chantier[]) {
  return [...chantiers]
    .filter((c) => getStatus(c) === "En cours")
    .sort((a, b) => a.title.localeCompare(b.title, "fr"));
}

function ChantierSheetBody({ chantiers }: { chantiers: Chantier[] }) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const noop = useCallback(() => {}, []);

  useLayoutEffect(() => {
    const root = bodyRef.current;
    if (!root) return undefined;
    const scrollHost = root.closest<HTMLElement>(".sheet-content");
    if (!scrollHost) return undefined;
    scrollHost.classList.add("chantier-sheet-scroll-host");
    return () => scrollHost.classList.remove("chantier-sheet-scroll-host");
  }, []);

  return (
    <div ref={bodyRef} className="chantier-sheet-body">
      {chantiers.length === 0 ? (
        <p className="chantier-sheet-empty">Aucun chantier</p>
      ) : (
        <ul className="chantier-sheet-list">
          {chantiers.map((c) => (
            <ChantierCard
              key={c.id}
              variant="list"
              chantier={c}
              onClick={noop}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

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

function ChantierPageContent({ headerRef, active = true }: ChantierPageProps) {
  const { chantiers, addChantier } = useChantiers();
  const [newOpen, setNewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [topBarPill, setTopBarPill] = useState<HTMLElement | null>(null);
  const [mapkitFailed, setMapkitFailed] = useState(false);
  const mapRef = useRef<MapApi>(null);
  const appleMapRef = useRef<AppleMapApi>(null);
  const appPagesMount = useAppPagesMount();

  useEffect(() => {
    openNewChantierHandler = () => setNewOpen(true);
    openHistoryHandler = () => setHistoryOpen(true);
    return () => {
      openNewChantierHandler = null;
      openHistoryHandler = null;
    };
  }, []);

  useEffect(() => {
    const header = headerRef.current?.closest("header.top-bar");
    if (!header) return;
    const legacyBtn = header.querySelector('button[aria-label="Réglages"]');
    if (legacyBtn instanceof HTMLElement) legacyBtn.style.display = "none";
    const ellipsis = header.querySelector(".top-bar__pill")?.lastElementChild;
    if (ellipsis instanceof HTMLElement) ellipsis.style.display = "none";
    const pill = header.querySelector(".top-bar__pill");
    if (pill instanceof HTMLElement) setTopBarPill(pill);
    return () => {
      if (legacyBtn instanceof HTMLElement) legacyBtn.style.display = "";
      if (ellipsis instanceof HTMLElement) ellipsis.style.display = "";
      setTopBarPill(null);
    };
  }, [headerRef]);

  const chantiersEnCours = useMemo(
    () => sortChantiersEnCours(chantiers),
    [chantiers],
  );

  const mapItems = useMemo(
    () =>
      chantiersEnCours.map((c) => ({
        id: c.id,
        lat: c.lat,
        lng: c.lng,
        color: CHANTIER_STATUS_COLOR[c.status],
        label: c.title,
      })),
    [chantiersEnCours],
  );

  const handleMapkitUnavailable = useCallback(() => {
    setMapkitFailed(true);
  }, []);

  const handleCreateChantier = useCallback(
    async (draft: NewChantierDraft) => {
      const { lat, lng } = await geocodeAddress(draft.adresse);
      addChantier({ ...draft, lat, lng });
      setNewOpen(false);
    },
    [addChantier],
  );

  const selectFromHistory = useCallback((_c: Chantier) => {
    setHistoryOpen(false);
  }, []);

  const chantierAppleSheet =
    active && appPagesMount ? (
      <AppleSheet title="Chantiers en cours" headerRef={headerRef}>
        <ChantierSheetBody chantiers={chantiersEnCours} />
      </AppleSheet>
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
      <div className="chantier-map-root" style={{ background: "#E5E5EA" }}>
        {mapkitFailed ? (
          <ChMap
            ref={mapRef}
            items={mapItems}
            selected={null}
            layer="sat"
            me={null}
            initial={{ lat: 45.8992, lng: 6.1294, zoom: 12 }}
            onSelect={() => {}}
          />
        ) : (
          <AppleMap
            ref={appleMapRef}
            items={mapItems}
            selected={null}
            layer="sat"
            me={null}
            initial={{ lat: 45.8992, lng: 6.1294, zoom: 12 }}
            onSelect={() => {}}
            onUnavailable={handleMapkitUnavailable}
            active={active}
          />
        )}
      </div>
      {chantierAppleSheet && appPagesMount
        ? createPortal(chantierAppleSheet, appPagesMount)
        : null}
      <ModalSheet
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {newOpen ? (
          <NewChantier
            onClose={() => setNewOpen(false)}
            onSave={handleCreateChantier}
          />
        ) : null}
      </ModalSheet>
      <ModalSheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {historyOpen ? (
          <ChantierHistory
            chantiers={chantiers}
            onClose={() => setHistoryOpen(false)}
            onSelect={selectFromHistory}
          />
        ) : null}
      </ModalSheet>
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