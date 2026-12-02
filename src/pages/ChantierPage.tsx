import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type TransitionEvent,
} from "react";
import { createPortal } from "react-dom";
import { History } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import { ChantierCard } from "../components/ChantierCard";
import ChMap, { type MapApi } from "../components/ChantierMap/ChMap";
import AppleMap, {
  bootstrapMapkitEarly,
  type AppleMapApi,
} from "../components/ChantierMap/AppleMap";

bootstrapMapkitEarly();
import {
  ChantierFiche,
  ChantierFicheProvider,
  useChantierFiche,
} from "../components/ChantierFiche/ChantierFiche";
import { EmployeeFiche } from "../components/EmployeeFiche/EmployeeFiche";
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
import { useTeam } from "../store/team";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import "../components/ChantierMap/ChantierMap.css";
import "./ChantierPage.css";

let openNewChantierHandler: (() => void) | null = null;
let openHistoryHandler: (() => void) | null = null;

const ANNECY = { lat: 45.8992, lng: 6.1294 };
const GEOCODE_TIMEOUT_MS = 6000;
const DETAIL_HALF_RATIO = 0.5;
const LIST_LAYER_Y_MS = 450;

function mapBottomInsetPx() {
  const h = typeof window !== "undefined" ? window.innerHeight : 800;
  return Math.round(h * 0.35 + 96);
}

function detailOffsetY() {
  const h = window.innerHeight;
  const visible = h * (1 - DETAIL_HALF_RATIO);
  return Math.round(h / 2 - visible / 2);
}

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

function ChantierSheetBody({
  chantiers,
  onSelect,
  interactionLocked,
}: {
  chantiers: Chantier[];
  onSelect: (c: Chantier) => void;
  interactionLocked: boolean;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);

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
              onClick={() => {
                if (!interactionLocked) onSelect(c);
              }}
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
  const {
    open: openFiche,
    close: closeFiche,
    chantier: ficheChantier,
    openEmployee,
    closeEmployee,
    employeeId,
  } = useChantierFiche();
  const { members } = useTeam();
  const [newOpen, setNewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [topBarPill, setTopBarPill] = useState<HTMLElement | null>(null);
  const [mapkitFailed, setMapkitFailed] = useState(false);
  const [openingList, setOpeningList] = useState(false);
  const [closing, setClosing] = useState(false);
  const reduceMotion = useReducedMotion() ?? false;
  const mapRef = useRef<MapApi>(null);
  const appleMapRef = useRef<AppleMapApi>(null);
  const listLayerRef = useRef<HTMLDivElement>(null);
  const pendingOpenChantierRef = useRef<Chantier | null>(null);
  const appPagesMount = useAppPagesMount();

  const listLayerAway = openingList || Boolean(ficheChantier);
  const sheetBusy = openingList || closing || Boolean(ficheChantier);
  const mapPinSelectedId =
    ficheChantier && !closing ? ficheChantier.id : null;

  const employeeMember = useMemo(
    () =>
      employeeId ? members.find((m) => m.id === employeeId) ?? null : null,
    [employeeId, members],
  );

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

  const fitListeMap = useCallback(() => {
    const list = chantiersEnCours;
    if (list.length === 0) return;
    const pts = list.map((c) => ({ lat: c.lat, lng: c.lng }));
    const pad = { top: 72 + 44, bottom: mapBottomInsetPx() };
    if (!mapkitFailed) appleMapRef.current?.fit(pts, pad);
    else mapRef.current?.fit(pts, pad);
  }, [chantiersEnCours, mapkitFailed]);

  const finishListSlideAway = useCallback(() => {
    if (!openingList) return;
    setOpeningList(false);
    pendingOpenChantierRef.current = null;
  }, [openingList]);

  const handleListLayerTransitionEnd = useCallback(
    (e: TransitionEvent<HTMLDivElement>) => {
      if (e.propertyName !== "transform") return;
      if (e.currentTarget !== listLayerRef.current) return;
      if (openingList && listLayerAway) finishListSlideAway();
    },
    [finishListSlideAway, listLayerAway, openingList],
  );

  const handleSheetDismissed = useCallback(() => {
    setClosing(false);
    closeFiche();
    pendingOpenChantierRef.current = null;
    fitListeMap();
  }, [closeFiche, fitListeMap]);

  const startClosingFiche = useCallback(() => {
    if (closing || openingList) return;
    setClosing(true);
  }, [closing, openingList]);

  const openChantier = useCallback(
    (c: Chantier) => {
      if (sheetBusy) return;
      pendingOpenChantierRef.current = c;
      setOpeningList(true);
      openFiche(c.id);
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
    },
    [headerRef, mapkitFailed, openFiche, sheetBusy],
  );

  useEffect(() => {
    if (!reduceMotion || !openingList) return undefined;
    const id = requestAnimationFrame(() => finishListSlideAway());
    return () => cancelAnimationFrame(id);
  }, [finishListSlideAway, openingList, reduceMotion]);

  useLayoutEffect(() => {
    const pages = document.querySelector(".app-pages");
    if (!(pages instanceof HTMLElement)) return;
    pages.classList.toggle(
      "chantier-fiche-open",
      Boolean(ficheChantier && !closing),
    );
    return () => pages.classList.remove("chantier-fiche-open");
  }, [closing, ficheChantier]);

  useLayoutEffect(() => {
    if (!active || ficheChantier) return;
    const header = headerRef.current?.closest("header.top-bar") as HTMLElement | null;
    if (!header) return;
    const motion = header.querySelector(".top-bar__motion") as HTMLElement | null;
    if (motion) {
      motion.style.opacity = "1";
      motion.style.transform = "";
      motion.style.pointerEvents = "";
    }
    header.style.opacity = "1";
    header.style.pointerEvents = "";
  }, [active, ficheChantier, headerRef]);

  const handleCreateChantier = useCallback(
    async (draft: NewChantierDraft) => {
      const { lat, lng } = await geocodeAddress(draft.adresse);
      addChantier({ ...draft, lat, lng });
      setNewOpen(false);
    },
    [addChantier],
  );

  const selectFromHistory = useCallback(
    (c: Chantier) => {
      setHistoryOpen(false);
      openChantier(c);
    },
    [openChantier],
  );

  const onMapSelect = useCallback(
    (id: string) => {
      const c = chantiersEnCours.find((x) => x.id === id);
      if (c) openChantier(c);
    },
    [chantiersEnCours, openChantier],
  );

  const listAppleSheet =
    active && appPagesMount ? (
      <div
        ref={listLayerRef}
        className={`chantier-list-layer${
          listLayerAway ? " chantier-list-layer--away" : ""
        }`}
        style={{
          transition: reduceMotion
            ? "none"
            : `transform ${LIST_LAYER_Y_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`,
        }}
        onTransitionEnd={handleListLayerTransitionEnd}
        aria-hidden={listLayerAway || undefined}
      >
        <AppleSheet title="Chantiers en cours" headerRef={headerRef}>
          <ChantierSheetBody
            chantiers={chantiersEnCours}
            onSelect={openChantier}
            interactionLocked={sheetBusy}
          />
        </AppleSheet>
      </div>
    ) : null;

  const ficheAppleSheet =
    active && appPagesMount && ficheChantier ? (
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
      {listAppleSheet && appPagesMount
        ? createPortal(listAppleSheet, appPagesMount)
        : null}
      {ficheAppleSheet && appPagesMount
        ? createPortal(ficheAppleSheet, appPagesMount)
        : null}
      <PushPage
        open={!!employeeMember}
        onClose={closeEmployee}
        title=""
        transparentHeader
      >
        {employeeMember ? (
          <EmployeeFiche member={employeeMember} onClose={closeEmployee} />
        ) : null}
      </PushPage>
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