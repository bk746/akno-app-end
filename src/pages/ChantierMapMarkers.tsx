import { useEffect, useMemo, useRef, type RefObject } from "react";
import { resolveChantierStatus, type Chantier } from "../store/chantiers";
import { useChantierReglages } from "../store/chantierReglages";

/** Hauteur visuelle sous le centre du rond (gap 4px + label ~14px). */
const DOT_CENTER_TO_ANCHOR_Y = 18;

const HELMET_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M14 6a6 6 0 0 1 6 6v3"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><rect x="2" y="15" width="20" height="4" rx="1" fill="#fff" stroke="none"/></svg>`;

type MapkitMapLike = {
  addAnnotation?: (annotation: unknown) => void;
  addAnnotations?: (annotations: unknown[]) => void;
  removeAnnotation?: (annotation: unknown) => void;
  removeAnnotations?: (annotations: unknown[]) => void;
  addEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => void;
  removeEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => void;
  setRegionAnimated?: (region: unknown, animate: boolean) => void;
  setCenterAnimated?: (coordinate: unknown, animate: boolean) => void;
  padding?: unknown;
  showItems?: (
    items: unknown[],
    options: {
      animate?: boolean;
      padding?: unknown;
      minimumSpan?: unknown;
    },
  ) => void;
  selectedAnnotation?: unknown;
};

let mapkitMapRef: { current: MapkitMapLike | null } = { current: null };

let mapkitCaptureHooksInstalled = false;
let onMapkitMapReady: (() => void) | null = null;

let mapSelectListenerMap: MapkitMapLike | null = null;
let mapSelectListenerFn: ((event: Event) => void) | null = null;

function detachMapSelectListener(): void {
  if (mapSelectListenerMap && mapSelectListenerFn) {
    mapSelectListenerMap.removeEventListener?.("select", mapSelectListenerFn);
  }
  mapSelectListenerMap = null;
  mapSelectListenerFn = null;
}

function attachMapSelectListener(handler: ((event: Event) => void) | null): void {
  detachMapSelectListener();
  if (!handler) return;
  const map = mapkitMapRef.current;
  if (!map?.addEventListener) return;
  map.addEventListener("select", handler);
  mapSelectListenerMap = map;
  mapSelectListenerFn = handler;
}

function chantierIdFromMapSelectEvent(event: Event): string | null {
  const e = event as { annotation?: MkAnnotation };
  const data = e.annotation?.data as
    | { planMarker?: string; id?: string }
    | undefined;
  const id = data?.planMarker ?? data?.id;
  return typeof id === "string" ? id : null;
}

function clearMapkitMarkerSelection(): void {
  const map = mapkitMapRef.current;
  if (!map) return;
  const selected = map.selectedAnnotation as MkAnnotation | null | undefined;
  if (selected) {
    if (selected.selected) selected.selected = false;
    map.selectedAnnotation = null;
  }
  for (const ann of globalAnnotations.values()) {
    if (ann?.selected) ann.selected = false;
  }
}

function adoptMapkitMap(candidate: unknown) {
  if (!candidate || typeof candidate !== "object") return;
  const map = candidate as MapkitMapLike;
  if (
    typeof map.addAnnotation === "function" ||
    typeof map.addAnnotations === "function"
  ) {
    mapkitMapRef.current = map;
    if (mapSelectListenerFn) {
      attachMapSelectListener(mapSelectListenerFn);
    }
    onMapkitMapReady?.();
  }
}

function patchMapkitMapCapture() {
  const w = window as typeof window & { mapkit?: { Map?: unknown } };
  const mk = w.mapkit;
  if (!mk?.Map) return;

  if (!(mk.Map as { __aknoChantierPatched?: boolean }).__aknoChantierPatched) {
    const Orig = mk.Map as new (...args: unknown[]) => unknown;
    function PatchedMap(this: unknown, ...args: unknown[]) {
      const m = new Orig(...args);
      adoptMapkitMap(m);
      return m;
    }
    PatchedMap.prototype = Orig.prototype;
    Object.setPrototypeOf(PatchedMap, Orig);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mk as any).Map = PatchedMap;
    (mk.Map as { __aknoChantierPatched?: boolean }).__aknoChantierPatched = true;
  }

  if (mapkitCaptureHooksInstalled) return;
  mapkitCaptureHooksInstalled = true;

  const proto = mk.Map.prototype as Record<string, unknown> & {
    addEventListener?: MapkitMapLike["addEventListener"];
  };

  if (proto.__aknoProtoPatched) return;
  proto.__aknoProtoPatched = true;

  if (typeof proto.addEventListener === "function") {
    const origListen = proto.addEventListener;
    proto.addEventListener = function (
      this: unknown,
      ...args: Parameters<NonNullable<typeof proto.addEventListener>>
    ) {
      adoptMapkitMap(this);
      return origListen.apply(this, args);
    };
  }
}

function scheduleMapkitCaptureHooks() {
  patchMapkitMapCapture();
  if (window.mapkit?.Map) return;
  let n = 0;
  const tick = () => {
    patchMapkitMapCapture();
    if (window.mapkit?.Map || n++ > 40) window.clearInterval(timer);
  };
  const timer = window.setInterval(tick, 250);
}

scheduleMapkitCaptureHooks();

function shortChantierLabel(title: string) {
  const t = title.trim();
  if (t.length <= 14) return t;
  return `${t.slice(0, 13)}…`;
}

/** Écarte les chantiers quasi superposés pour que chaque repère garde son DOM. */
function spreadMarkerRows(rows: Map<string, PlansMarkerRow>): Map<string, PlansMarkerRow> {
  const placed: { lat: number; lng: number }[] = [];
  const out = new Map<string, PlansMarkerRow>();
  for (const [id, row] of rows) {
    let lat = row.lat;
    let lng = row.lng;
    let n = 0;
    while (
      placed.some(
        (p) => Math.abs(p.lat - lat) < 0.00012 && Math.abs(p.lng - lng) < 0.00012,
      )
    ) {
      n += 1;
      const angle = n * 2.399963;
      const d = 0.00015 * n;
      lat = row.lat + Math.cos(angle) * d;
      lng = row.lng + Math.sin(angle) * d;
    }
    placed.push({ lat, lng });
    out.set(id, { ...row, lat, lng });
  }
  return out;
}

function warnIgnoredChantier(
  c: Chantier,
  reason: string,
  extra?: Record<string, unknown>,
) {
  console.warn(
    `[ChantierMap] Chantier ignoré (${reason}) :`,
    c.id,
    c.title,
    { lat: c.lat, lng: c.lng, ...extra },
  );
}

function isInAnnecyArea(lat: number, lng: number): boolean {
  return (
    lat >= ANNECY_AREA.minLat &&
    lat <= ANNECY_AREA.maxLat &&
    lng >= ANNECY_AREA.minLng &&
    lng <= ANNECY_AREA.maxLng
  );
}

function chantierCoords(
  c: Chantier,
): { lat: number; lng: number } | null {
  let lat = Number(c.lat);
  let lng = Number(c.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    warnIgnoredChantier(c, "coordonnées non numériques");
    return null;
  }
  if (Math.abs(lat) < 20 && Math.abs(lng) > 35) {
    warnIgnoredChantier(c, "lat/lng probablement inversés — correction appliquée");
    const swappedLat = lng;
    const swappedLng = lat;
    lat = swappedLat;
    lng = swappedLng;
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    warnIgnoredChantier(c, "coordonnées hors bornes");
    return null;
  }
  if (lat === 0 && lng === 0) {
    warnIgnoredChantier(c, "coordonnées nulles (0,0)");
    return null;
  }
  if (!isInAnnecyArea(lat, lng)) {
    warnIgnoredChantier(c, "hors zone Annecy", { lat, lng });
    return null;
  }
  return { lat, lng };
}

function sanitizeMapPoints(
  points: { lat: number; lng: number }[],
): { lat: number; lng: number }[] {
  const out: { lat: number; lng: number }[] = [];
  for (const p of points) {
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    if (lat === 0 && lng === 0) continue;
    if (!isInAnnecyArea(lat, lng)) continue;
    out.push({ lat, lng });
  }
  return out;
}

function capOverviewSpan(spanLat: number, spanLng: number): [number, number] {
  let lat = spanLat;
  let lng = spanLng;
  if (lat > FIT_MAX_SPAN_DEG || lng > FIT_MAX_SPAN_DEG) {
    const scale = FIT_MAX_SPAN_DEG / Math.max(lat, lng);
    lat *= scale;
    lng *= scale;
  }
  return [lat, lng];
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

function readSafeAreaBottomInsetPx(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-bottom:env(safe-area-inset-bottom);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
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

function chantierFicheSheetEl(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".chantier-fiche-sheet");
}

function measureMapTopBarPaddingPx(mapRect: DOMRect): number {
  const topBar = document.querySelector<HTMLElement>(".chantier-page__top-bar");
  if (topBar) {
    return Math.max(0, topBar.getBoundingClientRect().bottom - mapRect.top);
  }
  return MAP_FLY_TOP_FALLBACK_PX + readSafeAreaInsetTopPx();
}

function measureFicheBottomPaddingPx(
  mapRect: DOMRect,
  sheetRect?: DOMRectReadOnly | null,
): number {
  const top = sheetRect?.top ?? chantierFicheSheetEl()?.getBoundingClientRect().top;
  if (top == null) return 280;
  return Math.max(0, mapRect.bottom - top);
}

function applyMapKitChromePadding(top: number, bottom: number): void {
  const map = mapkitMapRef.current;
  const mk = window.mapkit;
  if (!map || !mk?.Padding) return;
  try {
    map.padding = new mk.Padding(top, 0, bottom, 0);
  } catch {
    /* ignore */
  }
}

export function resetChantierMapFichePadding(): void {
  applyMapKitChromePadding(0, 0);
}

let lastFocusedChantierCoord: { lat: number; lng: number } | null = null;
/** Dernier cadrage fiche (point + bas visible) : évite un 2e mouvement de caméra inutile. */
let lastFicheFocus: { lat: number; lng: number; bottom: number } | null = null;

export function noteChantierFicheFocus(
  lat: number,
  lng: number,
  bottom: number,
): void {
  lastFocusedChantierCoord = { lat, lng };
  lastFicheFocus = { lat, lng, bottom };
}

/** Après relâchement de la fiche : padding + recentrage sans changer le zoom. */
export function syncChantierMapAfterFicheSheetSettled(
  lat: number,
  lng: number,
  mapRect: DOMRectReadOnly,
  sheetRect: DOMRectReadOnly,
): void {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  lastFocusedChantierCoord = { lat, lng };

  const top = measureMapTopBarPaddingPx(mapRect as DOMRect);
  const bottom = measureFicheBottomPaddingPx(mapRect as DOMRect, sheetRect);
  // Fiche restée au même cran (simple appui, défilement) : la carte ne bouge pas.
  if (
    lastFicheFocus &&
    Math.abs(lastFicheFocus.lat - lat) < 1e-7 &&
    Math.abs(lastFicheFocus.lng - lng) < 1e-7 &&
    Math.abs(lastFicheFocus.bottom - bottom) < 24
  ) {
    return;
  }
  lastFicheFocus = { lat, lng, bottom };
  applyMapKitChromePadding(top, bottom);

  const mk = window.mapkit;
  const map = mapkitMapRef.current;
  if (!mk?.Coordinate || !map) return;

  const center = new mk.Coordinate(lat, lng);
  if (typeof map.setCenterAnimated === "function") {
    map.setCenterAnimated(center, true);
    return;
  }
  if (!map.setRegionAnimated || !mk.CoordinateRegion || !mk.CoordinateSpan) return;
  map.setRegionAnimated(
    new mk.CoordinateRegion(
      center,
      new mk.CoordinateSpan(FOCUS_SPAN_DEG, FOCUS_SPAN_DEG),
    ),
    true,
  );
}

function chantierMapShowAllPadding(
  mapRoot: HTMLDivElement | null,
): ChantierMapPadding {
  const mapRect = mapRoot?.getBoundingClientRect();
  const topBar = document.querySelector<HTMLElement>(".chantier-page__top-bar");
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

function setMapRegion(
  centerLat: number,
  centerLng: number,
  spanLat: number,
  spanLng: number,
  animate: boolean,
): void {
  const mk = window.mapkit;
  const map = mapkitMapRef.current;
  if (
    !mk?.Coordinate ||
    !mk.CoordinateRegion ||
    !mk.CoordinateSpan ||
    !map?.setRegionAnimated
  ) {
    return;
  }
  try {
    map.setRegionAnimated(
      new mk.CoordinateRegion(
        new mk.Coordinate(centerLat, centerLng),
        new mk.CoordinateSpan(spanLat, spanLng),
      ),
      animate,
    );
  } catch {
    /* ignore */
  }
}

/** Centre + span avec décalage pour la zone carte visible (feuille / barre). */
function setMapRegionWithPadding(
  contentLat: number,
  contentLng: number,
  spanLat: number,
  spanLng: number,
  padding: ChantierMapPadding,
  viewport: ChantierMapViewport,
  animate: boolean,
): void {
  const { top, right, bottom, left } = padding;
  const { width, height } = viewport;
  if (width <= 0 || height <= 0) return;

  const centerLat = contentLat - (spanLat * (bottom - top)) / (2 * height);
  const centerLng = contentLng - (spanLng * (left - right)) / (2 * width);
  setMapRegion(centerLat, centerLng, spanLat, spanLng, animate);
}

/** Éléments DOM des repères (pour éviter que les libellés se chevauchent). */
const markerRootsById = new Map<string, HTMLElement>();
let declutterSelectedId: string | null = null;
let declutterRaf = 0;

function rectsOverlap(a: DOMRect, b: DOMRect, pad = 2): boolean {
  return !(
    a.right + pad <= b.left ||
    b.right + pad <= a.left ||
    a.bottom + pad <= b.top ||
    b.bottom + pad <= a.top
  );
}

/**
 * Comme Plans : le repère sélectionné passe devant et garde son libellé ;
 * un libellé qui chevauche un libellé déjà placé ou un autre repère est masqué
 * (le repère, lui, reste toujours visible).
 */
function declutterMarkerLabels(): void {
  const entries = [...markerRootsById.entries()].filter(([, el]) => el.isConnected);
  if (entries.length === 0) return;
  entries.sort(([a], [b]) => {
    if (a === declutterSelectedId) return -1;
    if (b === declutterSelectedId) return 1;
    return 0;
  });
  const dots = entries.map(([id, el]) => ({
    id,
    rect: el
      .querySelector<HTMLElement>(".chantier-plans-marker__dot")
      ?.getBoundingClientRect(),
  }));
  const placed: DOMRect[] = [];
  for (const [id, el] of entries) {
    const selected = id === declutterSelectedId;
    const wrapper = el.parentElement;
    if (wrapper) wrapper.style.zIndex = selected ? "1000" : "";
    const label = el.querySelector<HTMLElement>(".chantier-plans-marker__label");
    if (!label) continue;
    const r = label.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const hitsLabel = placed.some((p) => rectsOverlap(p, r));
    const hitsDot = dots.some(
      (d) => d.id !== id && d.rect && rectsOverlap(d.rect, r, 0),
    );
    const hide = !selected && (hitsLabel || hitsDot);
    label.style.visibility = hide ? "hidden" : "";
    if (!hide) placed.push(r);
  }
}

function scheduleMarkerDeclutter(): void {
  cancelAnimationFrame(declutterRaf);
  declutterRaf = requestAnimationFrame(() => {
    declutterRaf = requestAnimationFrame(declutterMarkerLabels);
  });
}

function createPlansMarkerElement(
  label: string,
  color: string,
  selected: boolean,
  onMarkerTap?: (chantierId: string) => void,
  chantierId?: string,
): HTMLElement {
  const root = document.createElement("div");
  if (chantierId) {
    markerRootsById.set(chantierId, root);
    scheduleMarkerDeclutter();
  }
  root.className = "chantier-plans-marker__factory-root";
  root.dataset.chantierId = chantierId ?? "";
  root.setAttribute("aria-label", label);
  root.style.pointerEvents = "auto";
  root.style.cursor = "pointer";
  if (selected) {
    root.style.position = "relative";
    root.style.zIndex = "100000";
  }

  if (onMarkerTap && chantierId) {
    const activate = (ev: Event) => {
      ev.preventDefault();
      ev.stopPropagation();
      onMarkerTap(chantierId);
    };
    root.addEventListener("click", activate, { capture: true });
  }

  const anchor = document.createElement("div");
  anchor.className = "chantier-plans-marker__anchor";

  const dot = document.createElement("div");
  dot.className = "chantier-plans-marker__dot";
  dot.style.backgroundColor = color;
  if (selected) {
    dot.style.transform = "scale(1.2)";
    dot.style.transformOrigin = "center center";
  }
  dot.innerHTML = HELMET_SVG;

  const labelEl = document.createElement("span");
  labelEl.className = "chantier-plans-marker__label";
  labelEl.textContent = label;

  anchor.appendChild(dot);
  anchor.appendChild(labelEl);
  root.appendChild(anchor);
  return root;
}

type PlansMarkerRow = {
  id: string;
  lat: number;
  lng: number;
  label: string;
  color: string;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MkAnnotation = any;

const FOCUS_SPAN_DEG = 0.025;
const FIT_MARGIN_FACTOR = 1.3;
const FIT_MIN_SPAN_DEG = 0.02;
/** Espace au-dessus du point d’ancrage (bulle + libellé). */
const FIT_MARKER_HEADROOM_PX = 36;

const ANNECY_CENTER = { lat: 45.899, lng: 6.129 };
const ANNECY_FALLBACK_SPAN_DEG = 0.1;
/** Zone carte chantiers (Haute-Savoie / bassin d’Annecy) — hors zone = ignoré pour le cadrage. */
const ANNECY_AREA = {
  minLat: 45.75,
  maxLat: 46.05,
  minLng: 5.85,
  maxLng: 6.25,
};
const FIT_MAX_SPAN_DEG = 0.22;

const MAP_FLY_SIDE_PX = 40;
const MAP_FLY_TOP_FALLBACK_PX = 110;

const globalAnnotations = new Map<string, MkAnnotation>();

export type ChantierMapPadding = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export function focusChantierOnMap(
  lat: number,
  lng: number,
  opts?: {
    sheetCoverBottomFraction?: number;
    mapRoot?: HTMLDivElement | null;
  },
): void {
  const mk = window.mapkit;
  const map = mapkitMapRef.current;
  if (!mk?.Coordinate || !mk.CoordinateRegion || !map?.setRegionAnimated) return;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

  lastFocusedChantierCoord = { lat, lng };

  const run = () => {
    const liveMap = mapkitMapRef.current;
    if (!liveMap?.setRegionAnimated) return;

    const mapRoot =
      opts?.mapRoot ??
      document.querySelector<HTMLDivElement>(".chantier-map-root");
    const mapRect = mapRoot?.getBoundingClientRect();
    if (mapRect && mapRect.width > 0 && mapRect.height > 0) {
      const top = measureMapTopBarPaddingPx(mapRect);
      const bottom = measureFicheBottomPaddingPx(mapRect);
      applyMapKitChromePadding(top, bottom);
    }

    const region = new mk.CoordinateRegion(
      new mk.Coordinate(lat, lng),
      new mk.CoordinateSpan(FOCUS_SPAN_DEG, FOCUS_SPAN_DEG),
    );
    liveMap.setRegionAnimated(region, true);
  };

  requestAnimationFrame(() => {
    requestAnimationFrame(run);
  });
}

export function visibleChantierMapPoints(
  chantiers: Chantier[],
): { lat: number; lng: number }[] {
  const points: { lat: number; lng: number }[] = [];
  for (const c of chantiers) {
    if (resolveChantierStatus(c).finished) continue;
    const coords = chantierCoords(c);
    if (coords) points.push(coords);
  }
  return sanitizeMapPoints(points);
}

export type ChantierMapViewport = {
  width: number;
  height: number;
};

/** Cadrage manuel (bbox + 30 % marge) dans la zone carte visible (hors feuille / barre). */
export function fitAllVisibleChantiersOnMap(
  points: { lat: number; lng: number }[],
  padding: ChantierMapPadding,
  viewport: ChantierMapViewport,
  animate = true,
): void {
  const mk = window.mapkit;
  const map = mapkitMapRef.current;
  if (
    !mk?.Coordinate ||
    !mk.CoordinateRegion ||
    !mk.CoordinateSpan ||
    !map?.setRegionAnimated
  ) {
    return;
  }

  resetChantierMapFichePadding();

  const valid = sanitizeMapPoints(points);

  if (valid.length === 0) {
    setMapRegionWithPadding(
      ANNECY_CENTER.lat,
      ANNECY_CENTER.lng,
      ANNECY_FALLBACK_SPAN_DEG,
      ANNECY_FALLBACK_SPAN_DEG,
      padding,
      viewport,
      animate,
    );
    return;
  }

  if (valid.length === 1) {
    const p = valid[0]!;
    setMapRegionWithPadding(
      p.lat,
      p.lng,
      FOCUS_SPAN_DEG,
      FOCUS_SPAN_DEG,
      padding,
      viewport,
      animate,
    );
    return;
  }

  const { top, right, bottom, left } = padding;
  const { width, height } = viewport;
  if (
    width <= 0 ||
    height <= 0 ||
    ![top, right, bottom, left].every((n) => Number.isFinite(n) && n >= 0)
  ) {
    setMapRegionWithPadding(
      ANNECY_CENTER.lat,
      ANNECY_CENTER.lng,
      ANNECY_FALLBACK_SPAN_DEG,
      ANNECY_FALLBACK_SPAN_DEG,
      padding,
      { width: Math.max(width, 1), height: Math.max(height, 1) },
      animate,
    );
    return;
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of valid) {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLng = Math.min(minLng, p.lng);
    maxLng = Math.max(maxLng, p.lng);
  }

  if (maxLat === minLat) {
    minLat -= FIT_MIN_SPAN_DEG * 0.25;
    maxLat += FIT_MIN_SPAN_DEG * 0.25;
  }
  if (maxLng === minLng) {
    minLng -= FIT_MIN_SPAN_DEG * 0.25;
    maxLng += FIT_MIN_SPAN_DEG * 0.25;
  }

  const visibleH = Math.max(1, height - top - bottom);
  const visibleW = Math.max(1, width - left - right);
  const needAspect = visibleW / visibleH;

  let spanLat = Math.max((maxLat - minLat) * FIT_MARGIN_FACTOR, FIT_MIN_SPAN_DEG);
  let spanLng = Math.max((maxLng - minLng) * FIT_MARGIN_FACTOR, FIT_MIN_SPAN_DEG);

  const spanAspect = spanLng / spanLat;
  if (spanAspect > needAspect) {
    spanLat = spanLng / needAspect;
  } else {
    spanLng = spanLat * needAspect;
  }

  const latHalfNeed =
    ((maxLat - minLat) * FIT_MARGIN_FACTOR) / 2 +
    (FIT_MARKER_HEADROOM_PX / visibleH) * spanLat;
  const lngHalfNeed =
    ((maxLng - minLng) * FIT_MARGIN_FACTOR) / 2 +
    (FIT_MARKER_HEADROOM_PX / visibleW) * spanLng;

  let latHalfVis = (spanLat * visibleH) / (2 * height);
  if (latHalfVis < latHalfNeed) {
    const scale = latHalfNeed / latHalfVis;
    spanLat *= scale;
    spanLng *= scale;
    if (spanLng / spanLat > needAspect) {
      spanLat = spanLng / needAspect;
    } else {
      spanLng = spanLat * needAspect;
    }
    latHalfVis = (spanLat * visibleH) / (2 * height);
  }

  let lngHalfVis = (spanLng * visibleW) / (2 * width);
  if (lngHalfVis < lngHalfNeed) {
    const scale = lngHalfNeed / lngHalfVis;
    spanLng *= scale;
    spanLat = spanLng / needAspect;
    latHalfVis = (spanLat * visibleH) / (2 * height);
    if (latHalfVis < latHalfNeed) {
      spanLat *= latHalfNeed / latHalfVis;
      spanLng = spanLat * needAspect;
    }
  }

  ;[spanLat, spanLng] = capOverviewSpan(spanLat, spanLng);

  const contentLat = (maxLat + minLat) / 2;
  const contentLng = (maxLng + minLng) / 2;
  setMapRegionWithPadding(
    contentLat,
    contentLng,
    spanLat,
    spanLng,
    padding,
    viewport,
    animate,
  );
}

function scheduleOverviewRegionFit(
  chantiers: Chantier[],
  mapRoot: HTMLDivElement | null,
  animate: boolean,
): void {
  if (!mapRoot || !mapkitMapRef.current) return;
  const run = () => {
    const rect = mapRoot.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    fitAllVisibleChantiersOnMap(
      visibleChantierMapPoints(chantiers),
      chantierMapShowAllPadding(mapRoot),
      { width: rect.width, height: rect.height },
      animate,
    );
  };
  requestAnimationFrame(() => {
    requestAnimationFrame(run);
  });
}

function removeAllFromMap(
  map: MapkitMapLike,
  items: MkAnnotation[],
) {
  if (items.length === 0) return;
  if (typeof map.removeAnnotations === "function") {
    map.removeAnnotations(items);
  } else {
    for (const a of items) map.removeAnnotation?.(a);
  }
}

function addAllToMap(map: MapkitMapLike, items: MkAnnotation[]) {
  if (items.length === 0) return;
  if (typeof map.addAnnotations === "function") {
    map.addAnnotations(items);
  } else {
    for (const a of items) map.addAnnotation?.(a);
  }
}

export type ChantierMapMarkersProps = {
  mapRootRef: RefObject<HTMLDivElement | null>;
  chantiers: Chantier[];
  mapkitFailed: boolean;
  selectedChantierId?: string | null;
  onChantierMarkerSelect?: (chantierId: string) => void;
  /** Création en cours : la caméra va déjà vers le nouveau chantier, pas de cadrage d'ensemble. */
  suspendOverviewFit?: boolean;
};

export function ChantierMapMarkers({
  mapRootRef,
  chantiers,
  mapkitFailed,
  selectedChantierId = null,
  suspendOverviewFit = false,
  onChantierMarkerSelect,
}: ChantierMapMarkersProps) {
  const rowsRef = useRef<Map<string, PlansMarkerRow>>(new Map());
  const prevSelectedIdRef = useRef<string | null>(null);
  const onMarkerSelectRef = useRef(onChantierMarkerSelect);
  onMarkerSelectRef.current = onChantierMarkerSelect;

  const activateMarker = useRef((chantierId: string) => {
    onMarkerSelectRef.current?.(chantierId);
  });
  activateMarker.current = (chantierId: string) => {
    onMarkerSelectRef.current?.(chantierId);
  };

  const { reglages } = useChantierReglages();
  const visible = useMemo(
    () =>
      chantiers.filter((c) => {
        if (resolveChantierStatus(c).finished) return false;
        return chantierCoords(c) !== null;
      }),
    [chantiers, reglages],
  );

  useEffect(() => {
    if (mapkitFailed) return undefined;

    patchMapkitMapCapture();

    const syncAnnotations = () => {
      const map = mapkitMapRef.current;
      const mk = window.mapkit;
      if (!map || !mk?.Annotation || !mk.Coordinate) return;

      const nextRows = new Map<string, PlansMarkerRow>();
      for (const c of visible) {
        const coords = chantierCoords(c);
        if (!coords) continue;
        const color = resolveChantierStatus(c).color;
        nextRows.set(c.id, {
          id: c.id,
          lat: coords.lat,
          lng: coords.lng,
          label: shortChantierLabel(c.title),
          color,
        });
      }

      const spreadRows = spreadMarkerRows(nextRows);

      const owned = globalAnnotations;
      const prevRows = rowsRef.current;
      const toRemove: MkAnnotation[] = [];
      const selectedId = selectedChantierId ?? null;
      const prevSelectedId = prevSelectedIdRef.current;

      for (const [id, annotation] of owned) {
        const row = spreadRows.get(id);
        const prev = prevRows.get(id);
        const wasSelected = id === prevSelectedId;
        const isSelected = id === selectedId;
        if (!row) {
          toRemove.push(annotation);
          owned.delete(id);
          continue;
        }
        if (
          prev &&
          prev.lat === row.lat &&
          prev.lng === row.lng &&
          prev.label === row.label &&
          prev.color === row.color &&
          wasSelected === isSelected
        ) {
          continue;
        }
        toRemove.push(annotation);
        owned.delete(id);
      }

      if (toRemove.length > 0) removeAllFromMap(map, toRemove);

      const toAdd: MkAnnotation[] = [];
      for (const [id, row] of spreadRows) {
        if (owned.has(id)) continue;
        const color = row.color;
        const label = row.label;
        const isSelected = id === selectedId;
        const annotation = new mk.Annotation(
          new mk.Coordinate(row.lat, row.lng),
          () =>
            createPlansMarkerElement(
              label,
              color,
              isSelected,
              (cid) => activateMarker.current(cid),
              id,
            ),
          {
            calloutEnabled: false,
            draggable: false,
            clusteringIdentifier: null,
            collisionMode: mk.Annotation?.CollisionMode?.None,
            displayPriority: isSelected
              ? mk.Annotation?.DisplayPriority?.Required
              : mk.Annotation?.DisplayPriority?.Default,
            anchorOffset: new DOMPoint(0, -DOT_CENTER_TO_ANCHOR_Y),
            title: label,
            data: { planMarker: id, id, label, color },
          },
        );
        owned.set(id, annotation);
        toAdd.push(annotation);
      }

      if (toAdd.length > 0) addAllToMap(map, toAdd);
      rowsRef.current = spreadRows;
      prevSelectedIdRef.current = selectedId;
      for (const id of [...markerRootsById.keys()]) {
        if (!spreadRows.has(id)) markerRootsById.delete(id);
      }
      declutterSelectedId = selectedId;
      scheduleMarkerDeclutter();
    };

    onMapkitMapReady = () => {
      syncAnnotations();
      if (!selectedChantierId) {
        scheduleOverviewRegionFit(chantiers, mapRootRef.current, false);
      }
    };
    syncAnnotations();

    return () => {
      onMapkitMapReady = null;
      const map = mapkitMapRef.current;
      const all = [...globalAnnotations.values()];
      if (map) removeAllFromMap(map, all);
      globalAnnotations.clear();
      rowsRef.current.clear();
    };
  }, [chantiers, mapRootRef, mapkitFailed, selectedChantierId, visible]);

  /**
   * Cadrage d'ensemble seulement quand la liste des repères change sans fiche
   * ouverte (chargement, suppression…). Fermer une fiche ne bouge pas la carte.
   */
  const fittedSignatureRef = useRef<string | null>(null);
  useEffect(() => {
    if (mapkitFailed) return;
    const signature = visible
      .map((c) => `${c.id}:${Number(c.lat).toFixed(5)},${Number(c.lng).toFixed(5)}`)
      .sort()
      .join("|");
    if (signature === fittedSignatureRef.current) return;
    fittedSignatureRef.current = signature;
    if (selectedChantierId || suspendOverviewFit) return;
    scheduleOverviewRegionFit(chantiers, mapRootRef.current, true);
  }, [
    chantiers,
    mapkitFailed,
    mapRootRef,
    selectedChantierId,
    suspendOverviewFit,
    visible,
  ]);

  useEffect(() => {
    if (mapkitFailed) return undefined;
    const map = mapkitMapRef.current;
    if (!map?.addEventListener) return undefined;
    const onRegion = () => scheduleMarkerDeclutter();
    map.addEventListener("region-change-end", onRegion);
    return () => {
      map.removeEventListener?.("region-change-end", onRegion);
    };
  }, [mapkitFailed, visible]);

  useEffect(() => {
    if (mapkitFailed || !onChantierMarkerSelect) {
      attachMapSelectListener(null);
      return undefined;
    }

    const onSelect = (event: Event) => {
      const id = chantierIdFromMapSelectEvent(event);
      if (id) activateMarker.current(id);
    };

    attachMapSelectListener(onSelect);
    return () => attachMapSelectListener(null);
  }, [mapkitFailed, onChantierMarkerSelect]);

  useEffect(() => {
    if (selectedChantierId !== null) return;
    // Pas de remise à zéro du padding ici : la carte ne doit pas sauter
    // quand la fiche se ferme (les cadrages suivants posent leur padding).
    clearMapkitMarkerSelection();
    lastFocusedChantierCoord = null;
    lastFicheFocus = null;
  }, [selectedChantierId]);

  return null;
}