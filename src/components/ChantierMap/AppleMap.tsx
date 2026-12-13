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

const HELMET_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M14 6a6 6 0 0 1 6 6v3"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><rect x="2" y="15" width="20" height="4" rx="1" fill="#fff"/></svg>`;
const HELMET_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(HELMET_SVG)}`;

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

let cachedSafeAreaTopPx: number | null = null;
let cachedSafeAreaBottomPx: number | null = null;

const SAFE_AREA_TOP_FALLBACK_PX = 47;

function readSafeAreaTopPx(): number {
  if (cachedSafeAreaTopPx != null) return cachedSafeAreaTopPx;
  if (typeof document === "undefined") {
    cachedSafeAreaTopPx = SAFE_AREA_TOP_FALLBACK_PX;
    return cachedSafeAreaTopPx;
  }
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);";
  document.body.appendChild(probe);
  const px = parseFloat(getComputedStyle(probe).paddingTop);
  probe.remove();
  cachedSafeAreaTopPx =
    Number.isFinite(px) && px >= 0 ? px : SAFE_AREA_TOP_FALLBACK_PX;
  return cachedSafeAreaTopPx;
}

function readSafeAreaBottomPx(): number {
  if (cachedSafeAreaBottomPx != null) return cachedSafeAreaBottomPx;
  if (typeof document === "undefined") {
    cachedSafeAreaBottomPx = 0;
    return 0;
  }
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom);";
  document.body.appendChild(probe);
  const px = parseFloat(getComputedStyle(probe).paddingBottom);
  probe.remove();
  cachedSafeAreaBottomPx = Number.isFinite(px) && px >= 0 ? px : 0;
  return cachedSafeAreaBottomPx;
}

/** Insets chantier pour showItems (sans map.padding global). */
function applyMapPadding(m: any) {
  const mk = window.mapkit;
  if (!mk || !m) return;
  try {
    if (mk.Padding) {
      m.padding = new mk.Padding(0, 0, 0, 0);
    } else {
      m.padding = { top: 0, right: 0, bottom: 0, left: 0 };
    }
  } catch {
    /* ignore */
  }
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

function degPerPixel(zoom: number) {
  return 360 / (256 * 2 ** zoom);
}

function measureMapViewport(
  el: HTMLDivElement | null,
  host: HTMLDivElement | null,
) {
  const h = el?.clientHeight || host?.clientHeight || window.innerHeight;
  const w = el?.clientWidth || host?.clientWidth || window.innerWidth;
  return { h, w };
}

function currentZoom(m: any, w: number) {
  if (!m?.region?.span?.longitudeDelta) return 12;
  return Math.log2((360 * w) / (256 * m.region.span.longitudeDelta));
}

function centerAnimated(
  m: any,
  lat: number,
  lng: number,
  offsetY: number,
  animate: boolean,
  viewport: { h: number; w: number },
) {
  const mk = window.mapkit;
  const zoom = currentZoom(m, viewport.w);
  const dpp = degPerPixel(zoom);
  const latDpp = dpp * Math.cos((lat * Math.PI) / 180);
  const center = new mk.Coordinate(lat - offsetY * latDpp, lng);
  if (typeof m.setCenterAnimated === "function") {
    m.setCenterAnimated(center, animate);
    return;
  }
  const latSpan = m.region?.span?.latitudeDelta ?? latDpp * viewport.h;
  const lngSpan = m.region?.span?.longitudeDelta ?? dpp * viewport.w;
  m.setRegionAnimated(
    new mk.CoordinateRegion(center, new mk.CoordinateSpan(latSpan, lngSpan)),
    animate,
  );
}

function setView(
  m: any,
  lat: number,
  lng: number,
  zoom: number,
  offsetY: number,
  animate: boolean,
  viewport: { h: number; w: number },
) {
  const mk = window.mapkit;
  const { h, w } = viewport;
  const dpp = degPerPixel(zoom);
  const latDpp = dpp * Math.cos((lat * Math.PI) / 180);
  const center = new mk.Coordinate(lat - offsetY * latDpp, lng);
  const span = new mk.CoordinateSpan(latDpp * h, dpp * w);
  m.setRegionAnimated(new mk.CoordinateRegion(center, span), animate);
}

/** En dessous de ~300 m, MapKit n’a plus de tuiles satellite (grille vide). */
const MIN_CAMERA_DISTANCE_M = 300;
const MIN_SPAN_DEG = MIN_CAMERA_DISTANCE_M / 111_320;
const FLY_SPAN_NEAR = Math.max(0.006, MIN_SPAN_DEG);
const FLY_SPAN_MID_BULGE = 1.4;
const MAP_REVEAL_MS = 1500;
const FLY_DURATION_BASE_MS = 1100;
const FLY_DURATION_FAR_EXTRA_MS = 400;
const FLY_FAR_DISTANCE_M = 3000;
const FLY_PADDING_SIDE_PX = 24;
const FLY_PADDING_TOP_BASE_PX = 110;
const CHANTIER_CARD_HEIGHT_PX = 140;
const CHANTIER_CARD_TO_CHROME_GAP_PX = 12;
const TAB_BAR_AND_MARGIN_PX = 100;
const FLY_PADDING_BOTTOM_EXTRA_PX = 24;

/** Annotations chantier (partagées avec flyToChantier hors composant). */
const chantierFlyAnnotations = new Map<string, any>();
let chantierFlyRafId: number | null = null;
let chantierFlyTarget: { lat: number; lng: number } | null = null;

type MapRegionState = {
  lat: number;
  lng: number;
  latSpan: number;
  lngSpan: number;
};
let cachedChantierFlyPadding: {
  top: number;
  right: number;
  bottom: number;
  left: number;
} | null = null;

export type ChantierMapAnchors = {
  topBar: HTMLElement | null;
  carousel: HTMLElement | null;
  /** Limite basse (px depuis le haut) si le carrousel est absent. */
  mapAreaBottom?: number;
};

export type UserLocateResult = { lat: number; lng: number } | "denied";

export type MapEdgePadding = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

const FICHE_FOCUS_SPAN_DEG = 0.025;
/** Cadrage de la fiche : calé sur la montée de la feuille (≈ 0,45 s), pas sur le vol long entre chantiers. */
const FICHE_FOCUS_DURATION_MS = 700;

export type AppleMapApi = MapApi & {
  /** Demande la position, affiche le point bleu et centre la carte (vol doux). */
  locateUser: (cb: (result: UserLocateResult) => void) => void;
  flyToChantier: (
    lat: number,
    lng: number,
    anchors?: ChantierMapAnchors,
    opts?: { instant?: boolean },
  ) => void;
  /** Centrage fiche : même échelle qu’un repère, sans zoomer plus près que la vue actuelle. */
  focusChantierForFiche: (
    lat: number,
    lng: number,
    padding: MapEdgePadding,
  ) => void;
  /** Après création : saut immédiat si > 5 km, sinon vol court (≤ 300 ms). */
  placeChantierDuringCreate: (
    lat: number,
    lng: number,
    reduceMotion?: boolean,
  ) => void;
};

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

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Courbe ease-in-out (équivalent cubic-bezier 0.45, 0, 0.25, 1). */
function easeInOutCubic(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function readMapRegion(m: any): MapRegionState | null {
  const r = m?.region;
  const c = r?.center;
  const s = r?.span;
  if (!c || !s) return null;
  const lat = Number(c.latitude);
  const lng = Number(c.longitude);
  const latSpan = Number(s.latitudeDelta);
  const lngSpan = Number(s.longitudeDelta);
  if (![lat, lng, latSpan, lngSpan].every((n) => Number.isFinite(n))) return null;
  return { lat, lng, latSpan, lngSpan };
}

function applyMapRegionState(
  m: any,
  mk: any,
  state: MapRegionState,
  animate: boolean,
): boolean {
  if (
    !Number.isFinite(state.lat) ||
    !Number.isFinite(state.lng) ||
    !Number.isFinite(state.latSpan) ||
    !Number.isFinite(state.lngSpan) ||
    state.latSpan <= 0 ||
    state.lngSpan <= 0
  ) {
    return false;
  }
  return setRegionIfValid(
    m,
    mk,
    new mk.CoordinateRegion(
      new mk.Coordinate(state.lat, state.lng),
      new mk.CoordinateSpan(state.latSpan, state.lngSpan),
    ),
    animate,
  );
}

function cancelChantierFlyAnimation() {
  if (chantierFlyRafId != null) {
    cancelAnimationFrame(chantierFlyRafId);
    chantierFlyRafId = null;
  }
}

function mapAnnotationsList(m: any): any[] {
  const raw = m?.annotations;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  return [...raw];
}

function findChantierAnnotation(lat: number, lng: number): any | null {
  const candidates: any[] = [...chantierFlyAnnotations.values()];
  const m = sharedMap;
  if (m) {
    for (const a of mapAnnotationsList(m)) {
      const id = a?.data?.id ?? a?.data?.planMarker;
      if (id) candidates.push(a);
    }
  }
  let best: any = null;
  let bestD = Infinity;
  for (const a of candidates) {
    const c = a?.coordinate;
    if (!c) continue;
    const la = Number(c.latitude);
    const lo = Number(c.longitude);
    if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
    const d = Math.abs(la - lat) + Math.abs(lo - lng);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  if (!best || bestD > 2e-4) return null;
  return best;
}

function applyMapEdgePadding(m: any, mk: any, pad: MapEdgePadding) {
  if (!mk?.Padding || !m) return;
  try {
    m.padding = new mk.Padding(pad.top, pad.right, pad.bottom, pad.left);
  } catch {
    /* ignore */
  }
}

function runFocusChantierForFiche(
  m: any,
  lat: number,
  lng: number,
  pad: MapEdgePadding,
) {
  const mk = window.mapkit;
  if (!mk) return;
  applyMapEdgePadding(m, mk, pad);
  const from = readMapRegion(m);
  if (!from) return;
  cancelChantierFlyAnimation();

  const latSpan = Math.min(from.latSpan, FICHE_FOCUS_SPAN_DEG);
  const lngSpan = Math.min(from.lngSpan, FICHE_FOCUS_SPAN_DEG);
  const to: MapRegionState = { lat, lng, latSpan, lngSpan };

  const durationMs = FICHE_FOCUS_DURATION_MS;
  chantierFlyTarget = { lat, lng };
  const t0 = performance.now();

  const frame = (now: number) => {
    const p = Math.min(1, Math.max(0, (now - t0) / durationMs));
    const eased = easeInOutCubic(p);
    const ok = applyMapRegionState(
      m,
      mk,
      {
        lat: lerp(from.lat, to.lat, eased),
        lng: lerp(from.lng, to.lng, eased),
        latSpan: lerp(from.latSpan, to.latSpan, eased),
        lngSpan: lerp(from.lngSpan, to.lngSpan, eased),
      },
      false,
    );
    if (!ok || p >= 1) {
      chantierFlyRafId = null;
      return;
    }
    chantierFlyRafId = requestAnimationFrame(frame);
  };
  chantierFlyRafId = requestAnimationFrame(frame);
}

function runPlaceChantierDuringCreate(
  _m: any,
  lat: number,
  lng: number,
  _reduceMotion: boolean,
) {
  cancelChantierFlyAnimation();
  chantierFlyTarget = { lat, lng };
}

function chantierFlyPaddingPx(): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} | null {
  if (cachedChantierFlyPadding) return cachedChantierFlyPadding;

  const top = FLY_PADDING_TOP_BASE_PX + readSafeAreaTopPx();
  const bottom =
    CHANTIER_CARD_HEIGHT_PX +
    CHANTIER_CARD_TO_CHROME_GAP_PX +
    TAB_BAR_AND_MARGIN_PX +
    readSafeAreaBottomPx() +
    FLY_PADDING_BOTTOM_EXTRA_PX;

  if (![top, bottom, FLY_PADDING_SIDE_PX].every((n) => Number.isFinite(n) && n >= 0)) {
    return null;
  }

  cachedChantierFlyPadding = {
    top,
    right: FLY_PADDING_SIDE_PX,
    bottom,
    left: FLY_PADDING_SIDE_PX,
  };
  return cachedChantierFlyPadding;
}

function invokeShowItemsForChantier(
  m: any,
  mk: any,
  annotation: any,
  pad: { top: number; right: number; bottom: number; left: number },
  animate: boolean,
): boolean {
  if (!m?.showItems || !mk?.Padding || !mk?.CoordinateSpan) return false;
  const { top, right, bottom, left } = pad;
  if (![top, right, bottom, left].every((n) => Number.isFinite(n) && n >= 0)) {
    return false;
  }
  try {
    applyMapPadding(m);
    m.showItems([annotation], {
      animate,
      padding: new mk.Padding(top, right, bottom, left),
      minimumSpan: new mk.CoordinateSpan(FLY_SPAN_NEAR, FLY_SPAN_NEAR),
    });
    return true;
  } catch {
    return false;
  }
}

/** Région cible identique à showItems (padding + minimumSpan), sans laisser la carte dessus. */
function resolveShowItemsRegion(
  m: any,
  mk: any,
  annotation: any,
  pad: { top: number; right: number; bottom: number; left: number },
): MapRegionState | null {
  const before = readMapRegion(m);
  if (!before) return null;
  if (!invokeShowItemsForChantier(m, mk, annotation, pad, false)) return null;
  const target = readMapRegion(m);
  applyMapRegionState(m, mk, before, false);
  return target;
}

function regionForChantier(
  mk: any,
  lat: number,
  lng: number,
  spanDeg: number,
): any | null {
  const latN = Number(lat);
  const lngN = Number(lng);
  const span = Number.isFinite(spanDeg)
    ? Math.min(120, Math.max(FLY_SPAN_NEAR, spanDeg))
    : FLY_SPAN_NEAR;
  if (
    ![latN, lngN, span].every((n) => typeof n === "number" && Number.isFinite(n))
  ) {
    return null;
  }
  return new mk.CoordinateRegion(
    new mk.Coordinate(latN, lngN),
    new mk.CoordinateSpan(span, span),
  );
}

function setRegionIfValid(m: any, mk: any, region: any, animate: boolean) {
  if (!region) return false;
  try {
    m.setRegionAnimated(region, animate);
    return true;
  } catch {
    return false;
  }
}

function unlockCameraZoomRange(m: any, mk: any) {
  try {
    const ZRange = mk.MapCameraZoomRange;
    if (ZRange) {
      m.cameraZoomRange = new ZRange(MIN_CAMERA_DISTANCE_M, 500_000);
    }
  } catch {
    /* ignore */
  }
}

function runFlyToChantier(
  m: any,
  lat: number,
  lng: number,
  _anchors?: ChantierMapAnchors,
  instant = false,
) {
  const mk = window.mapkit;
  if (!mk) return;

  const latN = Number(lat);
  const lngN = Number(lng);
  if (!Number.isFinite(latN) || !Number.isFinite(lngN)) return;

  const annotation = findChantierAnnotation(latN, lngN);
  if (!annotation) return;

  const pad = chantierFlyPaddingPx();
  if (!pad) return;

  cancelChantierFlyAnimation();

  const from = readMapRegion(m);
  if (!from) return;

  const to = resolveShowItemsRegion(m, mk, annotation, pad);
  if (!to) return;

  to.latSpan = Math.max(to.latSpan, from.latSpan);
  to.lngSpan = Math.max(to.lngSpan, from.lngSpan);

  if (instant) {
    // Ouverture : un seul cadrage direct, sans animation (span final, même padding).
    chantierFlyTarget = { lat: latN, lng: lngN };
    applyMapRegionState(m, mk, to, false);
    return;
  }

  let durationMs = FLY_DURATION_BASE_MS;
  const prev = chantierFlyTarget;
  if (
    prev != null &&
    haversineMeters(prev.lat, prev.lng, latN, lngN) >= FLY_FAR_DISTANCE_M
  ) {
    durationMs += FLY_DURATION_FAR_EXTRA_MS;
  }
  chantierFlyTarget = { lat: latN, lng: lngN };

  const t0 = performance.now();

  const frame = (now: number) => {
    const elapsed = now - t0;
    const p = Math.min(1, Math.max(0, elapsed / durationMs));
    const eased = easeInOutCubic(p);

    const next: MapRegionState = {
      lat: lerp(from.lat, to.lat, eased),
      lng: lerp(from.lng, to.lng, eased),
      latSpan: lerp(from.latSpan, to.latSpan, eased),
      lngSpan: lerp(from.lngSpan, to.lngSpan, eased),
    };

    if (!applyMapRegionState(m, mk, next, false)) {
      chantierFlyRafId = null;
      return;
    }

    if (p < 1) {
      chantierFlyRafId = requestAnimationFrame(frame);
      return;
    }

    applyMapRegionState(m, mk, to, false);
    chantierFlyRafId = null;
  };

  chantierFlyRafId = requestAnimationFrame(frame);
}

/** Même animation douce que flyToChantier, vers un point libre. */
function runFlyToPoint(m: any, lat: number, lng: number) {
  const mk = window.mapkit;
  if (!mk) return;
  const from = readMapRegion(m);
  if (!from) return;
  cancelChantierFlyAnimation();

  const latSpan = 0.02;
  const to: MapRegionState = {
    lat,
    lng,
    latSpan,
    lngSpan: latSpan * (from.lngSpan / from.latSpan || 1),
  };
  const durationMs =
    FLY_DURATION_BASE_MS +
    (haversineMeters(from.lat, from.lng, lat, lng) >= FLY_FAR_DISTANCE_M
      ? FLY_DURATION_FAR_EXTRA_MS
      : 0);
  chantierFlyTarget = { lat, lng };
  const t0 = performance.now();
  const bulgeAmp = FLY_SPAN_MID_BULGE - 1;

  const frame = (now: number) => {
    const p = Math.min(1, Math.max(0, (now - t0) / durationMs));
    const eased = easeInOutCubic(p);
    const bulge = 1 + bulgeAmp * Math.sin(Math.PI * p);
    const ok = applyMapRegionState(
      m,
      mk,
      p < 1
        ? {
            lat: lerp(from.lat, to.lat, eased),
            lng: lerp(from.lng, to.lng, eased),
            latSpan: lerp(from.latSpan, to.latSpan, eased) * bulge,
            lngSpan: lerp(from.lngSpan, to.lngSpan, eased) * bulge,
          }
        : to,
      false,
    );
    chantierFlyRafId = ok && p < 1 ? requestAnimationFrame(frame) : null;
  };
  chantierFlyRafId = requestAnimationFrame(frame);
}

function mapViewportReady(
  el: HTMLDivElement | null,
  host: HTMLDivElement | null,
): { h: number; w: number } | null {
  const vp = measureMapViewport(el, host);
  if (vp.w >= 2 && vp.h >= 2) return vp;
  return null;
}

function scheduleFlyToChantier(
  m: any,
  lat: number,
  lng: number,
  anchors: ChantierMapAnchors | undefined,
  getEl: () => HTMLDivElement | null,
  attempt = 0,
  instant = false,
) {
  const latN = Number(lat);
  const lngN = Number(lng);
  if (!Number.isFinite(latN) || !Number.isFinite(lngN)) return;

  const vp = mapViewportReady(getEl(), mapMountEl);
  if (!vp) {
    if (attempt < 10) {
      requestAnimationFrame(() =>
        scheduleFlyToChantier(m, latN, lngN, anchors, getEl, attempt + 1, instant),
      );
    }
    return;
  }
  if (!findChantierAnnotation(latN, lngN)) {
    if (attempt < 10) {
      requestAnimationFrame(() =>
        scheduleFlyToChantier(m, latN, lngN, anchors, getEl, attempt + 1, instant),
      );
    }
    return;
  }
  if (typeof m.resize === "function") m.resize();
  runFlyToChantier(m, latN, lngN, anchors, instant);
}

const PIN_BIG_PX = 56;
const PIN_SMALL_PX = 32;
const PIN_SMALL_SCALE = PIN_SMALL_PX / PIN_BIG_PX;
const PIN_SMALL_ALPHA = 0.8;
/** Approximation d'un spring (~250 ms, léger dépassement). */
const PIN_SCALE_TRANSITION =
  "transform 250ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 250ms ease";

type PinParts = { pin: HTMLDivElement; circle: HTMLDivElement; tip: HTMLDivElement };
const pinParts = new WeakMap<HTMLElement, PinParts>();

/** Élément DOM du repère : une seule annotation, seule l'échelle change. */
function createChantierPinElement(color: string, label: string, chantierId: string): HTMLElement {
  const root = document.createElement("div");
  root.style.cssText = `position:relative;width:${PIN_BIG_PX}px;height:${PIN_BIG_PX}px;pointer-events:none;`;
  root.dataset.chantierId = chantierId;
  root.setAttribute("aria-label", label);
  const pin = document.createElement("div");
  pin.style.cssText =
    "position:absolute;inset:0;transform-origin:50% 100%;will-change:transform;pointer-events:auto;cursor:pointer;";
  const circle = document.createElement("div");
  circle.style.cssText =
    "position:absolute;top:0;left:4px;width:48px;height:48px;border-radius:50%;box-sizing:border-box;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;";
  const img = document.createElement("img");
  img.src = HELMET_URL;
  img.alt = "";
  img.style.cssText = "width:28px;height:28px;display:block;pointer-events:none;";
  circle.appendChild(img);
  const tip = document.createElement("div");
  tip.style.cssText =
    "position:absolute;bottom:0;left:50%;margin-left:-7px;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-top:10px solid transparent;";
  pin.appendChild(circle);
  pin.appendChild(tip);
  root.appendChild(pin);
  pinParts.set(root, { pin, circle, tip });
  setPinColor(root, color);
  return root;
}

/** Décale les repères quasi superposés pour que MapKit n’en fusionne pas le DOM. */
function spreadCoincidentPoints<T extends { id: string; lat: number; lng: number }>(
  items: T[],
): Map<string, { lat: number; lng: number }> {
  const placed: { lat: number; lng: number }[] = [];
  const out = new Map<string, { lat: number; lng: number }>();
  for (const it of items) {
    let lat = it.lat;
    let lng = it.lng;
    let n = 0;
    while (
      placed.some(
        (p) => Math.abs(p.lat - lat) < 0.00012 && Math.abs(p.lng - lng) < 0.00012,
      )
    ) {
      n += 1;
      const angle = n * 2.399963;
      const d = 0.00015 * n;
      lat = it.lat + Math.cos(angle) * d;
      lng = it.lng + Math.sin(angle) * d;
    }
    placed.push({ lat, lng });
    out.set(it.id, { lat, lng });
  }
  return out;
}

function setPinColor(root: HTMLElement, color: string) {
  const parts = pinParts.get(root);
  if (!parts) return;
  parts.circle.style.background = color;
  parts.tip.style.borderTopColor = color;
}

function setPinSelected(root: HTMLElement, selected: boolean, animate: boolean) {
  const parts = pinParts.get(root);
  if (!parts) return;
  parts.pin.style.transition = animate ? PIN_SCALE_TRANSITION : "none";
  parts.pin.style.transform = `scale(${selected ? 1 : PIN_SMALL_SCALE})`;
  parts.pin.style.opacity = selected ? "1" : String(PIN_SMALL_ALPHA);
}

/** Sélection visuelle : échelle + priorité sur l'unique annotation (jamais `selected` MapKit). */
function applyAnnotationStyle(
  a: any,
  isSelected: boolean,
  mk: any,
  animate: boolean,
) {
  const Required = mk.Annotation?.DisplayPriority?.Required;
  const Default = mk.Annotation?.DisplayPriority?.Default;
  if (Required != null && Default != null) {
    a.displayPriority = isSelected ? Required : Default;
  }
  if (a.selected) a.selected = false;
  const root = (a.__pinRoot ?? a.element) as HTMLElement | undefined;
  if (root) {
    setPinSelected(root, isSelected, animate);
    root.style.zIndex = isSelected ? "10" : "1";
  }
}

/** Masque tous les lieux Apple ; les noms de rues / quartiers du Hybrid restent. */
function applyNoPointsOfInterest(m: any, mk: any) {
  try {
    const f = mk.PointOfInterestFilter?.excludingAllCategories;
    if (f) m.pointOfInterestFilter = f;
  } catch {
    /* ignore */
  }
}

const HIDE_PAGE_ATTRIB_STYLE_ID = "akno-hide-chantier-attrib-btn";

/** Bouton « i » de la page (fallback MapLibre) : inutile avec Apple Plans. */
function setPageAttribButtonHidden(hidden: boolean) {
  const existing = document.getElementById(HIDE_PAGE_ATTRIB_STYLE_ID);
  if (!hidden) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const style = document.createElement("style");
  style.id = HIDE_PAGE_ATTRIB_STYLE_ID;
  style.textContent =
    ".chantier-map__attrib-btn,.chantier-map__attrib-panel{display:none!important}";
  document.head.appendChild(style);
}

function listMapAnnotations(m: any): any[] {
  if (typeof m?.annotations === "function") return m.annotations() ?? [];
  if (Array.isArray(m?.annotations)) return m.annotations;
  return [];
}

/** Au plus une annotation par id chantier sur la carte. */
function pruneGhostChantierAnnotations(m: any, ownedById: Map<string, any>) {
  const onMap = listMapAnnotations(m);
  for (const a of onMap) {
    const id = a?.data?.id as string | undefined;
    if (!id) continue;
    const owned = ownedById.get(id);
    if (!owned || a !== owned) m.removeAnnotation(a);
  }
}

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
  flyToChantier: () => {},
  focusChantierForFiche: () => {},
  placeChantierDuringCreate: () => {},
};

const AppleMap = forwardRef<AppleMapApi, Props>(function AppleMap(
  {
    items,
    selected,
    initial,
    onSelect,
    onBackgroundTap,
    onMoveStart,
    className = "",
    onUnavailable,
    preload = false,
    active = true,
  },
  ref,
) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(sharedMap);
  const annotations = useRef(new Map<string, any>());
  const pending = useRef<((m: any) => void)[]>([]);
  const cb = useRef({ onSelect, onMoveStart, onUnavailable, onBackgroundTap });
  cb.current = { onSelect, onMoveStart, onUnavailable, onBackgroundTap };
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const ignoreMapBackgroundUntil = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const mapListenersAttached = useRef(false);
  const listenersRef = useRef<{
    map: any;
    select: (e: any) => void;
    moveStart: () => void;
    backgroundTap: (e: any) => void;
  } | null>(null);
  const appliedRef = useRef(
    new Map<
      string,
      { lat: number; lng: number; color: string; label: string; selected: boolean }
    >(),
  );
  const revealCleanupRef = useRef<(() => void) | null>(null);
  const [mapDisplayed, setMapDisplayed] = useState(
    () => preload || sharedMap != null || mapSurfaceWasRevealed,
  );

  const run = (fn: (m: any) => void) => {
    const m = sharedMap ?? map.current;
    if (m) fn(m);
    else pending.current.push(fn);
  };

  useImperativeHandle(
    ref,
    () => {
      if (preload) return noopApi;
      return {
        flyTo: (lat, lng, o = {}) =>
          run((m) => {
            const vp = measureMapViewport(el.current, mapMountEl);
            centerAnimated(
              m,
              lat,
              lng,
              o.offsetY || 0,
              !o.instant,
              vp,
            );
          }),
        fit: (pts, pad = { top: 140, bottom: 260 }) =>
          run((m) => {
            if (!pts.length) return;
            const vp = measureMapViewport(el.current, mapMountEl);
            if (pts.length === 1) {
              setView(m, pts[0].lat, pts[0].lng, 15, 0, false, vp);
              return;
            }
            const mk = window.mapkit;
            const lats = pts.map((p) => p.lat);
            const lngs = pts.map((p) => p.lng);
            const north = Math.max(...lats);
            const south = Math.min(...lats);
            const east = Math.max(...lngs);
            const west = Math.min(...lngs);
            const { h, w } = vp;
            const usableH = Math.max(80, h - pad.top - pad.bottom);
            const usableW = Math.max(80, w - 80);
            const latSpan = ((north - south) || 0.01) * (h / usableH);
            const lngSpan = ((east - west) || 0.01) * (w / usableW);
            const latPerPx = latSpan / h;
            const midLat = (north + south) / 2 + ((pad.bottom - pad.top) / 2) * latPerPx;
            const center = new mk.Coordinate(midLat, (east + west) / 2);
            m.setRegionAnimated(
              new mk.CoordinateRegion(center, new mk.CoordinateSpan(latSpan, lngSpan)),
              true,
            );
          }),
        view: (lat, lng, zoom) =>
          run((m) => {
            const vp = measureMapViewport(el.current, mapMountEl);
            setView(m, lat, lng, zoom, 0, false, vp);
          }),
        zoom: () => {
          const m = sharedMap ?? map.current;
          if (!m) return initial.zoom;
          const vp = measureMapViewport(el.current, mapMountEl);
          return currentZoom(m, vp.w);
        },
        locateUser: (cb) => {
          if (!navigator.geolocation) {
            cb("denied");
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
                runFlyToPoint(m, latitude, longitude);
              });
              cb({ lat: latitude, lng: longitude });
            },
            () => cb("denied"),
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
          );
        },
        flyToChantier: (lat, lng, anchors, opts) => {
          const latN = Number(lat);
          const lngN = Number(lng);
          if (!Number.isFinite(latN) || !Number.isFinite(lngN)) return;
          run((m) => {
            scheduleFlyToChantier(
              m,
              latN,
              lngN,
              anchors,
              () => el.current,
              0,
              opts?.instant === true,
            );
          });
        },
        focusChantierForFiche: (lat, lng, padding) => {
          const latN = Number(lat);
          const lngN = Number(lng);
          if (!Number.isFinite(latN) || !Number.isFinite(lngN)) return;
          run((m) => runFocusChantierForFiche(m, latN, lngN, padding));
        },
        placeChantierDuringCreate: (lat, lng, reduceMotion = false) => {
          const latN = Number(lat);
          const lngN = Number(lng);
          if (!Number.isFinite(latN) || !Number.isFinite(lngN)) return;
          run((m) =>
            runPlaceChantierDuringCreate(m, latN, lngN, reduceMotion),
          );
        },
      };
    },
    [initial.zoom, preload],
  );

  useEffect(() => {
    let cancelled = false;
    const mount = el.current;
    if (!mount) return undefined;
    const generation = ++mapMountGeneration;

    if (!preload && sharedMap && mapSurfaceWasRevealed) {
      setMapDisplayed(true);
    } else if (!preload && !sharedMap && !mapSurfaceWasRevealed) {
      setMapDisplayed(false);
    }

    const ensureMap = (mk: any) => {
      const host = getMapHost();
      const reattached = host.parentElement !== mount;
      if (reattached) {
        mount.appendChild(host);
      }

      let m = sharedMap;
      if (!m) {
        m = new mk.Map(host, {
          colorScheme: mk.Map.ColorSchemes.Light,
          mapType: mk.Map.MapTypes.Hybrid,
          showsCompass: mk.FeatureVisibility.Hidden,
          showsZoomControl: false,
          showsMapTypeControl: false,
          showsScale: mk.FeatureVisibility.Hidden,
          showsUserLocationControl: false,
          showsUserLocation: false,
          isRotationEnabled: false,
        });
        applyNoPointsOfInterest(m, mk);
        sharedMap = m;
        const vp = measureMapViewport(mount, host);
        setView(m, initial.lat, initial.lng, initial.zoom, 0, false, vp);
        unlockCameraZoomRange(m, mk);
        applyMapPadding(m);
      } else {
        m.showsUserLocationControl = false;
        m.showsUserLocation = false;
        applyNoPointsOfInterest(m, mk);
        unlockCameraZoomRange(m, mk);
        applyMapPadding(m);
        if (!reattached && typeof m.resize === "function") m.resize();
      }

      attachMapkitInfoControlHider(host);
      map.current = m;

      if (!preload && (sharedMap || mapSurfaceWasRevealed)) {
        setMapDisplayed(true);
      }

      if (!mapListenersAttached.current) {
        mapListenersAttached.current = true;
        const select = (e: any) => {
          const ann = e?.annotation;
          const id = ann?.data?.id;
          if (id) ignoreMapBackgroundUntil.current = performance.now() + 400;
          if (id && id !== selectedRef.current) cb.current.onSelect(id);
          if (ann?.selected) ann.selected = false;
          m.selectedAnnotation = null;
        };
        const moveStart = () => cb.current.onMoveStart?.();
        const backgroundTap = (e: any) => {
          if (performance.now() < ignoreMapBackgroundUntil.current) return;
          const target = e?.domEvents?.[0]?.target as HTMLElement | undefined;
          if (target?.closest?.("[data-chantier-id], .chantier-plans-marker__factory-root")) {
            return;
          }
          cb.current.onBackgroundTap?.();
        };
        m.addEventListener("select", select);
        m.addEventListener("single-tap", backgroundTap);
        m.addEventListener("region-change-start", moveStart);
        listenersRef.current = { map: m, select, moveStart, backgroundTap };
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
              Array.from(host.querySelectorAll("img")).some(
                (img) => (img as HTMLImageElement).naturalWidth > 0,
              );
            if (!painted) {
              console.error("mapkit", "aucune tuile affichée");
              cb.current.onUnavailable?.();
            }
          }, TILE_WATCHDOG_MS);
        }
        const m = sharedMap ?? map.current;
        if (m) {
          revealCleanupRef.current?.();
          if (mapSurfaceWasRevealed) {
            setMapDisplayed(true);
          } else {
            revealCleanupRef.current = revealMapSurface(
              m,
              () => cancelled,
              setMapDisplayed,
              preload,
            );
          }
        }
      })
      .catch((err) => {
        console.error("mapkit", err);
        if (!cancelled) cb.current.onUnavailable?.();
      });

  const onPadResize = () => {
      if (sharedMap) applyMapPadding(sharedMap);
    };
    window.addEventListener("resize", onPadResize);
    if (!preload) setPageAttribButtonHidden(true);

    return () => {
      cancelled = true;
      mapkitRuntimeErrorHandlers.delete(onRuntimeError);
      window.clearTimeout(watchdog);
      revealCleanupRef.current?.();
      revealCleanupRef.current = null;
      if (!preload && !sharedMap) {
        const attached = listenersRef.current;
        if (attached) {
          attached.map.removeEventListener("select", attached.select);
          attached.map.removeEventListener(
            "single-tap",
            attached.backgroundTap,
          );
          attached.map.removeEventListener(
            "region-change-start",
            attached.moveStart,
          );
          listenersRef.current = null;
        }
        mapListenersAttached.current = false;
      }
      if (!preload) cancelChantierFlyAnimation();
      if (!preload) setPageAttribButtonHidden(false);
      mapkitInfoHideObserver?.disconnect();
      mapkitInfoHideObserver = null;
      window.removeEventListener("resize", onPadResize);
      const host = mapMountEl;
      if (!preload && host?.parentElement) {
        parkMapHost(host, false);
        const parkedGeneration = generation;
        queueMicrotask(() => {
          if (mapMountGeneration !== parkedGeneration) return;
          if (sharedMap && typeof sharedMap.resize === "function") {
            try {
              sharedMap.resize();
            } catch {
              /* ignore */
            }
          }
        });
      }
      map.current = sharedMap;
    };
  }, [preload]); // eslint-disable-line react-hooks/exhaustive-deps

  // Retour sur l'onglet : simple resize, aucune animation ni showItems.
  useEffect(() => {
    if (preload || !active) return;
    run((m) => {
      if (typeof m.resize === "function") m.resize();
    });
  }, [active, preload]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (preload) return;
    run((m) => {
      const mk = window.mapkit;
      if (m.selectedAnnotation) {
        const cur = m.selectedAnnotation;
        if (cur.selected) cur.selected = false;
        m.selectedAnnotation = null;
      }
      const seen = new Set<string>();
      let structural = false;
      const displayAt = spreadCoincidentPoints(items);
      const collisionNone = mk.Annotation?.CollisionMode?.None;
      for (const it of items) {
        seen.add(it.id);
        const isSelected = it.id === selected;
        const at = displayAt.get(it.id) ?? { lat: it.lat, lng: it.lng };
        let a = annotations.current.get(it.id);
        const prev = appliedRef.current.get(it.id);
        if (a && prev) {
          if (prev.lat !== at.lat || prev.lng !== at.lng) {
            a.coordinate = new mk.Coordinate(at.lat, at.lng);
          }
          a.title = it.label;
          a.data = { id: it.id, label: it.label, color: it.color };
          if (a.__pinRoot) {
            setPinColor(a.__pinRoot, it.color);
            a.__pinRoot.setAttribute("aria-label", it.label);
            a.__pinRoot.dataset.chantierId = it.id;
          }
          if (collisionNone != null) a.collisionMode = collisionNone;
          if (prev.selected !== isSelected) {
            applyAnnotationStyle(a, isSelected, mk, true);
          }
        } else {
          structural = true;
          const pinRoot = createChantierPinElement(it.color, it.label, it.id);
          a = new mk.Annotation(
            new mk.Coordinate(at.lat, at.lng),
            () => pinRoot,
            {
              title: it.label,
              data: { id: it.id, label: it.label, color: it.color },
              calloutEnabled: false,
              anchorOffset: new DOMPoint(0, -PIN_BIG_PX / 2),
              displayPriority: isSelected
                ? mk.Annotation?.DisplayPriority?.Required
                : mk.Annotation?.DisplayPriority?.Default,
            },
          );
          if (collisionNone != null) a.collisionMode = collisionNone;
          a.__pinRoot = pinRoot;
          m.addAnnotation(a);
          annotations.current.set(it.id, a);
          applyAnnotationStyle(a, isSelected, mk, false);
        }
        chantierFlyAnnotations.set(it.id, a);
        appliedRef.current.set(it.id, {
          lat: at.lat,
          lng: at.lng,
          color: it.color,
          label: it.label,
          selected: isSelected,
        });
      }
      for (const [id, a] of annotations.current) {
        if (!seen.has(id)) {
          structural = true;
          m.removeAnnotation(a);
          annotations.current.delete(id);
          appliedRef.current.delete(id);
          chantierFlyAnnotations.delete(id);
        }
      }
      if (structural) pruneGhostChantierAnnotations(m, annotations.current);
    });
  }, [items, selected, preload]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      className={`ch-map ${className}`}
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
      {!preload && !mapDisplayed && !sharedMap && !mapSurfaceWasRevealed ? (
        <div
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 3,
            background: MAP_SURFACE_BG,
          }}
        />
      ) : null}
      <div
        style={{
          width: "100%",
          height: "100%",
          opacity:
            mapDisplayed || sharedMap != null || mapSurfaceWasRevealed ? 1 : 0,
        }}
      >
        <div ref={el} style={{ width: "100%", height: "100%" }} />
      </div>
    </div>
  );
});

export default AppleMap;