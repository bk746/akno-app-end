import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type RefObject,
} from "react";
import { AnimatePresence, useReducedMotion } from "motion/react";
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
  useChantiers,
  type Chantier,
} from "../store/chantiers";
import {
  ChantierFiche,
  clientCityLine,
  type ChantierFicheOpenSnap,
} from "./ChantierFiche";
import {
  clearChantierDeepLink,
  takeChantierDeepLink,
} from "../components/ChantierFiche/ChantierFiche";
import { ChantierList } from "./ChantierList";
import {
  ChantierMapMarkers,
  fitAllVisibleChantiersOnMap,
  visibleChantierMapPoints,
  type ChantierMapPadding,
} from "./ChantierMapMarkers";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import { PLAN_LIMITS, normalizePlanId, type PlanId } from "../onboarding/plans";
import { supabase } from "../lib/supabase";
import "../components/ChantierMap/ChantierMap.css";
import { SetupGate } from "../components/setup/SetupGate";
import "./ChantierPage.css";

type LiteUpgradeSheetKind = "chantier_actif";

function isChantierActif(c: Chantier): boolean {
  return c.status !== "Terminé";
}

function planFromUserMetadata(
  meta: Record<string, unknown> | undefined,
): PlanId | null {
  return normalizePlanId(meta?.plan);
}

async function openAknoForfaits() {
  const { error } = await supabase.auth.updateUser({
    data: { onboarding_pending: true, onboarding_step: "forfait" },
  });
  if (error) return;
  await supabase.auth.refreshSession();
}

function liteChantierLimitTitle(): string {
  const n = PLAN_LIMITS.lite.chantiersActifs;
  if (n == null) return "Limite du forfait Lite";
  const suffix = n === 1 ? "chantier actif" : "chantiers actifs";
  return `Le forfait Lite inclut ${n} ${suffix}`;
}

function LiteUpgradeSheetBody({
  kind,
  onClose,
}: {
  kind: LiteUpgradeSheetKind;
  onClose: () => void;
}) {
  const message =
    kind === "chantier_actif"
      ? "Passe en Standard pour suivre tous tes chantiers en même temps."
      : "";

  return (
    <div className="chantier-lite-limit-sheet">
      <p className="chantier-lite-limit-sheet__message">{message}</p>
      <button
        type="button"
        className="chantier-lite-limit-sheet__primary"
        onClick={() => {
          void openAknoForfaits();
          onClose();
        }}
      >
        Passer en Standard
      </button>
      <button
        type="button"
        className="chantier-lite-limit-sheet__secondary"
        onClick={onClose}
      >
        Plus tard
      </button>
    </div>
  );
}

bootstrapMapkitEarly();

let openNewChantierHandler: (() => void) | null = null;
let openHistoryHandler: (() => void) | null = null;

const ANNECY = { lat: 45.8992, lng: 6.1294 };
const GEOCODE_TIMEOUT_MS = 1500;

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

function snapLimitsForListSheet(sheet: HTMLElement | null) {
  const root =
    sheet?.parentElement ??
    document.querySelector<HTMLElement>(".app-pages");
  const height = root?.getBoundingClientRect().height ?? window.innerHeight;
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
): ChantierFicheOpenSnap {
  const candidates: [ChantierFicheOpenSnap, number][] = [
    ["top", limits.minY],
    ["mid", limits.midY],
    ["bottom", limits.maxY],
  ];
  let best = Infinity;
  let snap: ChantierFicheOpenSnap = "mid";
  for (const [name, py] of candidates) {
    const d = Math.abs(y - py);
    if (d < best) {
      best = d;
      snap = name;
    }
  }
  return snap;
}

function computeFicheOpenFromListSheet(listRestYRef: MutableRefObject<number>) {
  const listSheet = chantierListSheetEl();
  const limits = snapLimitsForListSheet(listSheet);
  const currentY = listSheet
    ? readSheetTranslateYFromDom(getComputedStyle(listSheet).transform)
    : limits.midY;
  listRestYRef.current = currentY;
  /** Au moins le cran médian (~50 % écran) : translateY plus petit = feuille plus haute. */
  const translateY = Math.min(currentY, limits.midY);
  const snap = nearestListSheetSnap(translateY, limits);
  return { translateY, snap };
}

const MAP_FLY_SIDE_PX = 40;
const MAP_FLY_TOP_FALLBACK_PX = 110;

function readSafeAreaBottomInsetPx(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-bottom:env(safe-area-inset-bottom);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
  probe.remove();
  return top;
}

function ficheMapFocusPadding(
  mapRoot: HTMLDivElement | null,
): { top: number; right: number; bottom: number; left: number } {
  const mapRect = mapRoot?.getBoundingClientRect();
  let top = MAP_FLY_TOP_FALLBACK_PX;
  const topBar = document.querySelector<HTMLElement>(".chantier-page__top-bar");
  if (mapRect && topBar) {
    top = Math.max(0, topBar.getBoundingClientRect().bottom - mapRect.top);
  }
  let bottom = 280;
  const fiche =
    document.querySelector<HTMLElement>(".chantier-fiche-sheet") ??
    chantierListSheetEl();
  if (mapRect && fiche) {
    bottom = Math.max(0, mapRect.bottom - fiche.getBoundingClientRect().top);
  }
  return {
    top,
    right: MAP_FLY_SIDE_PX,
    bottom,
    left: MAP_FLY_SIDE_PX,
  };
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

function parseChantierDraftAddress(full: string): {
  address?: string;
  postalCode?: string;
  city?: string;
} {
  const t = full.trim();
  const m = t.match(/^(.+?),\s*(\d{5})\s+(.+)$/);
  if (m) {
    return { address: m[1]?.trim(), postalCode: m[2], city: m[3]?.trim() };
  }
  const m2 = t.match(/(\d{5})\s+(.+)$/);
  if (m2) {
    return {
      address: t.slice(0, m2.index).replace(/,\s*$/, "").trim() || undefined,
      postalCode: m2[1],
      city: m2[2]?.trim(),
    };
  }
  return { address: t || undefined };
}

function readPostalFromGeocodeData(data: unknown): string | null {
  const r = (data as { results?: Record<string, unknown>[] })?.results?.[0];
  if (!r) return null;
  const direct = String(r.postalCode ?? "").trim();
  if (/^\d{5}$/.test(direct)) return direct;
  const formatted = String(r.formattedAddress ?? "").trim();
  const m = formatted.match(/\b(\d{5})\b/);
  return m ? m[1] : null;
}

function geocodeChantierDraftAddress(
  address: string,
  expectedPostal?: string,
): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (window as any).mapkit;
    if (!mk?.Geocoder) {
      resolve(null);
      return;
    }
    let done = false;
    const finish = (v: { lat: number; lng: number } | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(v);
    };
    const timer = window.setTimeout(() => finish(null), GEOCODE_TIMEOUT_MS);
    try {
      new mk.Geocoder({ language: "fr-FR" }).lookup(
        address,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (error: unknown, data: any) => {
          const coord = data?.results?.[0]?.coordinate;
          if (error || !coord) {
            finish(null);
            return;
          }
          const expected = expectedPostal?.trim();
          if (expected && /^\d{5}$/.test(expected)) {
            const found = readPostalFromGeocodeData(data);
            if (!found || found !== expected) {
              finish(null);
              return;
            }
          }
          finish({ lat: coord.latitude, lng: coord.longitude });
        },
      );
    } catch {
      finish(null);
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
              data-tour="mission-chantier-add"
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
  tabActive?: boolean;
};

function ChantierPageContent({
  headerRef,
  tabActive = true,
}: ChantierPageProps) {
  const {
    chantiers,
    addChantierAsync,
    commitChantierToStore,
    refreshChantiersFromSupabase,
  } = useChantiers();

  const [selectedChantierId, setSelectedChantierId] = useState<string | null>(
    null,
  );
  const [fichePresent, setFichePresent] = useState(false);
  const [ficheOpenTranslateY, setFicheOpenTranslateY] = useState(0);
  const [ficheOpenSnap, setFicheOpenSnap] =
    useState<ChantierFicheOpenSnap>("mid");
  const pendingCreatedChantierRef = useRef<Chantier | null>(null);

  const selectedChantier = useMemo(() => {
    if (!selectedChantierId) return null;
    const stored = chantiers.find((c) => c.id === selectedChantierId);
    if (stored) return stored;
    const pending = pendingCreatedChantierRef.current;
    return pending?.id === selectedChantierId ? pending : null;
  }, [chantiers, selectedChantierId]);

  const listSheetRestYRef = useRef(0);

  const [newOpen, setNewOpen] = useState(false);
  const [liteUpgradeSheet, setLiteUpgradeSheet] =
    useState<LiteUpgradeSheetKind | null>(null);
  const [plan, setPlan] = useState<PlanId | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [topBarPill, setTopBarPill] = useState<HTMLElement | null>(null);
  const [mapkitFailed, setMapkitFailed] = useState(false);
  const mapRef = useRef<MapApi>(null);
  const appleMapRef = useRef<AppleMapApi>(null);
  const mapRootRef = useRef<HTMLDivElement>(null);
  const ficheOpenedAtRef = useRef(0);
  const reduceMotion = useReducedMotion() ?? false;

  const handleMapkitUnavailable = useCallback(() => {
    setMapkitFailed(true);
  }, []);

  const focusMapOnChantier = useCallback(
    (chantier: Chantier) => {
      if (mapkitFailed) return;
      const lat = Number(chantier.lat);
      const lng = Number(chantier.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      appleMapRef.current?.focusChantierForFiche(
        lat,
        lng,
        ficheMapFocusPadding(mapRootRef.current),
      );
    },
    [mapkitFailed],
  );

  const restoreListSheetPosition = useCallback(() => {
    const listSheet = chantierListSheetEl();
    if (listSheet) {
      setListSheetTranslateInstant(listSheet, listSheetRestYRef.current);
    }
  }, []);

  const fitMapOverview = useCallback(() => {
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
  }, [chantiers, mapkitFailed]);

  const handleOpenChantierFiche = useCallback(
    (chantier: Chantier) => {
      if (selectedChantierId === chantier.id) return;

      if (selectedChantierId != null) {
        ficheOpenedAtRef.current = performance.now();
        setFichePresent(true);
        setSelectedChantierId(chantier.id);
        focusMapOnChantier(chantier);
        return;
      }

      const { translateY, snap } = computeFicheOpenFromListSheet(listSheetRestYRef);
      setFicheOpenTranslateY(translateY);
      setFicheOpenSnap(snap);
      ficheOpenedAtRef.current = performance.now();
      setFichePresent(true);
      setSelectedChantierId(chantier.id);
      focusMapOnChantier(chantier);
    },
    [focusMapOnChantier, selectedChantierId],
  );

  useEffect(() => {
    const id = takeChantierDeepLink();
    if (!id) return;
    const chantier = chantiers.find((c) => c.id === id);
    if (!chantier) return;
    clearChantierDeepLink();
    handleOpenChantierFiche(chantier);
  }, [chantiers, handleOpenChantierFiche]);

  useEffect(() => {
    if (selectedChantierId == null) return;
    if (chantiers.some((c) => c.id === selectedChantierId)) return;
    if (pendingCreatedChantierRef.current?.id === selectedChantierId) return;
    setFichePresent(false);
    setSelectedChantierId(null);
    restoreListSheetPosition();
    fitMapOverview();
  }, [chantiers, fitMapOverview, restoreListSheetPosition, selectedChantierId]);

  const handleCloseChantierFiche = useCallback(() => {
    pendingCreatedChantierRef.current = null;
    setFichePresent(false);
    setSelectedChantierId(null);
    restoreListSheetPosition();
    fitMapOverview();
  }, [fitMapOverview, restoreListSheetPosition]);

  const handleChantierMarkerSelect = useCallback(
    (chantierId: string) => {
      const chantier = chantiers.find((c) => c.id === chantierId);
      if (chantier) handleOpenChantierFiche(chantier);
    },
    [chantiers, handleOpenChantierFiche],
  );

  useLayoutEffect(() => {
    const listSheet = chantierListSheetEl();
    const veil = chantierListSheetVeilEl();
    const listHidden = selectedChantierId != null;
    listSheet?.classList.toggle(
      "chantier-list-sheet--selection-hidden",
      listHidden,
    );
    veil?.classList.toggle("chantier-list-sheet--selection-hidden", listHidden);
    if (!listHidden) {
      restoreListSheetPosition();
    }
  }, [restoreListSheetPosition, selectedChantierId]);

  const tryOpenNewChantier = useCallback(() => {
    if (plan === "lite") {
      const limit = PLAN_LIMITS.lite.chantiersActifs;
      if (limit != null) {
        const activeCount = chantiers.filter(isChantierActif).length;
        if (activeCount >= limit) {
          setLiteUpgradeSheet("chantier_actif");
          return;
        }
      }
    }
    setNewOpen(true);
  }, [chantiers, plan]);

  const tryOpenNewChantierRef = useRef(tryOpenNewChantier);
  tryOpenNewChantierRef.current = tryOpenNewChantier;

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshChantiersFromSupabase();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refreshChantiersFromSupabase]);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data: { user } }) => {
      setPlan(planFromUserMetadata(user?.user_metadata));
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setPlan(planFromUserMetadata(session?.user.user_metadata));
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    openNewChantierHandler = () => tryOpenNewChantierRef.current();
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
      const t0 = performance.now();
      let lat = draft.lat;
      let lng = draft.lng;
      if (
        typeof lat !== "number" ||
        typeof lng !== "number" ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng)
      ) {
        const parsed = parseChantierDraftAddress(draft.adresse);
        const geo = await geocodeChantierDraftAddress(
          draft.adresse,
          parsed.postalCode,
        );
        if (geo) {
          lat = geo.lat;
          lng = geo.lng;
        }
      }
      const {
        clientId: _clientId,
        devisId: _devisId,
        lat: _draftLat,
        lng: _draftLng,
        ...input
      } = draft;
      const result = await addChantierAsync(
        { ...input, lat: lat ?? null, lng: lng ?? null },
        { lat: lat ?? null, lng: lng ?? null },
        { deferStoreUpdate: true },
      );
      const tInsert = performance.now();
      if (!result.ok) {
        throw new Error(result.error);
      }

      commitChantierToStore(result.chantier);
      pendingCreatedChantierRef.current = result.chantier;
      const limits = snapLimitsForListSheet(chantierListSheetEl());
      listSheetRestYRef.current = limits.maxY;
      setFicheOpenTranslateY(limits.minY);
      setFicheOpenSnap("top");
      setSelectedChantierId(result.chantier.id);
      const createdLat = Number(result.chantier.lat);
      const createdLng = Number(result.chantier.lng);
      if (Number.isFinite(createdLat) && Number.isFinite(createdLng)) {
        appleMapRef.current?.placeChantierDuringCreate(
          createdLat,
          createdLng,
          reduceMotion,
        );
      }

      const tDone = performance.now();
      console.info(
        `[chantier-create] insert=${Math.round(tInsert - t0)}ms total=${Math.round(tDone - t0)}ms`,
      );
    },
    [addChantierAsync, commitChantierToStore, reduceMotion],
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

  const handleNewChantierModalClose = useCallback(() => {
    setNewOpen(false);
    const created = pendingCreatedChantierRef.current;
    if (!created) return;
    ficheOpenedAtRef.current = performance.now();
    setFichePresent(true);
  }, []);

  const listVisible = selectedChantierId === null;
  const ficheVisible = selectedChantierId !== null;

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
              onBackgroundTap={
                selectedChantierId != null
                  ? () => {
                      if (performance.now() - ficheOpenedAtRef.current < 500) return;
                      handleCloseChantierFiche();
                    }
                  : undefined
              }
              onUnavailable={handleMapkitUnavailable}
              active={tabActive}
            />
          )}
          <ChantierMapMarkers
            mapRootRef={mapRootRef}
            chantiers={chantiers}
            mapkitFailed={mapkitFailed}
            selectedChantierId={selectedChantierId}
            onChantierMarkerSelect={handleChantierMarkerSelect}
          />
        </div>
        <div className="chantier-page__map-gradient" aria-hidden />
      </div>
      <AppleSheet title="Chantiers en cours" headerRef={headerRef}>
        <ChantierList
          onSelect={handleOpenChantierFiche}
          listVisible={listVisible}
          rowMetaLine={clientCityLine}
        />
      </AppleSheet>
      <AnimatePresence>
        {fichePresent && ficheVisible && selectedChantier ? (
          <ChantierFiche
            key="chantier-fiche"
            chantier={selectedChantier}
            openSnap={ficheOpenSnap}
            openTranslateY={ficheOpenTranslateY}
            onClose={handleCloseChantierFiche}
          />
        ) : null}
      </AnimatePresence>
      <ModalSheet
        open={newOpen}
        onClose={handleNewChantierModalClose}
        title=""
        headerBackground="#F2F2F7"
      >
        {newOpen ? (
          <NewChantier
            onClose={handleNewChantierModalClose}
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
      <ModalSheet
        open={liteUpgradeSheet != null}
        onClose={() => setLiteUpgradeSheet(null)}
        title={
          liteUpgradeSheet === "chantier_actif" ? liteChantierLimitTitle() : ""
        }
        headerBackground="#F2F2F7"
      >
        {liteUpgradeSheet ? (
          <LiteUpgradeSheetBody
            kind={liteUpgradeSheet}
            onClose={() => setLiteUpgradeSheet(null)}
          />
        ) : null}
      </ModalSheet>
    </>
  );
}

export function ChantierPage({
  headerRef,
  tabActive = true,
}: ChantierPageProps) {
  return (
    <ChantiersProvider>
      <ChantierPageContent headerRef={headerRef} tabActive={tabActive} />
      <SetupGate page="chantier" />
    </ChantiersProvider>
  );
}