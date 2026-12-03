import { useEffect, useMemo, useRef, type RefObject } from "react";
import { getStatus, type Chantier } from "../store/chantiers";

const MARKER_STATUS_COLOR = {
  "En cours": "#007AFF",
  "En retard": "#FF9500",
  "À venir": "#8E8E93",
} as const;

type MarkerStatus = keyof typeof MARKER_STATUS_COLOR;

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

function adoptMapkitMap(candidate: unknown) {
  if (!candidate || typeof candidate !== "object") return;
  const map = candidate as MapkitMapLike;
  if (
    typeof map.addAnnotation === "function" ||
    typeof map.addAnnotations === "function"
  ) {
    mapkitMapRef.current = map;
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

function chantierCoords(
  c: Chantier,
): { lat: number; lng: number } | null {
  const lat = c.lat;
  const lng = c.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function createPlansMarkerElement(
  label: string,
  color: string,
  selected: boolean,
): HTMLElement {
  const root = document.createElement("div");
  root.className = "chantier-plans-marker__factory-root";
  root.style.pointerEvents = "auto";
  root.style.cursor = "pointer";
  if (selected) {
    root.style.position = "relative";
    root.style.zIndex = "4";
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
  opts: { sheetCoverBottomFraction: number },
): void {
  const mk = window.mapkit;
  const map = mapkitMapRef.current;
  if (!mk?.Coordinate || !mk.CoordinateRegion || !map?.setRegionAnimated) return;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

  const latShift = Math.max(0, opts.sheetCoverBottomFraction) * FOCUS_SPAN_DEG * 0.42;
  const center = new mk.Coordinate(lat + latShift, lng);
  const region = new mk.CoordinateRegion(
    center,
    new mk.CoordinateSpan(FOCUS_SPAN_DEG, FOCUS_SPAN_DEG),
  );
  map.setRegionAnimated(region, true);
}

export function visibleChantierMapPoints(
  chantiers: Chantier[],
): { lat: number; lng: number }[] {
  const points: { lat: number; lng: number }[] = [];
  for (const c of chantiers) {
    const status = getStatus(c);
    if (status === "Terminé") continue;
    if (!(status in MARKER_STATUS_COLOR)) continue;
    const coords = chantierCoords(c);
    if (coords) points.push(coords);
  }
  return points;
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
  if (points.length === 0) return;

  const { top, right, bottom, left } = padding;
  const { width, height } = viewport;
  if (
    width <= 0 ||
    height <= 0 ||
    ![top, right, bottom, left].every((n) => Number.isFinite(n) && n >= 0)
  ) {
    return;
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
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

  const contentLat = (maxLat + minLat) / 2;
  const contentLng = (maxLng + minLng) / 2;
  const centerLat = contentLat - (spanLat * (bottom - top)) / (2 * height);
  const centerLng = contentLng - (spanLng * (left - right)) / (2 * width);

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
};

export function ChantierMapMarkers({
  mapRootRef: _mapRootRef,
  chantiers,
  mapkitFailed,
  selectedChantierId = null,
  onChantierMarkerSelect,
}: ChantierMapMarkersProps) {
  const rowsRef = useRef<Map<string, PlansMarkerRow>>(new Map());
  const prevSelectedIdRef = useRef<string | null>(null);

  const visible = useMemo(
    () =>
      chantiers.filter((c) => {
        const status = getStatus(c);
        if (status === "Terminé") return false;
        if (!(status in MARKER_STATUS_COLOR)) return false;
        return chantierCoords(c) !== null;
      }),
    [chantiers],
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
        const status = getStatus(c) as MarkerStatus;
        const color =
          MARKER_STATUS_COLOR[status] ?? MARKER_STATUS_COLOR["À venir"];
        nextRows.set(c.id, {
          id: c.id,
          lat: coords.lat,
          lng: coords.lng,
          label: shortChantierLabel(c.title),
          color,
        });
      }

      const owned = globalAnnotations;
      const prevRows = rowsRef.current;
      const toRemove: MkAnnotation[] = [];
      const selectedId = selectedChantierId ?? null;
      const prevSelectedId = prevSelectedIdRef.current;

      for (const [id, annotation] of owned) {
        const row = nextRows.get(id);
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
      for (const [id, row] of nextRows) {
        if (owned.has(id)) continue;
        const color = row.color;
        const label = row.label;
        const isSelected = id === selectedId;
        const annotation = new mk.Annotation(
          new mk.Coordinate(row.lat, row.lng),
          () => createPlansMarkerElement(label, color, isSelected),
          {
            calloutEnabled: false,
            draggable: false,
            displayPriority: isSelected
              ? mk.Annotation?.DisplayPriority?.Required
              : mk.Annotation?.DisplayPriority?.Default,
            anchorOffset: new DOMPoint(0, -DOT_CENTER_TO_ANCHOR_Y),
            data: { planMarker: id, id },
          },
        );
        owned.set(id, annotation);
        toAdd.push(annotation);
      }

      if (toAdd.length > 0) addAllToMap(map, toAdd);
      rowsRef.current = nextRows;
      prevSelectedIdRef.current = selectedId;
    };

    onMapkitMapReady = syncAnnotations;
    syncAnnotations();

    return () => {
      onMapkitMapReady = null;
      const map = mapkitMapRef.current;
      const all = [...globalAnnotations.values()];
      if (map) removeAllFromMap(map, all);
      globalAnnotations.clear();
      rowsRef.current.clear();
    };
  }, [mapkitFailed, selectedChantierId, visible]);

  useEffect(() => {
    const map = mapkitMapRef.current;
    if (!map || mapkitFailed || !onChantierMarkerSelect) return undefined;

    const onSelect = (event: Event) => {
      const e = event as { annotation?: MkAnnotation };
      const data = e.annotation?.data as { planMarker?: string; id?: string } | undefined;
      const id = data?.planMarker ?? data?.id;
      if (typeof id === "string") onChantierMarkerSelect(id);
      if (e.annotation) e.annotation.selected = false;
      if ("selectedAnnotation" in map) map.selectedAnnotation = null;
    };

    map.addEventListener?.("select", onSelect);
    return () => map.removeEventListener?.("select", onSelect);
  }, [mapkitFailed, onChantierMarkerSelect]);

  return null;
}