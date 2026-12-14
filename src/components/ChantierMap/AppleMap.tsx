import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { MapApi, MapItem, MapLayer } from "./ChMap";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    mapkit?: any;
  }
}

const MAPKIT_SRC = "https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.js";
const LOAD_TIMEOUT_MS = 8000;
const TOKEN_STORAGE_KEY = "akno_mapkit_token";
const TOKEN_REFRESH_MARGIN_S = 120;



type TokenCache = { token: string; expiresAt: number };

let mapkitReady: Promise<any> | null = null;
let mapkitInitialized = false;
let memoryToken: TokenCache | null = null;

let sharedMap: any = null;
let mapMountEl: HTMLDivElement | null = null;
let preloadMountNode: HTMLDivElement | null = null;
let mapSurfaceWasRevealed = false;
let parkedMapHostRoot: HTMLDivElement | null = null;

/** Fond neutre pendant le chargement des tuiles (jamais un écran noir). */
const MAP_SURFACE_BG = "#D9DCE0";
/** Sans tuile ni canvas après ce délai : bascule sur la carte de secours. */
const TILE_WATCHDOG_MS = 7000;

/** Erreurs MapKit après l'initialisation (jeton refusé, quota, domaine…). */
const mapkitRuntimeErrorHandlers = new Set<(status: string) => void>();

function ensureParkedMapHostRoot(): HTMLDivElement {
  if (!parkedMapHostRoot) {
    const root = document.createElement("div");
    root.setAttribute("aria-hidden", "true");
    root.style.cssText =
      "position:fixed;inset:0;width:100%;height:100%;visibility:hidden;pointer-events:none;z-index:-2;background:#D9DCE0;overflow:hidden;";
    document.body.appendChild(root);
    parkedMapHostRoot = root;
  }
  return parkedMapHostRoot;
}

let mapMountGeneration = 0;

function parkMapHost(host: HTMLDivElement, resize = true) {
  const park = ensureParkedMapHostRoot();
  park.appendChild(host);
  if (!resize) return;
  if (sharedMap && typeof sharedMap.resize === "function") {
    try {
      sharedMap.resize();
    } catch {
      /* ignore */
    }
  }
}

export const APPLE_MAP_PRELOAD_INITIAL = {
  lat: 45.8992,
  lng: 6.1294,
  zoom: 12,
} as const;

export function setAppleMapPreloadMount(node: HTMLDivElement | null) {
  preloadMountNode = node;
}

function parseJwtExp(token: string): number | null {
  try {
    const b64 = token.split(".")[1];
    if (!b64) return null;
    const json = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
    const payload = JSON.parse(json) as { exp?: number };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

function tokenStillValid(cache: TokenCache): boolean {
  const now = Math.floor(Date.now() / 1000);
  return cache.expiresAt - TOKEN_REFRESH_MARGIN_S > now;
}

function readTokenCache(): TokenCache | null {
  if (memoryToken && tokenStillValid(memoryToken)) return memoryToken;
  try {
    const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TokenCache;
    if (!parsed?.token || !parsed?.expiresAt || !tokenStillValid(parsed)) {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }
    memoryToken = parsed;
    return parsed;
  } catch {
    return null;
  }
}

function storeTokenCache(token: string, expiresAt: number) {
  memoryToken = { token, expiresAt };
  try {
    sessionStorage.setItem(
      TOKEN_STORAGE_KEY,
      JSON.stringify(memoryToken),
    );
  } catch {
    /* quota / private mode */
  }
}

async function getMapkitToken(): Promise<string> {
  const cached = readTokenCache();
  if (cached) return cached.token;
  const r = await fetch("/api/mapkit-token");
  if (!r.ok) throw new Error(`token ${r.status}`);
  const token = (await r.text()).trim();
  const exp = parseJwtExp(token);
  const expiresAt = exp ?? Math.floor(Date.now() / 1000) + 1800;
  storeTokenCache(token, expiresAt);
  return token;
}

function appendMapkitScript(): void {
  const existing = document.querySelector(
    `script[src="${MAPKIT_SRC}"]`,
  ) as HTMLScriptElement | null;
  if (existing) return;
  const script = document.createElement("script");
  script.src = MAPKIT_SRC;
  script.crossOrigin = "anonymous";
  script.async = true;
  document.head.appendChild(script);
}

function loadMapkit(): Promise<any> {
  if (mapkitReady) return mapkitReady;
  mapkitReady = new Promise((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error("MapKit timeout")),
      LOAD_TIMEOUT_MS,
    );
    let settled = false;
    const fail = (err: unknown) => {
      window.clearTimeout(timer);
      if (settled) {
        const status = err instanceof Error ? err.message : String(err);
        console.error("mapkit runtime", status);
        for (const h of [...mapkitRuntimeErrorHandlers]) h(status);
        return;
      }
      settled = true;
      reject(err);
    };
    const succeed = (mk: any) => {
      window.clearTimeout(timer);
      settled = true;
      resolve(mk);
    };

    const init = () => {
      const mk = window.mapkit;
      if (!mk) {
        fail(new Error("MapKit absent"));
        return;
      }
      if (mapkitInitialized) {
        succeed(mk);
        return;
      }
      mk.addEventListener("error", (e: any) =>
        fail(new Error(e?.status ?? "MapKit error")),
      );
      mk.addEventListener("configuration-change", (e: any) => {
        if (e?.status === "Initialized" || e?.status === "Refreshed") {
          mapkitInitialized = true;
          succeed(mk);
        }
      });
      mk.init({
        language: "fr",
        authorizationCallback: (done: (token: string) => void) => {
          const cached = readTokenCache();
          if (cached) {
            done(cached.token);
            return;
          }
          getMapkitToken().then(done).catch(fail);
        },
      });
    };

    if (window.mapkit) {
      init();
      return;
    }

    appendMapkitScript();
    const script = document.querySelector(
      `script[src="${MAPKIT_SRC}"]`,
    ) as HTMLScriptElement;
    script.addEventListener("load", init);
    script.addEventListener("error", () => fail(new Error("MapKit script")));
  });
  mapkitReady.catch(() => {
    mapkitReady = null;
    mapkitInitialized = false;
  });
  return mapkitReady;
}

function getMapHost(): HTMLDivElement {
  if (!mapMountEl) {
    mapMountEl = document.createElement("div");
    mapMountEl.style.width = "100%";
    mapMountEl.style.height = "100%";
    mapMountEl.style.background = MAP_SURFACE_BG;
  }
  return mapMountEl;
}

const MAPKIT_HIDE_INFO_STYLE_ID = "akno-mapkit-hide-info-btn";

function isMapkitLegalOrLogo(el: HTMLElement): boolean {
  if (el.tagName === "A") {
    const text = (el.textContent ?? "").trim();
    const href = (el.getAttribute("href") ?? "").toLowerCase();
    if (/legal/i.test(text) || /legal/i.test(href)) return true;
    if (el.querySelector("img, svg, picture")) return true;
  }
  const label = (el.getAttribute("aria-label") ?? "").toLowerCase();
  if (label.includes("legal") || label.includes("apple maps")) return true;
  return Boolean(el.closest('[class*="logo" i], [class*="attribution" i] a'));
}

function isMapkitInfoDisclosureButton(el: HTMLElement): boolean {
  if (isMapkitLegalOrLogo(el)) return false;
  const label = (el.getAttribute("aria-label") ?? "").toLowerCase();
  const title = (el.getAttribute("title") ?? "").toLowerCase();
  const text = (el.textContent ?? "").trim();
  const cls = typeof el.className === "string" ? el.className.toLowerCase() : "";
  if (
    label.includes("map data") ||
    label.includes("information") ||
    label === "info" ||
    title.includes("map data") ||
    title.includes("information")
  ) {
    return true;
  }
  if (/^[iℹⓘ]$/i.test(text)) return true;
  if (/info|disclosure|mapdata/.test(cls)) return true;
  return false;
}

function hideMapkitInfoControls(root: ParentNode) {
  const nodes = root.querySelectorAll<HTMLElement>(
    "button, [role='button'], a",
  );
  for (const el of nodes) {
    if (!isMapkitInfoDisclosureButton(el)) continue;
    el.style.setProperty("display", "none", "important");
    el.style.setProperty("visibility", "hidden", "important");
    el.style.setProperty("pointer-events", "none", "important");
  }
}

function ensureMapkitInfoHideStyle() {
  if (document.getElementById(MAPKIT_HIDE_INFO_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = MAPKIT_HIDE_INFO_STYLE_ID;
  style.textContent = `
    .ch-map .mapkit-map button[aria-label="Map Data"],
    .ch-map .mapkit-map button[aria-label*="Map Data" i],
    .ch-map .mapkit-map button[aria-label*="information" i]:not([aria-label*="Legal" i]),
    .ch-map .mapkit-map button[title*="Map Data" i],
    .ch-map .mapkit-map button[title*="information" i]:not([title*="Legal" i]),
    .ch-map .mapkit-map a[aria-label*="Map Data" i],
    .ch-map .mapkit-map a[title*="Map Data" i],
    .ch-map .mapkit-map .mapkit-info,
    .ch-map .mapkit-map [class*="info-control" i],
    .ch-map .mapkit-map [class*="disclosure" i]:not([class*="legal" i]) {
      display: none !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
  `;
  document.head.appendChild(style);
}

let mapkitInfoHideObserver: MutationObserver | null = null;

function attachMapkitInfoControlHider(host: HTMLDivElement) {
  ensureMapkitInfoHideStyle();
  const root = host.closest(".ch-map") ?? host;
  hideMapkitInfoControls(root);
  mapkitInfoHideObserver?.disconnect();
  mapkitInfoHideObserver = new MutationObserver(() =>
    hideMapkitInfoControls(root),
  );
  mapkitInfoHideObserver.observe(root, { childList: true, subtree: true });
}


const MAP_REVEAL_MS = 1500;

function revealMapSurface(
  m: any,
  cancelled: () => boolean,
  setDisplayed: (v: boolean) => void,
  preloadFlag: boolean,
) {
  if (preloadFlag) {
    mapSurfaceWasRevealed = true;
    setDisplayed(true);
    return () => undefined;
  }
  if (mapSurfaceWasRevealed) {
    setDisplayed(true);
    if (typeof m.resize === "function") {
      try {
        m.resize();
      } catch {
        /* ignore */
      }
    }
    return () => undefined;
  }
  let revealed = false;
  const finish = () => {
    if (revealed || cancelled()) return;
    revealed = true;
    mapSurfaceWasRevealed = true;
    setDisplayed(true);
  };
  const onRenderEnd = () => finish();
  const timer = window.setTimeout(finish, MAP_REVEAL_MS);
  try {
    m.addEventListener("region-change-end", onRenderEnd);
  } catch {
  }
  return () => {
    window.clearTimeout(timer);
    try {
      m.removeEventListener("region-change-end", onRenderEnd);
    } catch {
    }
  };
}

/** Script + jeton MapKit dès le chargement du bundle (pas seulement l’onglet Chantier). */
export function bootstrapMapkitEarly(): void {
  if (typeof document === "undefined") return;
  void loadMapkit().catch(() => {});
}

bootstrapMapkitEarly();

/* ───────────────────────── AD-105 · Carte des chantiers ─────────────────────────
   Un seul système de repères (mis à jour par différence), fond Plan ou Satellite mémorisé,
   marges (padding) qui suivent la feuille pour garder le logo et « Mentions légales » visibles. */

const LAYER_STORAGE_KEY = "akno_chantier_map_layer";
/* v2 : les régions enregistrées par les versions précédentes (carte créée dans le conteneur 1×1 de préchargement) pouvaient être aberrantes. */
const REGION_STORAGE_KEY = "akno_chantier_map_region_v2";
const FRANCE_REGION = { lat: 46.6, lng: 2.4, latDelta: 9.5, lngDelta: 11 };

export function readStoredMapLayer(): MapLayer {
  try {
    return localStorage.getItem(LAYER_STORAGE_KEY) === "sat" ? "sat" : "plan";
  } catch {
    return "plan";
  }
}

export function storeMapLayer(layer: MapLayer) {
  try {
    localStorage.setItem(LAYER_STORAGE_KEY, layer);
  } catch {
    /* ignore */
  }
}

type StoredRegion = { lat: number; lng: number; latDelta: number; lngDelta: number };

function readStoredRegion(): StoredRegion | null {
  try {
    const raw = localStorage.getItem(REGION_STORAGE_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as StoredRegion;
    if (
      [r.lat, r.lng, r.latDelta, r.lngDelta].every((v) => Number.isFinite(v)) &&
      Math.abs(r.lat) <= 85 &&
      Math.abs(r.lng) <= 180 &&
      r.latDelta >= 0.0005 &&
      r.latDelta <= 40 &&
      r.lngDelta >= 0.0005 &&
      r.lngDelta <= 60
    )
      return r;
  } catch {
    /* ignore */
  }
  return null;
}

/** Une région a déjà été enregistrée (sinon la page cadre tous les chantiers au premier affichage). */
export function hasStoredMapRegion(): boolean {
  return readStoredRegion() != null;
}

let regionSaveTimer: number | undefined;
function saveRegionSoon(m: any) {
  window.clearTimeout(regionSaveTimer);
  regionSaveTimer = window.setTimeout(() => {
    try {
      const r = m.region;
      if (!r) return;
      localStorage.setItem(
        REGION_STORAGE_KEY,
        JSON.stringify({
          lat: r.center.latitude,
          lng: r.center.longitude,
          latDelta: r.span.latitudeDelta,
          lngDelta: r.span.longitudeDelta,
        }),
      );
    } catch {
      /* ignore */
    }
  }, 500);
}

function mapTypeFor(mk: any, layer: MapLayer) {
  return layer === "sat" ? mk.Map.MapTypes.Hybrid : mk.Map.MapTypes.Standard;
}

function applyNoPointsOfInterest(m: any, mk: any) {
  try {
    const f = mk.PointOfInterestFilter?.excludingAllCategories;
    if (f) m.pointOfInterestFilter = f;
  } catch {
    /* ignore */
  }
}

export type MapInsets = { top: number; bottom: number };

let currentInsets: MapInsets = { top: 0, bottom: 0 };

/** Marges de la carte (zone visible entre la barre du haut et la feuille). keepView : aucun saut visuel. */
function applyInsets(m: any, mk: any, insets: MapInsets, keepView: boolean) {
  const top = Math.max(0, Math.round(insets.top));
  const bottom = Math.max(0, Math.round(insets.bottom));
  if (Math.abs(top - currentInsets.top) < 1 && Math.abs(bottom - currentInsets.bottom) < 1) return;
  let keep: any = null;
  let dist: number | null = null;
  if (keepView) {
    try {
      const host = getMapHost();
      const r = host.getBoundingClientRect();
      if (r.height > top + bottom + 40) {
        const cy = r.top + top + (r.height - top - bottom) / 2;
        keep = m.convertPointOnPageToCoordinate(new DOMPoint(r.left + r.width / 2, cy));
        dist = typeof m.cameraDistance === "number" ? m.cameraDistance : null;
      }
    } catch {
      keep = null;
    }
  }
  currentInsets = { top, bottom };
  try {
    m.padding = new mk.Padding(top, 0, bottom, 0);
    if (keep) {
      m.center = keep;
      if (dist) m.cameraDistance = dist;
    }
  } catch {
    /* ignore */
  }
}

function visibleHeight(): number {
  const r = getMapHost().getBoundingClientRect();
  return Math.max(120, r.height - currentInsets.top - currentInsets.bottom);
}

function regionAround(mk: any, lat: number, lng: number, latDelta: number, lngDelta: number) {
  return new mk.CoordinateRegion(new mk.Coordinate(lat, lng), new mk.CoordinateSpan(latDelta, lngDelta));
}

/* ── Repères ── */

const HELMET_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M14 6a6 6 0 0 1 6 6v3"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><rect x="2" y="15" width="20" height="4" rx="1" fill="#fff"/></svg>';

type Pin = { a: any; el: HTMLElement; lat: number; lng: number; color: string; label: string; selected: boolean };
/** Repères posés sur la carte partagée (survivent au démontage de la page). */
const pins = new Map<string, Pin>();

function createPinElement(id: string, color: string, label: string): HTMLElement {
  const root = document.createElement("div");
  root.className = "ch-pin";
  root.dataset.chantierId = id;
  root.setAttribute("role", "button");
  root.setAttribute("aria-label", label);
  root.innerHTML =
    '<div class="ch-pin__body"><div class="ch-pin__bubble">' +
    HELMET_SVG +
    '</div><div class="ch-pin__tip"></div></div><div class="ch-pin__label"></div>';
  setPinLook(root, color, label);
  return root;
}

/** Groupe de repères trop proches à ce niveau de zoom : pastille avec le nombre. */

function createClusterElement(count: number, color: string): HTMLElement {
  const root = document.createElement("div");
  root.className = "ch-pin ch-pin--cluster";
  root.dataset.chCluster = "1";
  root.setAttribute("role", "button");
  root.setAttribute("aria-label", count + " chantiers");
  root.style.setProperty("--pin-color", color);
  root.innerHTML =
    '<div class="ch-pin__body"><div class="ch-pin__bubble"><span class="ch-pin__count"></span></div><div class="ch-pin__tip"></div></div>';
  const n = root.querySelector(".ch-pin__count");
  if (n) n.textContent = String(count);
  return root;
}

function clusterAnnotationFor(mk: any, cluster: any): any {
  const members: any[] = Array.isArray(cluster?.memberAnnotations) ? [...cluster.memberAnnotations] : [];
  const firstId = members[0]?.data?.id as string | undefined;
  const color = (firstId && pins.get(firstId)?.color) || "#0A84FF";
  const el = createClusterElement(members.length, color);
  const a = new mk.Annotation(cluster.coordinate, () => el, {
    calloutEnabled: false,
    animates: false,
    data: { cluster: true },
  });
  (a as any).__members = members;
  return a;
}

/** Appui sur un groupe : zoom jusqu'à séparer les chantiers. */
function zoomToMembers(m: any, members: any[] | undefined) {
  if (!members?.length || typeof m.showItems !== "function") return;
  const mk = window.mapkit;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  try {
    m.showItems(members, {
      animate: !reduce,
      padding: mk?.Padding ? new mk.Padding(72, 72, 72, 72) : undefined,
      minimumSpan: mk?.CoordinateSpan ? new mk.CoordinateSpan(0.0025, 0.0025) : undefined,
    });
  } catch {
    /* ignore */
  }
}

function setPinLook(root: HTMLElement, color: string, label: string) {
  root.style.setProperty("--pin-color", color);
  root.setAttribute("aria-label", label);
  const l = root.querySelector(".ch-pin__label");
  if (l) l.textContent = label;
}

function spreadCoincidentPoints<T extends { id: string; lat: number; lng: number }>(
  items: T[],
): Map<string, { lat: number; lng: number }> {
  const placed: { lat: number; lng: number }[] = [];
  const out = new Map<string, { lat: number; lng: number }>();
  for (const it of items) {
    let lat = it.lat;
    let lng = it.lng;
    let n = 0;
    while (placed.some((p) => Math.abs(p.lat - lat) < 0.00012 && Math.abs(p.lng - lng) < 0.00012)) {
      n += 1;
      const angle = n * 2.399963;
      const d = 0.0003 * n;
      lat = it.lat + Math.cos(angle) * d;
      lng = it.lng + Math.sin(angle) * d;
    }
    placed.push({ lat, lng });
    out.set(it.id, { lat, lng });
  }
  return out;
}

export type UserLocateResult = { lat: number; lng: number } | "denied";

export type AppleMapApi = MapApi & {
  locateUser: (cb: (result: UserLocateResult) => void) => void;
  /** Marges de la zone visible (barre du haut, feuille). keepView : la carte ne bouge pas. */
  setInsets: (insets: MapInsets, keepView?: boolean) => void;
  /** Cadre tous les repères dans la zone visible. */
  fitAll: (animate?: boolean) => void;
  /** Centre un chantier dans la zone visible (zoom de quartier si on est loin). */
  focus: (lat: number, lng: number, opts?: { insets?: MapInsets; animate?: boolean }) => void;
  placeChantierDuringCreate: (lat: number, lng: number, reduceMotion?: boolean) => void;
};

type Props = {
  items: MapItem[];
  selected: string | null;
  layer: MapLayer;
  me: { lat: number; lng: number; acc?: number } | null;
  initial: { lat: number; lng: number; zoom: number };
  onSelect: (id: string) => void;
  /** Appui sur la carte, hors repère chantier. */
  onBackgroundTap?: () => void;
  onLongPress?: (lat: number, lng: number) => void;
  onMoveStart?: () => void;
  draft?: { lat: number; lng: number } | null;
  className?: string;
  onUnavailable?: () => void;
  preload?: boolean;
  /** Onglet visible : la carte reste montée mais cachée quand false. */
  active?: boolean;
};

const noopApi: AppleMapApi = {
  locateUser: (cb) => cb("denied"),
  flyTo: () => {},
  fit: () => {},
  view: () => {},
  zoom: () => 12,
  setInsets: () => {},
  fitAll: () => {},
  focus: () => {},
  placeChantierDuringCreate: () => {},
};

function zoomToSpan(zoom: number) {
  return 360 / 2 ** zoom;
}

const AppleMap = forwardRef<AppleMapApi, Props>(function AppleMap(
  { items, selected, layer, onSelect, onBackgroundTap, onMoveStart, className = "", onUnavailable, preload = false, active = true },
  ref,
) {
  const el = useRef<HTMLDivElement>(null);
  const pending = useRef<((m: any) => void)[]>([]);
  const cb = useRef({ onSelect, onMoveStart, onUnavailable, onBackgroundTap });
  cb.current = { onSelect, onMoveStart, onUnavailable, onBackgroundTap };
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const lastPick = useRef({ id: "", at: 0 });
  const revealCleanupRef = useRef<(() => void) | null>(null);
  const [mapDisplayed, setMapDisplayed] = useState(() => preload || sharedMap != null || mapSurfaceWasRevealed);

  const run = (fn: (m: any) => void) => {
    if (sharedMap) fn(sharedMap);
    else pending.current.push(fn);
  };

  /** Sélection d'un repère, quelle que soit la voie (événement MapKit, appui DOM, single-tap). */
  const pick = (id: string | undefined | null) => {
    if (!id) return;
    const now = performance.now();
    if (lastPick.current.id === id && now - lastPick.current.at < 400) return;
    lastPick.current = { id, at: now };
    cb.current.onSelect(id);
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;

  useImperativeHandle(
    ref,
    () => {
      if (preload) return noopApi;
      const focus = (lat: number, lng: number, opts: { insets?: MapInsets; animate?: boolean } = {}) =>
        run((m) => {
          const mk = window.mapkit;
          if (!mk || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
          if (opts.insets) applyInsets(m, mk, opts.insets, true);
          const cur = m.region?.span;
          const near = 0.012;
          const latDelta = cur && cur.latitudeDelta < 0.05 ? cur.latitudeDelta : near;
          const lngDelta = cur && cur.latitudeDelta < 0.05 ? cur.longitudeDelta : near * 1.4;
          m.setRegionAnimated(regionAround(mk, lat, lng, latDelta, lngDelta), opts.animate !== false);
        });
      const fitPoints = (pts: { lat: number; lng: number }[], animate: boolean) =>
        run((m) => {
          const mk = window.mapkit;
          if (!mk || pts.length === 0) return;
          if (pts.length === 1) {
            m.setRegionAnimated(regionAround(mk, pts[0].lat, pts[0].lng, 0.02, 0.028), animate);
            return;
          }
          const lats = pts.map((p) => p.lat);
          const lngs = pts.map((p) => p.lng);
          const north = Math.max(...lats);
          const south = Math.min(...lats);
          const east = Math.max(...lngs);
          const west = Math.min(...lngs);
          // Marge haute pour la hauteur des repères (~56 px) et marge latérale.
          const extraTop = 70 / visibleHeight();
          const latSpan = Math.max(0.01, (north - south) * (1.25 + extraTop));
          const lngSpan = Math.max(0.014, (east - west) * 1.3);
          const midLat = (north + south) / 2 + (north - south) * extraTop * 0.5;
          m.setRegionAnimated(regionAround(mk, midLat, (east + west) / 2, latSpan, lngSpan), animate);
        });
      return {
        flyTo: (lat, lng, o = {}) => focus(lat, lng, { animate: !o.instant }),
        fit: (pts) => fitPoints(pts, true),
        view: (lat, lng, zoom) =>
          run((m) => {
            const mk = window.mapkit;
            if (!mk) return;
            const s = zoomToSpan(zoom);
            m.setRegionAnimated(regionAround(mk, lat, lng, s * 0.7, s), false);
          }),
        zoom: () => {
          const s = sharedMap?.region?.span?.longitudeDelta;
          return s ? Math.log2(360 / s) : 12;
        },
        locateUser: (done) => {
          if (!navigator.geolocation) {
            done("denied");
            return;
          }
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const { latitude, longitude } = pos.coords;
              run((m) => {
                try {
                  m.showsUserLocation = true;
                } catch {
                  /* ignore */
                }
              });
              focus(latitude, longitude);
              done({ lat: latitude, lng: longitude });
            },
            () => done("denied"),
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
          );
        },
        setInsets: (insets, keepView = true) =>
          run((m) => {
            const mk = window.mapkit;
            if (mk) applyInsets(m, mk, insets, keepView);
          }),
        fitAll: (animate = true) => fitPoints(itemsRef.current.map((it) => ({ lat: it.lat, lng: it.lng })), animate),
        focus,
        placeChantierDuringCreate: (lat, lng, reduceMotion = false) => focus(lat, lng, { animate: !reduceMotion }),
      };
    },
    [preload], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Création / rattachement de la carte partagée.
  useEffect(() => {
    let cancelled = false;
    const mount = el.current;
    if (!mount) return undefined;
    const generation = ++mapMountGeneration;
    let detach: (() => void) | null = null;

    const ensureMap = (mk: any) => {
      const host = getMapHost();
      // Le préchargement ne crée pas la carte dans son conteneur 1×1 (MapKit y calcule une région aberrante,
      // mémorisée ensuite) : elle naît dans la réserve plein écran masquée, puis passe dans le vrai conteneur.
      if (preload && !host.parentElement) ensureParkedMapHostRoot().appendChild(host);
      const reattached = !preload && host.parentElement !== mount;
      if (reattached) mount.appendChild(host);
      let m = sharedMap;
      const wantLayer = preload ? readStoredMapLayer() : layer;
      if (!m) {
        m = new mk.Map(host, {
          colorScheme: mk.Map.ColorSchemes.Light,
          mapType: mapTypeFor(mk, wantLayer),
          showsCompass: mk.FeatureVisibility.Hidden,
          showsZoomControl: false,
          showsMapTypeControl: false,
          showsScale: mk.FeatureVisibility.Hidden,
          showsUserLocationControl: false,
          showsUserLocation: false,
          isRotationEnabled: false,
        });
        applyNoPointsOfInterest(m, mk);
        try {
          m.annotationForCluster = (cluster: any) => clusterAnnotationFor(mk, cluster);
        } catch {
          /* ignore */
        }
        sharedMap = m;
        const saved = readStoredRegion() ?? FRANCE_REGION;
        m.region = regionAround(mk, saved.lat, saved.lng, saved.latDelta, saved.lngDelta);
      } else {
        try {
          const t = mapTypeFor(mk, wantLayer);
          if (m.mapType !== t) m.mapType = t;
        } catch {
          /* ignore */
        }
        if (!reattached && typeof m.resize === "function") m.resize();
      }
      attachMapkitInfoControlHider(host);
      if (!preload) {
        if (reattached && typeof m.resize === "function") {
          try {
            m.resize();
          } catch {
            /* ignore */
          }
        }
        setMapDisplayed(true);
        let lastCluster = 0;
        const openCluster = (members: any[] | undefined) => {
          const now = performance.now();
          if (now - lastCluster < 400) return;
          lastCluster = now;
          lastPick.current = { id: "", at: now };
          zoomToMembers(m, members);
        };
        const select = (e: any) => {
          const ann = e?.annotation;
          const members = ann?.__members ?? ann?.memberAnnotations;
          if (ann?.data?.cluster || (Array.isArray(members) && members.length > 1)) {
            try {
              ann.selected = false;
              m.selectedAnnotation = null;
            } catch {
              /* ignore */
            }
            openCluster(members);
            return;
          }
          const id = ann?.data?.id as string | undefined;
          try {
            if (ann) ann.selected = false;
            m.selectedAnnotation = null;
          } catch {
            /* ignore */
          }
          pickRef.current(id);
        };
        const singleTap = (e: any) => {
          const target = e?.domEvents?.[0]?.target as HTMLElement | undefined;
          const pinEl = target?.closest?.("[data-chantier-id]") as HTMLElement | null;
          if (pinEl) {
            pickRef.current(pinEl.dataset.chantierId);
            return;
          }
          const clusterEl = target?.closest?.("[data-ch-cluster]") as HTMLElement | null;
          if (clusterEl) return;
          if (performance.now() - lastPick.current.at < 450) return;
          cb.current.onBackgroundTap?.();
        };
        const moveStart = () => cb.current.onMoveStart?.();
        const moveEnd = () => saveRegionSoon(m);
        m.addEventListener("select", select);
        m.addEventListener("single-tap", singleTap);
        m.addEventListener("region-change-start", moveStart);
        m.addEventListener("region-change-end", moveEnd);
        // Appui direct sur un repère (MapKit ne transmet pas toujours « select » pour un élément HTML).
        let down: { x: number; y: number; id: string; cluster: HTMLElement | null } | null = null;
        const onDown = (ev: PointerEvent) => {
          const t = ev.target as HTMLElement | null;
          const pinEl = t?.closest?.("[data-chantier-id]") as HTMLElement | null;
          const clusterEl = pinEl ? null : (t?.closest?.("[data-ch-cluster]") as HTMLElement | null);
          down =
            pinEl || clusterEl
              ? { x: ev.clientX, y: ev.clientY, id: pinEl?.dataset.chantierId ?? "", cluster: clusterEl }
              : null;
        };
        const onUp = (ev: PointerEvent) => {
          if (!down) return;
          const d = down;
          down = null;
          if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 10) return;
          // Groupe : géré par l'événement « select » de MapKit (seul fiable, l'élément d'un ancien groupe peut rester dans le DOM).
          if (d.cluster) return;
          pickRef.current(d.id);
        };
        host.addEventListener("pointerdown", onDown, true);
        host.addEventListener("pointerup", onUp, true);
        detach = () => {
          m.removeEventListener("select", select);
          m.removeEventListener("single-tap", singleTap);
          m.removeEventListener("region-change-start", moveStart);
          m.removeEventListener("region-change-end", moveEnd);
          host.removeEventListener("pointerdown", onDown, true);
          host.removeEventListener("pointerup", onUp, true);
        };
      }
      const queue = pending.current;
      pending.current = [];
      for (const fn of queue) fn(m);
    };

    const onRuntimeError = () => {
      if (!cancelled && !preload) cb.current.onUnavailable?.();
    };
    mapkitRuntimeErrorHandlers.add(onRuntimeError);
    let watchdog: number | undefined;

    loadMapkit()
      .then((mk) => {
        if (cancelled) return;
        ensureMap(mk);
        if (!preload) {
          window.clearTimeout(watchdog);
          watchdog = window.setTimeout(() => {
            if (cancelled) return;
            const host = getMapHost();
            const painted =
              host.querySelector("canvas") != null ||
              Array.from(host.querySelectorAll("img")).some((img) => (img as HTMLImageElement).naturalWidth > 0);
            if (!painted) {
              console.error("mapkit", "aucune tuile affichée");
              cb.current.onUnavailable?.();
            }
          }, TILE_WATCHDOG_MS);
        }
        const m = sharedMap;
        if (m) {
          revealCleanupRef.current?.();
          if (mapSurfaceWasRevealed) setMapDisplayed(true);
          else revealCleanupRef.current = revealMapSurface(m, () => cancelled, setMapDisplayed, preload);
        }
      })
      .catch((err) => {
        console.error("mapkit", err);
        if (!cancelled) cb.current.onUnavailable?.();
      });

    return () => {
      cancelled = true;
      detach?.();
      mapkitRuntimeErrorHandlers.delete(onRuntimeError);
      window.clearTimeout(watchdog);
      revealCleanupRef.current?.();
      revealCleanupRef.current = null;
      mapkitInfoHideObserver?.disconnect();
      mapkitInfoHideObserver = null;
      const host = mapMountEl;
      if (!preload && host?.parentElement === mount) {
        parkMapHost(host, false);
        const parkedGeneration = generation;
        queueMicrotask(() => {
          if (mapMountGeneration !== parkedGeneration) return;
          try {
            sharedMap?.resize?.();
          } catch {
            /* ignore */
          }
        });
      }
    };
  }, [preload]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fond Plan / Satellite.
  useEffect(() => {
    if (preload) return;
    run((m) => {
      const mk = window.mapkit;
      if (!mk) return;
      const t = mapTypeFor(mk, layer);
      if (m.mapType !== t) m.mapType = t;
      getMapHost().closest(".ch-map")?.classList.toggle("ch-map--sat", layer === "sat");
    });
  }, [layer, preload]); // eslint-disable-line react-hooks/exhaustive-deps

  // Retour sur l'onglet : simple resize.
  useEffect(() => {
    if (preload || !active) return;
    run((m) => {
      if (typeof m.resize === "function") m.resize();
    });
  }, [active, preload]); // eslint-disable-line react-hooks/exhaustive-deps

  // Repères : différence avec l'état posé (ajout, déplacement, couleur, sélection, retrait).
  useEffect(() => {
    if (preload) return;
    run((m) => {
      const mk = window.mapkit;
      if (!mk) return;
      const at = spreadCoincidentPoints(items);
      const seen = new Set<string>();
      const Required = mk.Annotation?.DisplayPriority?.Required;
      const High = mk.Annotation?.DisplayPriority?.High;
      const collisionCircle = mk.Annotation?.CollisionMode?.Circle;
      const toAdd: any[] = [];
      for (const it of items) {
        seen.add(it.id);
        const pos = at.get(it.id) ?? { lat: it.lat, lng: it.lng };
        const isSel = it.id === selected;
        const pin = pins.get(it.id);
        if (pin) {
          if (pin.lat !== pos.lat || pin.lng !== pos.lng) {
            pin.a.coordinate = new mk.Coordinate(pos.lat, pos.lng);
            pin.lat = pos.lat;
            pin.lng = pos.lng;
          }
          if (pin.color !== it.color || pin.label !== it.label) {
            setPinLook(pin.el, it.color, it.label);
            pin.color = it.color;
            pin.label = it.label;
            pin.a.title = it.label;
          }
          if (pin.selected !== isSel) {
            pin.el.classList.toggle("ch-pin--selected", isSel);
            if (Required != null && High != null) pin.a.displayPriority = isSel ? Required : High;
            pin.selected = isSel;
          }
          continue;
        }
        const pinEl = createPinElement(it.id, it.color, it.label);
        if (isSel) pinEl.classList.add("ch-pin--selected");
        const a = new mk.Annotation(new mk.Coordinate(pos.lat, pos.lng), () => pinEl, {
          title: it.label,
          data: { id: it.id },
          calloutEnabled: false,
          animates: false,
          displayPriority: isSel ? Required : High,
          clusteringIdentifier: "chantiers",
        });
        // Collision en cercle : les repères qui se chevauchent sont regroupés (clusteringIdentifier).
        if (collisionCircle != null) a.collisionMode = collisionCircle;
        pins.set(it.id, { a, el: pinEl, lat: pos.lat, lng: pos.lng, color: it.color, label: it.label, selected: isSel });
        toAdd.push(a);
      }
      if (toAdd.length) m.addAnnotations(toAdd);
      const toRemove: any[] = [];
      for (const [id, pin] of pins) {
        if (!seen.has(id)) {
          toRemove.push(pin.a);
          pins.delete(id);
        }
      }
      if (toRemove.length) m.removeAnnotations(toRemove);
    });
  }, [items, selected, preload]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      className={"ch-map " + className}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        background: preload ? undefined : MAP_SURFACE_BG,
        visibility: preload ? "hidden" : undefined,
      }}
      role={preload ? undefined : "application"}
      aria-label={preload ? undefined : "Carte des chantiers"}
      aria-hidden={preload || undefined}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          opacity: mapDisplayed || sharedMap != null || mapSurfaceWasRevealed ? 1 : 0,
          transition: "opacity 240ms ease",
        }}
      >
        <div ref={el} style={{ width: "100%", height: "100%" }} />
      </div>
    </div>
  );
});

export default AppleMap;
