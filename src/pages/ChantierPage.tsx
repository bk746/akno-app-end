import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { History } from "lucide-react";
import {
  AnimatePresence,
  animate,
  motion,
  useReducedMotion,
} from "motion/react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import {
  MOTION_SPRING_STANDARD,
  motionPushPanelPhase,
  motionPushUnderTarget,
  motionTransitionStandard,
} from "../lib/motion";
import { ChantierCard } from "../components/ChantierCard";
import L from "leaflet";
import ChMap, { type MapApi } from "../components/ChantierMap/ChMap";
import AppleMap, {
  bootstrapMapkitEarly,
  type AppleMapApi,
} from "../components/ChantierMap/AppleMap";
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

bootstrapMapkitEarly();

type MapRegionState = {
  lat: number;
  lng: number;
  latSpan: number;
  lngSpan: number;
};

type LeafletMapView = { lat: number; lng: number; zoom: number };

const MAP_CAMERA_RESTORE_MS = 1100;
const FICHE_OPEN_ZOOM_DELTA = 2;
const SHEET_CSS_LOW_TOP = 0.65;
const SHEET_MID_SNAP_TOLERANCE = 2;

function readSheetTranslateY(transform: string): number {
  if (!transform || transform === "none") return 0;
  const match3d = transform.match(/^matrix3d\((.+)\)$/);
  if (match3d) {
    const parts = match3d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[13]) ? parts[13]! : 0;
  }
  const match2d = transform.match(/^matrix\((.+)\)$/);
  if (match2d) {
    const parts = match2d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[5]) ? parts[5]! : 0;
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

function chantierSheetSnapLimits(root: HTMLElement, openTop = SHEET_CSS_LOW_TOP) {
  const height = root.getBoundingClientRect().height;
  const cssTop = height * SHEET_CSS_LOW_TOP;
  const lowTop = height * openTop;
  const midTop = height * 0.2;
  const highTop = readSafeAreaInsetTopPx() + 12;
  return {
    minY: highTop - cssTop,
    midY: midTop - cssTop,
    maxY: lowTop - cssTop,
  };
}

function paintChantierSheetAt(
  sheet: HTMLElement,
  veil: HTMLElement | null,
  bar: HTMLElement | null,
  y: number,
  midY: number,
  minY: number,
  transitions: { sheet: string; veil: string; bar: string },
) {
  sheet.style.transform = `translate3d(0, ${y}px, 0)`;
  sheet.style.transition = transitions.sheet;
  if (veil) {
    const span = midY - minY;
    const opacity =
      y >= midY ? 0 : span === 0 ? 0 : 0.4 * ((midY - y) / span);
    veil.style.opacity = String(opacity);
    veil.style.transition = transitions.veil;
  }
  if (bar) {
    const p =
      y >= midY ? 0 : y <= minY ? 1 : (midY - y) / Math.max(1, midY - minY);
    bar.style.opacity = String(1 - p);
    bar.style.transform = `translateY(${-8 * p}px) scale(${1 - 0.04 * p})`;
    bar.style.transition = transitions.bar;
    bar.style.pointerEvents = p >= 1 ? "none" : "";
  }
}

function findChantierListSheetNodes(headerRef: RefObject<HTMLElement | null>) {
  const appPages = document.querySelector(".app-pages");
  if (!appPages) return null;
  const sheet = appPages.querySelector<HTMLElement>(".sheet:last-of-type");
  const veil = appPages.querySelector<HTMLElement>(".sheet-veil:last-of-type");
  const bar = headerRef.current;
  const root = sheet?.parentElement;
  if (!sheet || !root) return null;
  return { sheet, veil, bar, root };
}
const AKNO_MAPKIT_BRIDGE = "__aknoMapkitBridgeInstalled";
const AKNO_MAPKIT_MAP = "__aknoMapkitMap";
const AKNO_LEAFLET_MAP = "__aknoLeafletMap";

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function installAknoMapkitBridge() {
  if (typeof window === "undefined") return;
  if ((window as unknown as Record<string, unknown>)[AKNO_MAPKIT_BRIDGE]) {
    return;
  }
  const mk = window.mapkit;
  const proto = mk?.Map?.prototype;
  const regionDesc = proto
    ? Object.getOwnPropertyDescriptor(proto, "region")
    : null;
  if (!proto || !regionDesc?.get) return;
  const origGet = regionDesc.get;
  Object.defineProperty(proto, "region", {
    configurable: true,
    get() {
      (window as unknown as Record<string, unknown>)[AKNO_MAPKIT_MAP] = this;
      return origGet.call(this);
    },
  });
  (window as unknown as Record<string, unknown>)[AKNO_MAPKIT_BRIDGE] = true;
}

function installLeafletMapCapture() {
  const proto = L.Map.prototype as L.Map & { __aknoCapture?: boolean };
  if (proto.__aknoCapture) return;
  const bind = (name: "setView" | "flyTo") => {
    const orig = proto[name] as (
      this: L.Map,
      ...args: unknown[]
    ) => L.Map;
    proto[name] = function (this: L.Map, ...args: unknown[]) {
      (window as unknown as Record<string, unknown>)[AKNO_LEAFLET_MAP] = this;
      return orig.apply(this, args);
    };
  };
  bind("setView");
  bind("flyTo");
  proto.__aknoCapture = true;
}

installLeafletMapCapture();

function getAknoMapkitMap(): unknown | null {
  installAknoMapkitBridge();
  return (window as unknown as Record<string, unknown>)[AKNO_MAPKIT_MAP] ?? null;
}

function readMapkitRegion(m: unknown): MapRegionState | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const map = m as any;
  const r = map?.region;
  const c = r?.center;
  const s = r?.span;
  if (!c || !s) return null;
  const lat = Number(c.latitude);
  const lng = Number(c.longitude);
  const latSpan = Number(s.latitudeDelta);
  const lngSpan = Number(s.longitudeDelta);
  if (![lat, lng, latSpan, lngSpan].every((n) => Number.isFinite(n))) return null;
  if (latSpan <= 0 || lngSpan <= 0) return null;
  return { lat, lng, latSpan, lngSpan };
}

function applyMapkitRegion(
  m: unknown,
  state: MapRegionState,
  animate: boolean,
): boolean {
  const mk = window.mapkit;
  if (!mk) return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (m as any).setRegionAnimated(
      new mk.CoordinateRegion(
        new mk.Coordinate(state.lat, state.lng),
        new mk.CoordinateSpan(state.latSpan, state.lngSpan),
      ),
      animate,
    );
    return true;
  } catch {
    return false;
  }
}

function touchMapkitRegionReader(appleMapRef: RefObject<AppleMapApi | null>) {
  appleMapRef.current?.zoom();
}

function getLeafletMapFromBridge(): L.Map | null {
  const m = (window as unknown as Record<string, unknown>)[AKNO_LEAFLET_MAP];
  return m instanceof L.Map ? m : null;
}

function readLeafletView(m: L.Map): LeafletMapView {
  const c = m.getCenter();
  return { lat: c.lat, lng: c.lng, zoom: m.getZoom() };
}

let openNewChantierHandler: (() => void) | null = null;
let openHistoryHandler: (() => void) | null = null;

const ANNECY = { lat: 45.8992, lng: 6.1294 };
const GEOCODE_TIMEOUT_MS = 6000;
function mapFlyOffsetY() {
  const h = window.innerHeight;
  return Math.round(h * 0.14);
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
  scrollHostEnabled,
}: {
  chantiers: Chantier[];
  onSelect: (c: Chantier) => void;
  interactionLocked: boolean;
  scrollHostEnabled: boolean;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!scrollHostEnabled) return undefined;
    const root = bodyRef.current;
    if (!root) return undefined;
    const scrollHost = root.closest<HTMLElement>(".sheet-content");
    if (!scrollHost) return undefined;
    scrollHost.classList.add("chantier-sheet-scroll-host");
    return () => scrollHost.classList.remove("chantier-sheet-scroll-host");
  }, [scrollHostEnabled]);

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

function ChantierFicheSlidePanel({
  children,
  onEnterComplete,
}: {
  children: ReactNode;
  onEnterComplete?: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const transition = motionTransitionStandard(reduceMotion);

  return (
    <motion.div
      style={{
        position: "relative",
        zIndex: 2,
        display: "flex",
        flexDirection: "column",
        minHeight: "calc(100% + 1px)",
        background: "#ffffff",
        touchAction: "pan-y pinch-zoom",
      }}
      initial={motionPushPanelPhase(reduceMotion, "initial")}
      animate={motionPushPanelPhase(reduceMotion, "animate")}
      exit={motionPushPanelPhase(reduceMotion, "exit")}
      transition={transition}
      onAnimationComplete={(def) => {
        if (def === "animate") onEnterComplete?.();
      }}
    >
      {children}
    </motion.div>
  );
}

function ChantierSheetStack({
  chantiers,
  ficheChantier,
  navAnimating,
  onNavAnimating,
  onSelectChantier,
  onPopFiche,
  onOpenEmployee,
  onFicheMountedForSheetSnap,
}: {
  chantiers: Chantier[];
  ficheChantier: Chantier | null;
  navAnimating: boolean;
  onNavAnimating: (v: boolean) => void;
  onSelectChantier: (c: Chantier) => void;
  onPopFiche: () => void;
  onOpenEmployee: (id: string) => void;
  onFicheMountedForSheetSnap: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const transition = motionTransitionStandard(reduceMotion);
  const pushed = Boolean(ficheChantier);
  const interactionLocked = navAnimating || pushed;

  return (
    <div
      style={{
        position: "relative",
        minHeight: "calc(100% + 1px)",
      }}
    >
      <motion.div
        style={{
          display: "flex",
          flexDirection: "column",
          pointerEvents: pushed ? "none" : "auto",
          ...(pushed
            ? {
                position: "absolute",
                inset: 0,
                width: "100%",
              }
            : {}),
        }}
        initial={false}
        animate={motionPushUnderTarget(reduceMotion, pushed)}
        transition={transition}
      >
        <ChantierSheetBody
          chantiers={chantiers}
          onSelect={onSelectChantier}
          interactionLocked={interactionLocked}
          scrollHostEnabled={!pushed}
        />
      </motion.div>
      <AnimatePresence
        initial={false}
        onExitComplete={() => onNavAnimating(false)}
      >
        {ficheChantier ? (
          <ChantierFicheSlidePanel
            key={ficheChantier.id}
            onEnterComplete={() => {
              onNavAnimating(false);
              onFicheMountedForSheetSnap();
            }}
          >
            <ChantierFiche
              chantier={ficheChantier}
              onOpenEmployee={onOpenEmployee}
              onClose={onPopFiche}
              embeddedInSheet
            />
          </ChantierFicheSlidePanel>
        ) : null}
      </AnimatePresence>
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
  const [navAnimating, setNavAnimating] = useState(false);
  const reduceMotion = useReducedMotion() ?? false;
  const mapRef = useRef<MapApi>(null);
  const appleMapRef = useRef<AppleMapApi>(null);
  const preFicheMapkitViewRef = useRef<MapRegionState | null>(null);
  const preFicheLeafletViewRef = useRef<LeafletMapView | null>(null);
  const liveMapkitViewRef = useRef<MapRegionState | null>(null);
  const mapCameraRafRef = useRef<number | null>(null);
  const sheetSnapSpringRef = useRef<ReturnType<typeof animate> | null>(null);
  const ficheSheetSnapDoneIdRef = useRef<string | null>(null);
  const appPagesMount = useAppPagesMount();

  /** Cran 1 (milieu) : positions[1] === midY dans useSheetGesture. */
  const snapListSheetToMid = useCallback(
    (instant = false) => {
      const nodes = findChantierListSheetNodes(headerRef);
      if (!nodes) return;
      const { sheet, veil, bar, root } = nodes;
      const { minY, midY } = chantierSheetSnapLimits(root);
      const from = readSheetTranslateY(getComputedStyle(sheet).transform);
      if (Math.abs(from - midY) <= SHEET_MID_SNAP_TOLERANCE) {
        const content = sheet.querySelector<HTMLElement>(".sheet-content");
        content?.classList.add("sheet-content--locked");
        return;
      }

      sheetSnapSpringRef.current?.stop();
      sheetSnapSpringRef.current = null;

      const finishAtMid = () => {
        const content = sheet.querySelector<HTMLElement>(".sheet-content");
        content?.classList.add("sheet-content--locked");
      };

      if (instant || reduceMotion) {
        paintChantierSheetAt(sheet, veil, bar, midY, midY, minY, {
          sheet: "none",
          veil: "none",
          bar: "none",
        });
        finishAtMid();
        return;
      }

      sheet.classList.add("sheet--animating");
      veil?.classList.add("sheet-veil--animating");
      const noopTransition = { sheet: "none", veil: "none", bar: "none" };
      sheetSnapSpringRef.current = animate(from, midY, {
        ...MOTION_SPRING_STANDARD,
        onUpdate: (y) => {
          paintChantierSheetAt(sheet, veil, bar, y, midY, minY, noopTransition);
        },
        onComplete: () => {
          sheetSnapSpringRef.current = null;
          sheet.classList.remove("sheet--animating");
          veil?.classList.remove("sheet-veil--animating");
          paintChantierSheetAt(sheet, veil, bar, midY, midY, minY, noopTransition);
          finishAtMid();
        },
      });
    },
    [headerRef, reduceMotion],
  );

  const snapListSheetToMidOnceAfterFicheMount = useCallback(() => {
    const id = ficheChantier?.id;
    if (!id || ficheSheetSnapDoneIdRef.current === id) return;
    ficheSheetSnapDoneIdRef.current = id;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        snapListSheetToMid(reduceMotion);
      });
    });
  }, [ficheChantier?.id, reduceMotion, snapListSheetToMid]);

  const mapPinSelectedId = ficheChantier?.id ?? null;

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

  const cancelMapCameraAnim = useCallback(() => {
    if (mapCameraRafRef.current != null) {
      cancelAnimationFrame(mapCameraRafRef.current);
      mapCameraRafRef.current = null;
    }
  }, []);

  const captureMapkitViewBeforeFiche = useCallback((): MapRegionState | null => {
    installAknoMapkitBridge();
    touchMapkitRegionReader(appleMapRef);
    const fromLive = liveMapkitViewRef.current;
    if (fromLive) return fromLive;
    const m = getAknoMapkitMap();
    return m ? readMapkitRegion(m) : null;
  }, []);

  const captureLeafletViewBeforeFiche = useCallback((): LeafletMapView | null => {
    const leaf = getLeafletMapFromBridge();
    return leaf ? readLeafletView(leaf) : null;
  }, []);

  const restorePreFicheMapView = useCallback(
    (instant = false) => {
      cancelMapCameraAnim();
      if (!mapkitFailed) {
        const target = preFicheMapkitViewRef.current;
        if (!target) return;
        installAknoMapkitBridge();
        touchMapkitRegionReader(appleMapRef);
        const m = getAknoMapkitMap();
        if (!m) return;
        const from = readMapkitRegion(m);
        if (!from) {
          applyMapkitRegion(m, target, !instant);
          return;
        }
        if (instant || reduceMotion) {
          applyMapkitRegion(m, target, false);
          return;
        }
        const duration = MAP_CAMERA_RESTORE_MS;
        const t0 = performance.now();
        const frame = (now: number) => {
          const p = Math.min(1, Math.max(0, (now - t0) / duration));
          const eased = easeInOutCubic(p);
          const next: MapRegionState = {
            lat: lerp(from.lat, target.lat, eased),
            lng: lerp(from.lng, target.lng, eased),
            latSpan: lerp(from.latSpan, target.latSpan, eased),
            lngSpan: lerp(from.lngSpan, target.lngSpan, eased),
          };
          if (!applyMapkitRegion(m, next, false)) {
            mapCameraRafRef.current = null;
            return;
          }
          if (p < 1) {
            mapCameraRafRef.current = requestAnimationFrame(frame);
          } else {
            mapCameraRafRef.current = null;
            applyMapkitRegion(m, target, false);
          }
        };
        mapCameraRafRef.current = requestAnimationFrame(frame);
        return;
      }
      const target = preFicheLeafletViewRef.current;
      if (!target) return;
      const instantFly = instant || reduceMotion;
      mapRef.current?.flyTo(target.lat, target.lng, {
        zoom: target.zoom,
        instant: instantFly,
      });
    },
    [cancelMapCameraAnim, mapkitFailed, reduceMotion],
  );

  const popFiche = useCallback(() => {
    if (!ficheChantier) return;
    setNavAnimating(true);
    restorePreFicheMapView(reduceMotion);
    closeFiche();
  }, [closeFiche, ficheChantier, reduceMotion, restorePreFicheMapView]);

  const flyToChantierOnMap = useCallback(
    (c: Chantier) => {
      const offsetY = mapFlyOffsetY();
      if (!mapkitFailed) {
        appleMapRef.current?.flyTo(c.lat, c.lng, {
          offsetY,
          instant: reduceMotion,
        });
      } else {
        const baseZoom = mapRef.current?.zoom() ?? 12;
        const zoom = Math.max(3, Math.round(baseZoom - FICHE_OPEN_ZOOM_DELTA));
        mapRef.current?.flyTo(c.lat, c.lng, {
          offsetY,
          zoom,
          instant: reduceMotion,
        });
      }
    },
    [mapkitFailed, reduceMotion],
  );

  const openChantier = useCallback(
    (c: Chantier) => {
      if (navAnimating) return;
      if (ficheChantier?.id === c.id) return;
      if (ficheChantier) {
        setNavAnimating(true);
        ficheSheetSnapDoneIdRef.current = null;
        openFiche(c.id);
        flyToChantierOnMap(c);
        return;
      }
      if (!mapkitFailed) {
        preFicheMapkitViewRef.current = captureMapkitViewBeforeFiche();
      } else {
        preFicheLeafletViewRef.current = captureLeafletViewBeforeFiche();
      }
      ficheSheetSnapDoneIdRef.current = null;
      setNavAnimating(true);
      openFiche(c.id);
      flyToChantierOnMap(c);
    },
    [
      captureLeafletViewBeforeFiche,
      captureMapkitViewBeforeFiche,
      ficheChantier?.id,
      flyToChantierOnMap,
      mapkitFailed,
      navAnimating,
      openFiche,
    ],
  );

  useLayoutEffect(() => {
    const appPages = document.querySelector(".app-pages");
    if (!(appPages instanceof HTMLElement)) return undefined;
    appPages.classList.toggle("chantier-fiche-open", Boolean(ficheChantier));
    return () => appPages.classList.remove("chantier-fiche-open");
  }, [ficheChantier]);

  useEffect(() => {
    if (!ficheChantier) {
      ficheSheetSnapDoneIdRef.current = null;
    }
  }, [ficheChantier]);

  useLayoutEffect(() => {
    installAknoMapkitBridge();
    touchMapkitRegionReader(appleMapRef);
  }, []);

  useEffect(() => {
    if (mapkitFailed || ficheChantier || navAnimating) return undefined;
    let raf = 0;
    const tick = () => {
      touchMapkitRegionReader(appleMapRef);
      const m = getAknoMapkitMap();
      const region = m ? readMapkitRegion(m) : null;
      if (region) liveMapkitViewRef.current = region;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ficheChantier, mapkitFailed, navAnimating]);

  useEffect(
    () => () => {
      cancelMapCameraAnim();
      sheetSnapSpringRef.current?.stop();
      sheetSnapSpringRef.current = null;
    },
    [cancelMapCameraAnim],
  );

  useLayoutEffect(() => {
    const mapRoot = document.querySelector<HTMLElement>(".chantier-map-root");
    if (!mapRoot) return undefined;
    const onFiche = Boolean(ficheChantier);
    mapRoot.classList.toggle("chantier-map-root--fiche-focus", onFiche);

    const syncMapkitPinBoost = () => {
      mapRoot
        .querySelectorAll<HTMLElement>('div[style*="width: 56px"]')
        .forEach((root) => {
          const pin = root.firstElementChild as HTMLElement | null;
          if (!pin) return;
          const selected = root.style.zIndex === "10";
          if (onFiche && selected) {
            pin.style.transform = "scale(1.5)";
            pin.style.filter = "drop-shadow(0 4px 8px rgba(0,0,0,0.35))";
          } else {
            pin.style.transform = "";
            pin.style.filter = "";
          }
        });
    };

    syncMapkitPinBoost();
    const timer = onFiche
      ? window.setInterval(syncMapkitPinBoost, 250)
      : undefined;

    return () => {
      if (timer) window.clearInterval(timer);
      mapRoot.classList.remove("chantier-map-root--fiche-focus");
      syncMapkitPinBoost();
    };
  }, [ficheChantier]);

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
      <AppleSheet
        title={ficheChantier ? "" : "Chantiers en cours"}
        headerRef={headerRef}
      >
        <ChantierSheetStack
          chantiers={chantiersEnCours}
          ficheChantier={ficheChantier}
          navAnimating={navAnimating}
          onNavAnimating={setNavAnimating}
          onSelectChantier={openChantier}
          onPopFiche={popFiche}
          onOpenEmployee={openEmployee}
          onFicheMountedForSheetSnap={snapListSheetToMidOnceAfterFicheMount}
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