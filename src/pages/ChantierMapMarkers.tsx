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

function createPlansMarkerElement(label: string, color: string): HTMLElement {
  const root = document.createElement("div");
  root.className = "chantier-plans-marker__factory-root";

  const anchor = document.createElement("div");
  anchor.className = "chantier-plans-marker__anchor";

  const dot = document.createElement("div");
  dot.className = "chantier-plans-marker__dot";
  dot.style.backgroundColor = color;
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
};

export function ChantierMapMarkers({
  mapRootRef: _mapRootRef,
  chantiers,
  mapkitFailed,
}: ChantierMapMarkersProps) {
  const annotationsRef = useRef<Map<string, MkAnnotation>>(new Map());
  const rowsRef = useRef<Map<string, PlansMarkerRow>>(new Map());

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

      const owned = annotationsRef.current;
      const prevRows = rowsRef.current;
      const toRemove: MkAnnotation[] = [];

      for (const [id, annotation] of owned) {
        const row = nextRows.get(id);
        const prev = prevRows.get(id);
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
          prev.color === row.color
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
        const annotation = new mk.Annotation(
          new mk.Coordinate(row.lat, row.lng),
          () => createPlansMarkerElement(label, color),
          {
            calloutEnabled: false,
            draggable: false,
            displayPriority: mk.Annotation?.DisplayPriority?.Default,
            anchorOffset: new DOMPoint(0, -DOT_CENTER_TO_ANCHOR_Y),
            data: { planMarker: id },
          },
        );
        owned.set(id, annotation);
        toAdd.push(annotation);
      }

      if (toAdd.length > 0) addAllToMap(map, toAdd);
      rowsRef.current = nextRows;
    };

    onMapkitMapReady = syncAnnotations;
    syncAnnotations();

    return () => {
      onMapkitMapReady = null;
      const map = mapkitMapRef.current;
      const all = [...annotationsRef.current.values()];
      if (map) removeAllFromMap(map, all);
      annotationsRef.current.clear();
      rowsRef.current.clear();
    };
  }, [mapkitFailed, visible]);

  return null;
}