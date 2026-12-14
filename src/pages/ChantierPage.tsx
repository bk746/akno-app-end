import {
  forwardRef,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { History, Map as MapIcon, Satellite, Scan } from "lucide-react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import type { MapApi, MapItem, MapLayer } from "../components/ChantierMap/ChMap";
import { ChantierSaveErrorToast } from "../components/ChantierFiche/ChantierFicheExtras";
import AppleMap, {
  bootstrapMapkitEarly,
  hasStoredMapRegion,
  readStoredMapLayer,
  storeMapLayer,
  type AppleMapApi,
  type MapInsets,
} from "../components/ChantierMap/AppleMap";
import { ChantierHistory } from "../components/ChantierHistory/ChantierHistory";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import {
  NewChantier,
  type NewChantierDraft,
  type NewChantierSeed,
} from "../components/NewChantier/NewChantier";
import { PushPage } from "../components/PushPage/PushPage";
import { ReglagesChantier } from "../ReglagesChantier";
import {
  ChantiersProvider,
  resolveChantierStatus,
  useChantiers,
  type Chantier,
} from "../store/chantiers";
import { ChantierFiche, clientCityLine } from "./ChantierFiche";
import {
  clearChantierDeepLink,
  takeChantierDeepLink,
} from "../components/ChantierFiche/ChantierFiche";
import { ficheSnapPositions, type FicheSnap } from "../components/ChantierFiche/FicheSheet";
import { hapticTap } from "../components/ClientFiche/haptics";
import { ChantierList } from "./ChantierList";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import { PLAN_LIMITS, normalizePlanId, type PlanId } from "../onboarding/plans";
import { supabase } from "../lib/supabase";
import { loadServerPlan, openAbonnement } from "../lib/accountApi";
import "../components/ChantierMap/ChantierMap.css";
import { SetupGate } from "../components/setup/SetupGate";
import "./ChantierPage.css";

/** Carte de secours (Leaflet) chargée seulement si MapKit est indisponible. */
const ChMap = lazy(() => import("../components/ChantierMap/ChMap"));

type LiteUpgradeSheetKind = "chantier_actif";

function isChantierActif(c: Chantier): boolean {
  return c.status !== "Terminé";
}

/** AD-51 · Forfait lu côté serveur (table subscriptions), jamais dans user_metadata. */
async function loadPlan(): Promise<PlanId | null> {
  return normalizePlanId(await loadServerPlan());
}

/** AD-51 · Ouvre Compte › Abonnement (choix Standard / Pro) sans renvoyer l'artisan dans l'onboarding. */
async function openAknoForfaits() {
  openAbonnement();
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

const GEOCODE_TIMEOUT_MS = 1500;
const FRANCE_VIEW = { lat: 46.6, lng: 2.4, zoom: 5 };

function chantierListSheetEl(): HTMLDivElement | null {
  const sheets = document.querySelectorAll<HTMLDivElement>(".app-pages .sheet");
  for (const sheet of sheets) {
    if (!sheet.classList.contains("chantier-fiche-sheet")) return sheet;
  }
  return null;
}

function chantierListSheetVeilEl(): HTMLElement | null {
  const prev = chantierListSheetEl()?.previousElementSibling;
  return prev instanceof HTMLElement && prev.classList.contains("sheet-veil") ? prev : null;
}

function setListSheetHidden(hidden: boolean) {
  for (const el of [chantierListSheetEl(), chantierListSheetVeilEl()]) {
    el?.classList.toggle("chantier-list-sheet--selection-hidden", hidden);
  }
}

function hasCoords(c: Pick<Chantier, "lat" | "lng">): boolean {
  const lat = Number(c.lat);
  const lng = Number(c.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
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
        <h1 className="top-bar__title chantier-page__title">
          <span className="chantier-page__title-capsule">Chantier</span>
        </h1>
        <div ref={ref} className="top-bar__motion">
          <div className="top-bar__pill">
            <button
              type="button"
              className="top-bar__btn"
              aria-label="Ajouter un chantier"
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
    beginOptimisticChantier,
    discardOptimisticChantier,
    commitChantierToStore,
    refreshChantiersIfStale,
  } = useChantiers();
  /** Liste masquée entre « Ajouter » et la montée de la fiche (jamais visible entre les deux). */
  const [createListHold, setCreateListHold] = useState(false);
  /** id réel → id provisoire : la fiche garde son contenu sans fondu quand l'id change. */
  const ficheSwapKeyRef = useRef(new Map<string, string>());

  /** Chantier affiché dans la fiche (reste rempli pendant l'animation de fermeture). */
  const [selectedChantierId, setSelectedChantierId] = useState<string | null>(null);
  /** Fiche ouverte (false : elle glisse vers le bas, puis selectedChantierId repasse à null). */
  const [ficheOpen, setFicheOpen] = useState(false);
  const pendingCreatedChantierRef = useRef<Chantier | null>(null);

  const selectedChantier = useMemo(() => {
    if (!selectedChantierId) return null;
    const stored = chantiers.find((c) => c.id === selectedChantierId);
    if (stored) return stored;
    const pending = pendingCreatedChantierRef.current;
    if (!pending) return null;
    return pending.id === selectedChantierId ||
      ficheSwapKeyRef.current.get(pending.id) === selectedChantierId
      ? pending
      : null;
  }, [chantiers, selectedChantierId]);

  const selectedChantierIdRef = useRef(selectedChantierId);
  selectedChantierIdRef.current = selectedChantierId;
  const ficheOpenRef = useRef(ficheOpen);
  ficheOpenRef.current = ficheOpen;

  const [newOpen, setNewOpen] = useState(false);
  const [newSeed, setNewSeed] = useState<NewChantierSeed | null>(null);
  const [newError, setNewError] = useState<string | null>(null);
  /** Création en cours : la fiche s'ouvre quand la feuille est descendue ET le chantier enregistré. */
  const createFlowRef = useRef<{
    modalClosed: boolean;
    chantier: Chantier | null;
    failed: boolean;
    seed: NewChantierSeed | null;
    /** Création optimiste : fiche ouverte tout de suite sur un id provisoire. */
    optimistic: boolean;
    /** id affiché (provisoire puis réel). */
    currentId: string | null;
    /** AD-100 · la fiche attend la fermeture de la feuille (validation « Chantier créé » affichée) : appeler pour la lancer. */
    releaseFiche?: () => void;
  } | null>(null);
  const [liteUpgradeSheet, setLiteUpgradeSheet] =
    useState<LiteUpgradeSheetKind | null>(null);
  const [plan, setPlan] = useState<PlanId | null>(null);
  const liteLimitHitRef = useRef(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [topBarPill, setTopBarPill] = useState<HTMLElement | null>(null);
  const [topBarEl, setTopBarEl] = useState<HTMLElement | null>(null);
  const [mapkitFailed, setMapkitFailed] = useState(false);
  const [layer, setLayer] = useState<MapLayer>(() => readStoredMapLayer());
  const mapRef = useRef<MapApi>(null);
  const appleMapRef = useRef<AppleMapApi>(null);
  const mapRootRef = useRef<HTMLDivElement>(null);
  const ficheOpenedAtRef = useRef(0);
  /** Haut de la fiche (px) sur son dernier cran visé. */
  const ficheTopRef = useRef<number | null>(null);

  const handleMapkitUnavailable = useCallback(() => {
    setMapkitFailed(true);
  }, []);

  /** Repères : tous les chantiers non terminés et localisés (plus aucune restriction de zone). */
  const mapItems = useMemo<MapItem[]>(
    () =>
      chantiers
        .filter((c) => !c.id.startsWith("demo-") && hasCoords(c))
        .filter((c) => !resolveChantierStatus(c).finished || c.id === selectedChantierId)
        .map((c) => ({
          id: c.id,
          lat: Number(c.lat),
          lng: Number(c.lng),
          color: resolveChantierStatus(c).color,
          label: c.title,
        })),
    [chantiers, selectedChantierId],
  );

  /* ── Marges de la carte : zone visible entre la barre du haut et la feuille ── */
  const topInset = useCallback((): number => {
    const root = mapRootRef.current;
    const header = topBarEl;
    if (!root || !header) return 100;
    return Math.max(0, header.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 8);
  }, [topBarEl]);

  const insetsForSheetTop = useCallback(
    (sheetTop: number): MapInsets => {
      const h = mapRootRef.current?.offsetHeight || window.innerHeight;
      const top = topInset();
      const bottom = Math.min(Math.max(0, h - sheetTop), Math.max(0, h - top - 140));
      return { top, bottom };
    },
    [topInset],
  );

  const listSheetTop = useCallback((): number => {
    const root = mapRootRef.current;
    const sheet = chantierListSheetEl();
    const h = root?.offsetHeight || window.innerHeight;
    if (!root || !sheet) return h * 0.65;
    return sheet.getBoundingClientRect().top - root.getBoundingClientRect().top;
  }, []);

  const syncInsetsToList = useCallback(
    (keepView = true) => {
      if (ficheOpenRef.current) return;
      appleMapRef.current?.setInsets(insetsForSheetTop(listSheetTop()), keepView);
    },
    [insetsForSheetTop, listSheetTop],
  );

  const ficheFocusInsets = useCallback((): MapInsets => {
    const h = mapRootRef.current?.offsetHeight || window.innerHeight;
    const mid = ficheSnapPositions(h).mid;
    const cur = ficheTopRef.current;
    const top = ficheOpenRef.current && cur != null && cur > h * 0.3 ? cur : mid;
    return insetsForSheetTop(top);
  }, [insetsForSheetTop]);

  const focusMapOnChantier = useCallback(
    (chantier: Chantier) => {
      if (!hasCoords(chantier)) return;
      const lat = Number(chantier.lat);
      const lng = Number(chantier.lng);
      if (mapkitFailed) {
        mapRef.current?.flyTo(lat, lng, { zoom: 15 });
        return;
      }
      appleMapRef.current?.focus(lat, lng, { insets: ficheFocusInsets() });
    },
    [ficheFocusInsets, mapkitFailed],
  );

  const fitMapOverview = useCallback(() => {
    if (mapkitFailed) {
      const pts = mapItems.map((it) => ({ lat: it.lat, lng: it.lng }));
      if (pts.length > 0) mapRef.current?.fit(pts);
      return;
    }
    appleMapRef.current?.fitAll(true);
  }, [mapItems, mapkitFailed]);

  /* ── Premier affichage : marges calées sur la liste, puis vue d'ensemble si aucune vue mémorisée ── */
  const firstFrameDoneRef = useRef(false);
  useLayoutEffect(() => {
    if (mapkitFailed) return;
    // La liste monte depuis le bas (animateIn) : on vise directement son cran de repos (65 %).
    const h = mapRootRef.current?.offsetHeight || window.innerHeight;
    appleMapRef.current?.setInsets(insetsForSheetTop(h * 0.65), false);
  }, [insetsForSheetTop, mapkitFailed]);
  useEffect(() => {
    if (firstFrameDoneRef.current || mapkitFailed) return;
    if (mapItems.length === 0) return;
    firstFrameDoneRef.current = true;
    if (!hasStoredMapRegion()) appleMapRef.current?.fitAll(false);
  }, [mapItems.length, mapkitFailed]);

  /* ── Feuille liste : haptique au changement de cran + marges de carte ── */
  useEffect(() => {
    const sheet = chantierListSheetEl();
    if (!sheet) return undefined;
    let lastTop: number | null = null;
    const onEnd = (e: TransitionEvent) => {
      if (e.target !== sheet || e.propertyName !== "transform") return;
      const top = Math.round(sheet.getBoundingClientRect().top);
      // La première fin de transition est l'entrée de la feuille : pas d'haptique.
      if (lastTop != null && Math.abs(top - lastTop) > 24 && !ficheOpenRef.current) void hapticTap("light");
      lastTop = top;
      syncInsetsToList(true);
    };
    sheet.addEventListener("transitionend", onEnd);
    return () => sheet.removeEventListener("transitionend", onEnd);
  }, [syncInsetsToList]);

  /* ── Fiche ── */
  const handleOpenChantierFiche = useCallback(
    (chantier: Chantier) => {
      if (ficheOpenRef.current && selectedChantierIdRef.current === chantier.id) return;
      ficheOpenedAtRef.current = performance.now();
      setSelectedChantierId(chantier.id);
      setFicheOpen(true);
      setListSheetHidden(true);
      focusMapOnChantier(chantier);
    },
    [focusMapOnChantier],
  );

  const handleCloseChantierFiche = useCallback(() => {
    pendingCreatedChantierRef.current = null;
    // La liste réapparaît tout de suite sous la fiche qui descend ; la carte reste où elle est (comme Plans).
    setFicheOpen(false);
    setListSheetHidden(createFlowRef.current != null);
    ficheTopRef.current = null;
    syncInsetsToListSoon();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncInsetsToListRef = useRef(syncInsetsToList);
  syncInsetsToListRef.current = syncInsetsToList;
  function syncInsetsToListSoon() {
    requestAnimationFrame(() => syncInsetsToListRef.current(true));
  }

  const handleFicheClosed = useCallback(() => {
    if (ficheOpenRef.current) return;
    setSelectedChantierId(null);
  }, []);

  const handleFicheSnapTarget = useCallback(
    (snap: FicheSnap, topPx: number) => {
      ficheTopRef.current = topPx;
      if (snap === "top" || mapkitFailed) return;
      appleMapRef.current?.setInsets(insetsForSheetTop(topPx), true);
    },
    [insetsForSheetTop, mapkitFailed],
  );

  useEffect(() => {
    const id = takeChantierDeepLink();
    if (!id) return;
    const chantier = chantiers.find((c) => c.id === id);
    if (!chantier) return;
    clearChantierDeepLink();
    handleOpenChantierFiche(chantier);
  }, [chantiers, handleOpenChantierFiche]);

  // Chantier supprimé pendant que sa fiche est ouverte : on la ferme.
  useEffect(() => {
    if (selectedChantierId == null || !ficheOpen) return;
    if (chantiers.some((c) => c.id === selectedChantierId)) return;
    if (pendingCreatedChantierRef.current?.id === selectedChantierId) return;
    if ([...ficheSwapKeyRef.current.values()].includes(selectedChantierId)) return;
    handleCloseChantierFiche();
  }, [chantiers, ficheOpen, handleCloseChantierFiche, selectedChantierId]);

  const handleChantierMarkerSelect = useCallback(
    (chantierId: string) => {
      const chantier = chantiers.find((c) => c.id === chantierId);
      if (!chantier) return;
      void hapticTap("select");
      handleOpenChantierFiche(chantier);
    },
    [chantiers, handleOpenChantierFiche],
  );

  // Liste masquée pendant la fiche ou la création (fondu 150 ms, aucune position modifiée).
  useLayoutEffect(() => {
    setListSheetHidden(ficheOpen || createListHold);
  }, [createListHold, ficheOpen]);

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
    setNewSeed(null);
    setNewError(null);
    setNewOpen(true);
  }, [chantiers, plan]);

  const tryOpenNewChantierRef = useRef(tryOpenNewChantier);
  tryOpenNewChantierRef.current = tryOpenNewChantier;

  // Retour sur l'app : revalidation seulement si les données ont plus de 60 s.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshChantiersIfStale();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refreshChantiersIfStale]);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void loadPlan().then((p) => {
        if (alive) setPlan(p);
      });
    };
    load();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "USER_UPDATED") load();
      if (event === "SIGNED_OUT") setPlan(null);
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    openNewChantierHandler = () => tryOpenNewChantierRef.current();
    openHistoryHandler = () => setHistoryOpen(true);
    return () => {
      openNewChantierHandler = null;
      openHistoryHandler = null;
    };
  }, []);

  useLayoutEffect(() => {
    const header = headerRef.current?.closest("header.top-bar");
    if (!(header instanceof HTMLElement)) return;
    setTopBarEl(header);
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
      setTopBarEl(null);
    };
  }, [headerRef]);

  /** Délai entre « Ajouter » et la montée de la fiche : elle monte pendant que la feuille descend. */
  const FICHE_AFTER_FORM_DELAY_MS = 120;

  const openFicheForCreated = useCallback(
    (chantier: Chantier, flow: NonNullable<typeof createFlowRef.current>) => {
      if (ficheOpenRef.current) {
        // Une fiche est déjà ouverte : on bascule simplement sur la nouvelle.
        ficheOpenedAtRef.current = performance.now();
        setSelectedChantierId(chantier.id);
        setCreateListHold(false);
        focusMapOnChantier(chantier);
        return;
      }
      // Un seul mouvement de caméra, lancé tout de suite, vers la position finale.
      focusMapOnChantier(chantier);
      const open = () => {
        if (flow.failed) return;
        const id = flow.currentId ?? chantier.id;
        ficheOpenedAtRef.current = performance.now();
        setSelectedChantierId(id);
        setFicheOpen(true);
        setCreateListHold(false);
      };
      if (flow.optimistic && !flow.modalClosed) {
        // AD-100 : la feuille affiche « Chantier créé » ~1,2 s ; la fiche monte quand elle commence à descendre.
        flow.releaseFiche = () => {
          flow.releaseFiche = undefined;
          window.setTimeout(open, FICHE_AFTER_FORM_DELAY_MS);
        };
      } else {
        open();
      }
    },
    [focusMapOnChantier],
  );

  const revealCreatedChantier = useCallback(() => {
    const flow = createFlowRef.current;
    if (!flow || !flow.modalClosed) return;
    if (flow.failed) {
      createFlowRef.current = null;
      setCreateListHold(false);
      if (liteLimitHitRef.current) {
        liteLimitHitRef.current = false;
        setPlan("lite");
        setLiteUpgradeSheet("chantier_actif");
        return;
      }
      setNewSeed(flow.seed);
      setNewError(
        "Le chantier n'a pas pu être enregistré. Vérifie ta connexion et réessaie.",
      );
      setNewOpen(true);
      return;
    }
    if (flow.optimistic) {
      // Fiche déjà ouverte ; le flux se termine quand l'enregistrement répond.
      if (flow.chantier) createFlowRef.current = null;
      return;
    }
    const created = flow.chantier;
    if (!created) return;
    createFlowRef.current = null;
    pendingCreatedChantierRef.current = created;
    commitChantierToStore(created);
    openFicheForCreated(created, flow);
  }, [commitChantierToStore, openFicheForCreated]);

  const revealCreatedChantierRef = useRef(revealCreatedChantier);
  revealCreatedChantierRef.current = revealCreatedChantier;

  const handleCreateChantier = useCallback(
    async (draft: NewChantierDraft, seed?: NewChantierSeed) => {
      const flow: NonNullable<typeof createFlowRef.current> = {
        modalClosed: false,
        chantier: null,
        failed: false,
        seed: seed ?? null,
        optimistic: false,
        currentId: null,
      };
      createFlowRef.current = flow;
      // La liste ne doit jamais réapparaître entre le formulaire et la fiche.
      setListSheetHidden(true);
      setCreateListHold(true);
      const t0 = performance.now();
      const {
        clientId: _clientId,
        devisId: _devisId,
        lat: draftLat,
        lng: draftLng,
        ...input
      } = draft;
      const draftHasCoords =
        typeof draftLat === "number" &&
        typeof draftLng === "number" &&
        Number.isFinite(draftLat) &&
        Number.isFinite(draftLng) &&
        !(draftLat === 0 && draftLng === 0);

      if (draftHasCoords) {
        // Adresse déjà localisée : fiche ouverte tout de suite (id provisoire),
        // l'enregistrement Supabase la remplace sans changement visible.
        flow.optimistic = true;
        const coords = { lat: draftLat, lng: draftLng };
        const temp = beginOptimisticChantier(
          { ...input, lat: draftLat, lng: draftLng },
          coords,
        );
        flow.currentId = temp.id;
        pendingCreatedChantierRef.current = temp;
        openFicheForCreated(temp, flow);
        try {
          const result = await addChantierAsync(
            { ...input, lat: draftLat, lng: draftLng },
            coords,
            { replaceOptimisticId: temp.id },
          );
          if (!result.ok) throw new Error(result.error);
          console.info(
            "[chantier-create] total=" + Math.round(performance.now() - t0) + "ms",
          );
          const real = result.chantier;
          ficheSwapKeyRef.current.set(real.id, temp.id);
          flow.currentId = real.id;
          flow.chantier = real;
          if (pendingCreatedChantierRef.current?.id === temp.id) {
            pendingCreatedChantierRef.current = real;
          }
          if (selectedChantierIdRef.current === temp.id) {
            setSelectedChantierId(real.id);
          }
          if (createFlowRef.current === flow && flow.modalClosed) {
            createFlowRef.current = null;
          }
        } catch (error) {
          flow.failed = true;
          if (error instanceof Error && error.message === "limite_chantiers") liteLimitHitRef.current = true;
          discardOptimisticChantier(temp.id);
          if (selectedChantierIdRef.current === temp.id) {
            pendingCreatedChantierRef.current = null;
            setFicheOpen(false);
            setSelectedChantierId(null);
          }
          if (createFlowRef.current === flow) {
            if (!flow.modalClosed && !liteLimitHitRef.current) {
              // AD-100 : le formulaire est encore ouvert et affiche l'erreur lui-même (rien à rouvrir).
              flow.releaseFiche = undefined;
              createFlowRef.current = null;
              setCreateListHold(false);
            } else {
              revealCreatedChantierRef.current();
            }
          }
          throw error;
        }
        return;
      }

      try {
        let lat: number | undefined;
        let lng: number | undefined;
        const parsed = parseChantierDraftAddress(draft.adresse);
        const geo = await geocodeChantierDraftAddress(
          draft.adresse,
          parsed.postalCode,
        );
        if (geo) {
          lat = geo.lat;
          lng = geo.lng;
        }
        const result = await addChantierAsync(
          { ...input, lat: lat ?? null, lng: lng ?? null },
          { lat: lat ?? null, lng: lng ?? null },
          { deferStoreUpdate: true },
        );
        if (!result.ok) {
          throw new Error(result.error);
        }
        console.info(
          "[chantier-create] total=" + Math.round(performance.now() - t0) + "ms",
        );
        if (createFlowRef.current !== flow) {
          commitChantierToStore(result.chantier);
          return;
        }
        flow.chantier = result.chantier;
        flow.currentId = result.chantier.id;
        revealCreatedChantierRef.current();
      } catch (error) {
        if (error instanceof Error && error.message === "limite_chantiers") liteLimitHitRef.current = true;
        if (createFlowRef.current === flow) {
          flow.failed = true;
          if (!flow.modalClosed && !liteLimitHitRef.current) {
            // AD-100 : le formulaire est encore ouvert et affiche l'erreur lui-même (rien à rouvrir).
            createFlowRef.current = null;
            setCreateListHold(false);
          } else {
            revealCreatedChantierRef.current();
          }
        } else {
          setCreateListHold(false);
        }
        throw error;
      }
    },
    [
      addChantierAsync,
      beginOptimisticChantier,
      commitChantierToStore,
      discardOptimisticChantier,
      openFicheForCreated,
    ],
  );

  const reglagesButton =
    topBarPill &&
    createPortal(
      <button
        type="button"
        className="top-bar__btn"
        aria-label="Réglages"
        onClick={(e) => {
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
    const flow = createFlowRef.current;
    if (!flow) {
      if (!ficheOpenRef.current) setCreateListHold(false);
      return;
    }
    if (flow.modalClosed) return;
    flow.modalClosed = true;
    // Sécurité : si la feuille se ferme autrement que par la validation, la fiche monte quand même.
    flow.releaseFiche?.();
    revealCreatedChantierRef.current();
  }, []);

  /** AD-100 · « Chantier créé » a été vu : la fiche monte pendant que la feuille descend. */
  const handleNewChantierDismissStart = useCallback(() => {
    createFlowRef.current?.releaseFiche?.();
  }, []);

  const toggleLayer = useCallback(() => {
    void hapticTap("select");
    setLayer((cur) => {
      const next: MapLayer = cur === "sat" ? "plan" : "sat";
      storeMapLayer(next);
      return next;
    });
  }, []);

  const showAll = useCallback(() => {
    void hapticTap("light");
    if (ficheOpenRef.current) handleCloseChantierFiche();
    // Marges calées tout de suite sur la liste (le recalage différé devient sans effet) puis cadrage animé.
    if (!mapkitFailed) appleMapRef.current?.setInsets(insetsForSheetTop(listSheetTop()), false);
    fitMapOverview();
  }, [fitMapOverview, handleCloseChantierFiche, insetsForSheetTop, listSheetTop, mapkitFailed]);

  const fallbackInitial = useMemo(() => {
    const first = mapItems[0];
    return first ? { lat: first.lat, lng: first.lng, zoom: 11 } : FRANCE_VIEW;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapkitFailed]);

  const listVisible = !ficheOpen && !createListHold;
  const mapSelected = ficheOpen ? selectedChantierId : null;

  return (
    <>
      {reglagesButton}
      <ChantierSaveErrorToast />
      <div className="chantier-page__backdrop" aria-hidden>
        <div ref={mapRootRef} className="chantier-page__map chantier-map-root">
          {mapkitFailed ? (
            <Suspense fallback={null}>
              <ChMap
                ref={mapRef}
                items={mapItems}
                selected={mapSelected}
                layer={layer}
                me={null}
                initial={fallbackInitial}
                onSelect={handleChantierMarkerSelect}
              />
            </Suspense>
          ) : (
            <AppleMap
              ref={appleMapRef}
              items={mapItems}
              selected={mapSelected}
              layer={layer}
              me={null}
              initial={fallbackInitial}
              onSelect={handleChantierMarkerSelect}
              onBackgroundTap={
                ficheOpen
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
        </div>
      </div>
      <div className="chantier-map-controls" role="group" aria-label="Carte">
        <button
          type="button"
          className="chantier-map-controls__btn"
          aria-label={layer === "sat" ? "Afficher le plan" : "Afficher la vue satellite"}
          onClick={toggleLayer}
        >
          {layer === "sat" ? (
            <MapIcon size={19} strokeWidth={2.2} aria-hidden />
          ) : (
            <Satellite size={19} strokeWidth={2.2} aria-hidden />
          )}
        </button>
        <span className="chantier-map-controls__sep" aria-hidden />
        <button
          type="button"
          className="chantier-map-controls__btn"
          aria-label="Afficher tous les chantiers"
          disabled={mapItems.length === 0}
          onClick={showAll}
        >
          <Scan size={19} strokeWidth={2.2} aria-hidden />
        </button>
      </div>
      <AppleSheet title="Chantiers" headerRef={headerRef} animateIn>
        <ChantierList
          onSelect={handleOpenChantierFiche}
          listVisible={listVisible}
          rowMetaLine={clientCityLine}
        />
      </AppleSheet>
      {selectedChantier ? (
        <ChantierFiche
          chantier={selectedChantier}
          swapKey={
            ficheSwapKeyRef.current.get(selectedChantier.id) ??
            selectedChantier.id
          }
          open={ficheOpen}
          topBar={topBarEl}
          onClose={handleCloseChantierFiche}
          onClosed={handleFicheClosed}
          onSnapTarget={handleFicheSnapTarget}
        />
      ) : null}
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
            onDismissStart={handleNewChantierDismissStart}
            seed={newSeed}
            errorMessage={newError}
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
