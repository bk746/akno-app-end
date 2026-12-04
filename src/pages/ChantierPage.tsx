import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { createPortal } from "react-dom";
import { History } from "lucide-react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import ChMap, { type MapApi } from "../components/ChantierMap/ChMap";
import AppleMap, {
  bootstrapMapkitEarly,
  type AppleMapApi,
} from "../components/ChantierMap/AppleMap";
import { ChantierHistory } from "../components/ChantierHistory/ChantierHistory";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import {
  NewChantier,
  type NewChantierDraft,
} from "../components/NewChantier/NewChantier";
import { PushPage } from "../components/PushPage/PushPage";
import { ReglagesChantier } from "../ReglagesChantier";
import {
  ChantiersProvider,
  getStatus,
  useChantiers,
  type Chantier,
} from "../store/chantiers";
import { ChantierFiche } from "./ChantierFiche";
import { ChantierList } from "./ChantierList";
import {
  ChantierMapMarkers,
  fitAllVisibleChantiersOnMap,
  focusChantierOnMap,
  visibleChantierMapPoints,
  type ChantierMapPadding,
} from "./ChantierMapMarkers";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import "../components/ChantierMap/ChantierMap.css";
import "./ChantierPage.css";

bootstrapMapkitEarly();

let openNewChantierHandler: (() => void) | null = null;
let openHistoryHandler: (() => void) | null = null;

/** Même hauteur scroll que `RECALL_ITEMS` dans Reception.tsx (lecture seule). */
const CHANTIER_SHEET_RECALL_ROWS = [
  "a",
  "b",
  "c",
  "d",
  "e",
  "f",
  "g",
  "h",
  "i",
  "j",
  "k",
  "l",
] as const;

/** Même hauteur que `RECENT_CALLS` dans Reception.tsx (lecture seule). */
const CHANTIER_SHEET_RECENT_ROWS = ["a", "b", "c", "d", "e", "f"] as const;

const ANNECY = { lat: 45.8992, lng: 6.1294 };
const GEOCODE_TIMEOUT_MS = 6000;

type ChantierListSheetSnap = "top" | "mid" | "bottom";

type ChantierListSheetAlign = {
  snap: ChantierListSheetSnap;
  translateY: number;
};

const CHANTIER_LIST_SHEET_CSS_LOW_TOP = 0.65;

function readSheetTranslateYFromDom(transform: string): number {
  if (!transform || transform === "none") return 0;
  const match3d = transform.match(/^matrix3d\((.+)\)$/);
  if (match3d) {
    const parts = match3d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[13]) ? parts[13] : 0;
  }
  const match2d = transform.match(/^matrix\((.+)\)$/);
  if (match2d) {
    const parts = match2d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[5]) ? parts[5] : 0;
  }
  return 0;
}

function readSafeAreaInsetTopPx(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return top;
}

function chantierListSheetEl(): HTMLDivElement | null {
  const sheets = document.querySelectorAll<HTMLDivElement>(".app-pages .sheet");
  for (const sheet of sheets) {
    if (!sheet.classList.contains("chantier-fiche-sheet")) return sheet;
  }
  return null;
}

function chantierListSheetVeilEl(): HTMLElement | null {
  const sheet = chantierListSheetEl();
  if (!sheet) return null;
  const prev = sheet.previousElementSibling;
  return prev instanceof HTMLElement && prev.classList.contains("sheet-veil")
    ? prev
    : null;
}

function snapLimitsForListSheet(sheet: HTMLElement) {
  const root = sheet.parentElement;
  const height = root?.getBoundingClientRect().height ?? 0;
  const cssTop = height * CHANTIER_LIST_SHEET_CSS_LOW_TOP;
  const midTop = height * 0.2;
  const highTop = readSafeAreaInsetTopPx() + 12;
  const lowTop = height * CHANTIER_LIST_SHEET_CSS_LOW_TOP;
  return {
    minY: highTop - cssTop,
    midY: midTop - cssTop,
    maxY: lowTop - cssTop,
  };
}

function nearestListSheetSnap(
  y: number,
  limits: ReturnType<typeof snapLimitsForListSheet>,
): ChantierListSheetSnap {
  const candidates: [ChantierListSheetSnap, number][] = [
    ["top", limits.minY],
    ["mid", limits.midY],
    ["bottom", limits.maxY],
  ];
  let best = Infinity;
  let snap: ChantierListSheetSnap = "mid";
  for (const [name, py] of candidates) {
    const d = Math.abs(y - py);
    if (d < best) {
      best = d;
      snap = name;
    }
  }
  return snap;
}

const MAP_FLY_SIDE_PX = 40;
const MAP_FLY_TOP_FALLBACK_PX = 110;
const CHANTIER_LIST_FADE_MS = 150;

function readSafeAreaBottomInsetPx(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-bottom:env(safe-area-inset-bottom);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
  probe.remove();
  return top;
}

function mapSheetCoverFraction(mapRoot: HTMLDivElement | null): number {
  if (!mapRoot) return 0.45;
  const mapRect = mapRoot.getBoundingClientRect();
  if (mapRect.height <= 0) return 0.45;
  const sheet =
    document.querySelector<HTMLElement>(".chantier-fiche-sheet") ??
    chantierListSheetEl();
  if (!sheet) return 0.35;
  const covered = Math.max(0, mapRect.bottom - sheet.getBoundingClientRect().top);
  return Math.min(1, Math.max(0, covered / mapRect.height));
}

function chantierMapShowAllPadding(
  mapRoot: HTMLDivElement | null,
): ChantierMapPadding {
  const mapRect = mapRoot?.getBoundingClientRect();
  const topBar = document.querySelector<HTMLElement>(
    ".chantier-page__top-bar",
  );
  let top = MAP_FLY_TOP_FALLBACK_PX + readSafeAreaInsetTopPx();
  if (mapRect && topBar) {
    top = Math.max(0, topBar.getBoundingClientRect().bottom - mapRect.top);
  }

  const listSheet = chantierListSheetEl();
  let bottom = 280;
  if (mapRect && listSheet) {
    bottom = Math.max(0, mapRect.bottom - listSheet.getBoundingClientRect().top);
  } else if (mapRoot) {
    bottom = mapRoot.getBoundingClientRect().height * 0.65;
  }
  bottom += readSafeAreaBottomInsetPx();

  return {
    top,
    right: MAP_FLY_SIDE_PX,
    bottom,
    left: MAP_FLY_SIDE_PX,
  };
}

function setListSheetTranslateInstant(sheet: HTMLDivElement, translateY: number) {
  sheet.style.transition = "none";
  sheet.style.transform = `translate3d(0, ${translateY}px, 0)`;
  void sheet.offsetHeight;
  sheet.style.transition = "";
}

function suppressListSheetVeil(veil: HTMLElement | null) {
  if (!veil) return;
  veil.classList.remove("sheet-veil--animating");
  veil.style.opacity = "0";
  veil.style.pointerEvents = "none";
}

function applyListSheetFadeTransition(el: HTMLElement | null) {
  if (!el) return;
  el.style.transition = `opacity ${CHANTIER_LIST_FADE_MS}ms ease`;
}

function readChantierListSheetAlign(): ChantierListSheetAlign {
  const listSheet = chantierListSheetEl();
  if (!listSheet) {
    return { snap: "mid", translateY: 0 };
  }
  const translateY = readSheetTranslateYFromDom(
    getComputedStyle(listSheet).transform,
  );
  const limits = snapLimitsForListSheet(listSheet);
  const snap = nearestListSheetSnap(translateY, limits);
  return { snap, translateY };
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
};

function ChantierPageContent({ headerRef }: ChantierPageProps) {
  const { chantiers, addChantier } = useChantiers();
  const hasSheetChantiers = chantiers.some(
    (c) => getStatus(c) !== "Terminé",
  );
  const [ficheChantierId, setFicheChantierId] = useState<string | null>(null);
  const [ficheSheetAlign, setFicheSheetAlign] =
    useState<ChantierListSheetAlign | null>(null);
  const [ficheEnterToken, setFicheEnterToken] = useState(0);
  const ficheChantier = useMemo(
    () =>
      ficheChantierId
        ? (chantiers.find((c) => c.id === ficheChantierId) ?? null)
        : null,
    [chantiers, ficheChantierId],
  );
  const [newOpen, setNewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [topBarPill, setTopBarPill] = useState<HTMLElement | null>(null);
  const [mapkitFailed, setMapkitFailed] = useState(false);
  const mapRef = useRef<MapApi>(null);
  const appleMapRef = useRef<AppleMapApi>(null);
  const mapRootRef = useRef<HTMLDivElement>(null);
  const listSheetFrozenYRef = useRef<number | null>(null);

  const handleMapkitUnavailable = useCallback(() => {
    setMapkitFailed(true);
  }, []);

  const revealChantierListSheet = useCallback(() => {
    const frozenY = listSheetFrozenYRef.current;
    const listSheet = chantierListSheetEl();
    const veil = chantierListSheetVeilEl();
    if (listSheet != null && frozenY != null) {
      setListSheetTranslateInstant(listSheet, frozenY);
    }
    applyListSheetFadeTransition(listSheet);
    applyListSheetFadeTransition(veil);
    listSheet?.classList.remove("chantier-list-sheet--masked");
    veil?.style.removeProperty("opacity");
    veil?.style.removeProperty("pointer-events");
    suppressListSheetVeil(veil);
    veil?.classList.add("chantier-list-sheet--masked");
  }, []);

  const maskChantierListSheet = useCallback(() => {
    const listSheet = chantierListSheetEl();
    const veil = chantierListSheetVeilEl();
    veil?.style.removeProperty("opacity");
    veil?.style.removeProperty("pointer-events");
    applyListSheetFadeTransition(listSheet);
    applyListSheetFadeTransition(veil);
    listSheet?.classList.add("chantier-list-sheet--masked");
    veil?.classList.add("chantier-list-sheet--masked");
  }, []);

  const focusMapOnChantier = useCallback(
    (chantier: Chantier) => {
      if (mapkitFailed) return;
      focusChantierOnMap(chantier.lat, chantier.lng, {
        sheetCoverBottomFraction: mapSheetCoverFraction(mapRootRef.current),
      });
    },
    [mapkitFailed],
  );

  const handleOpenChantierFiche = useCallback(
    (chantier: Chantier) => {
      if (ficheChantierId === chantier.id) return;
      const switching = ficheChantierId != null;

      if (switching) {
        flushSync(() => {
          setFicheChantierId(chantier.id);
        });
        focusMapOnChantier(chantier);
        return;
      }

      const align = readChantierListSheetAlign();
      listSheetFrozenYRef.current = align.translateY;
      flushSync(() => {
        setFicheSheetAlign(align);
        setFicheChantierId(chantier.id);
        setFicheEnterToken((v) => v + 1);
      });
      maskChantierListSheet();
      focusMapOnChantier(chantier);
    },
    [ficheChantierId, focusMapOnChantier, maskChantierListSheet],
  );

  const handleCloseChantierFiche = useCallback(() => {
    setFicheChantierId(null);
    setFicheSheetAlign(null);
  }, []);

  const handleFicheCloseStart = useCallback(() => {
    revealChantierListSheet();
    if (mapkitFailed) return;
    const root = mapRootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    fitAllVisibleChantiersOnMap(
      visibleChantierMapPoints(chantiers),
      chantierMapShowAllPadding(root),
      { width: rect.width, height: rect.height },
      true,
    );
  }, [chantiers, mapkitFailed, revealChantierListSheet]);

  const handleChantierMarkerSelect = useCallback(
    (chantierId: string) => {
      const chantier = chantiers.find((c) => c.id === chantierId);
      if (chantier) handleOpenChantierFiche(chantier);
    },
    [chantiers, handleOpenChantierFiche],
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

  const handleCreateChantier = useCallback(
    async (draft: NewChantierDraft) => {
      const { lat, lng } = await geocodeAddress(draft.adresse);
      addChantier({ ...draft, lat, lng });
      setNewOpen(false);
    },
    [addChantier],
  );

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
      <div className="chantier-page__backdrop" aria-hidden>
        <div ref={mapRootRef} className="chantier-page__map chantier-map-root">
          {mapkitFailed ? (
            <ChMap
              ref={mapRef}
              items={[]}
              selected={null}
              layer="sat"
              me={null}
              initial={{ lat: ANNECY.lat, lng: ANNECY.lng, zoom: 12 }}
              onSelect={handleChantierMarkerSelect}
            />
          ) : (
            <AppleMap
              ref={appleMapRef}
              items={[]}
              selected={null}
              layer="sat"
              me={null}
              initial={{ lat: ANNECY.lat, lng: ANNECY.lng, zoom: 12 }}
              onSelect={handleChantierMarkerSelect}
              onUnavailable={handleMapkitUnavailable}
              active
            />
          )}
          <ChantierMapMarkers
            mapRootRef={mapRootRef}
            chantiers={chantiers}
            mapkitFailed={mapkitFailed}
            selectedChantierId={ficheChantierId}
            onChantierMarkerSelect={handleChantierMarkerSelect}
          />
        </div>
        <div className="chantier-page__map-gradient" aria-hidden />
      </div>
      <AppleSheet title="Chantiers en cours" headerRef={headerRef}>
        {hasSheetChantiers ? (
          <ChantierList
            onSelect={handleOpenChantierFiche}
            listSuppressed={ficheChantierId != null}
          />
        ) : (
          <div className="chantier-sheet-placeholder" aria-hidden>
            <ul className="recall-list">
              {CHANTIER_SHEET_RECALL_ROWS.map((key) => (
                <li key={key} className="recall-row" />
              ))}
            </ul>
            <h3 className="recall-section-title">{"\u00a0"}</h3>
            <ul className="recall-list">
              {CHANTIER_SHEET_RECENT_ROWS.map((key) => (
                <li key={key} className="recall-row" />
              ))}
            </ul>
          </div>
        )}
      </AppleSheet>
      {ficheChantier && ficheSheetAlign ? (
        <ChantierFiche
          chantier={ficheChantier}
          openSnap={ficheSheetAlign.snap}
          openTranslateY={ficheSheetAlign.translateY}
          enterToken={ficheEnterToken}
          onCloseStart={handleFicheCloseStart}
          onClose={handleCloseChantierFiche}
        />
      ) : null}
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
            onSelect={() => setHistoryOpen(false)}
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

export function ChantierPage({ headerRef }: ChantierPageProps) {
  return (
    <ChantiersProvider>
      <ChantierPageContent headerRef={headerRef} />
    </ChantiersProvider>
  );
}