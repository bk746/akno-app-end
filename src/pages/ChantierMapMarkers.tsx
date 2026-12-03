import { motion, useReducedMotion } from "motion/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { getStatus, type Chantier } from "../store/chantiers";

const MARKER_STATUS_COLOR = {
  "En cours": "#007AFF",
  "En retard": "#FF9500",
  "À venir": "#8E8E93",
} as const;

type MarkerStatus = keyof typeof MARKER_STATUS_COLOR;

type Point = { x: number; y: number };

let mapkitMapRef: { current: unknown | null } = { current: null };

function shortChantierLabel(title: string) {
  const t = title.trim();
  if (t.length <= 14) return t;
  return `${t.slice(0, 13)}…`;
}

function patchMapkitMapCapture() {
  const w = window as typeof window & { mapkit?: { Map?: unknown } };
  const mk = w.mapkit;
  if (!mk?.Map || (mk.Map as { __aknoChantierPatched?: boolean }).__aknoChantierPatched)
    return;

  const Orig = mk.Map as new (...args: unknown[]) => unknown;
  function PatchedMap(this: unknown, ...args: unknown[]) {
    const m = new Orig(...args);
    mapkitMapRef.current = m;
    return m;
  }
  PatchedMap.prototype = Orig.prototype;
  Object.setPrototypeOf(PatchedMap, Orig);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mk as any).Map = PatchedMap;
  (mk.Map as { __aknoChantierPatched?: boolean }).__aknoChantierPatched = true;
}

patchMapkitMapCapture();

function captureMapkitFromEvent(e: Event) {
  const t = e.target as { convertCoordinateToPointOnPage?: unknown } | null;
  if (t && typeof t.convertCoordinateToPointOnPage === "function") {
    mapkitMapRef.current = t;
  }
}

function getLeafletMap(root: HTMLElement): import("leaflet").Map | null {
  const el = root.querySelector(".leaflet-container") as
    | (HTMLElement & { _leaflet_map?: import("leaflet").Map })
    | null;
  if (!el?._leaflet_map) return null;
  return el._leaflet_map;
}

function projectChantier(
  root: HTMLElement,
  mapkit: boolean,
  lat: number,
  lng: number,
): Point | null {
  if (mapkit) {
    const map = mapkitMapRef.current as {
      convertCoordinateToPointOnPage?: (c: unknown) => { x: number; y: number };
    } | null;
    const mk = (window as typeof window & { mapkit?: { Coordinate?: new (lat: number, lng: number) => unknown } }).mapkit;
    if (!map?.convertCoordinateToPointOnPage || !mk?.Coordinate) return null;
    const pagePt = map.convertCoordinateToPointOnPage(new mk.Coordinate(lat, lng));
    const rootRect = root.getBoundingClientRect();
    return {
      x: pagePt.x - rootRect.left,
      y: pagePt.y - rootRect.top,
    };
  }
  const leaflet = getLeafletMap(root);
  if (!leaflet) return null;
  const p = leaflet.latLngToContainerPoint([lat, lng]);
  return { x: p.x, y: p.y };
}

function HelmetIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#fff"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5" />
      <path d="M14 6a6 6 0 0 1 6 6v3" />
      <path d="M4 15v-3a6 6 0 0 1 6-6" />
      <rect x="2" y="15" width="20" height="4" rx="1" fill="#fff" stroke="none" />
    </svg>
  );
}

type SingleMarkerProps = {
  id: string;
  label: string;
  color: string;
  point: Point;
  animateIn: boolean;
};

function ChantierMarkerPin({
  id,
  label,
  color,
  point,
  animateIn,
}: SingleMarkerProps) {
  const reduced = useReducedMotion();

  const body = (
    <div className="chantier-plans-marker__anchor">
      <div
        className="chantier-plans-marker__dot"
        style={{ backgroundColor: color }}
      >
        <HelmetIcon />
      </div>
      <span className="chantier-plans-marker__label">{label}</span>
    </div>
  );

  return (
    <div
      className="chantier-plans-marker"
      style={{ left: point.x, top: point.y }}
      data-chantier-id={id}
      aria-hidden
    >
      {animateIn && !reduced ? (
        <motion.div
          className="chantier-plans-marker__motion"
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: "spring", stiffness: 400, damping: 35 }}
        >
          {body}
        </motion.div>
      ) : (
        <div className="chantier-plans-marker__motion">{body}</div>
      )}
    </div>
  );
}

export type ChantierMapMarkersProps = {
  mapRootRef: RefObject<HTMLDivElement | null>;
  chantiers: Chantier[];
  mapkitFailed: boolean;
};

export function ChantierMapMarkers({
  mapRootRef,
  chantiers,
  mapkitFailed,
}: ChantierMapMarkersProps) {
  const [positions, setPositions] = useState<Map<string, Point>>(new Map());
  const animateOnceRef = useRef(false);
  const shouldAnimate = !animateOnceRef.current;

  useEffect(() => {
    animateOnceRef.current = true;
  }, []);

  const visible = useMemo(
    () =>
      chantiers.filter((c) => {
        const status = getStatus(c);
        if (status === "Terminé") return false;
        return status in MARKER_STATUS_COLOR;
      }),
    [chantiers],
  );

  const updatePositions = useCallback(() => {
    const root = mapRootRef.current;
    if (!root) return;
    const next = new Map<string, Point>();
    for (const c of visible) {
      const pt = projectChantier(root, !mapkitFailed, c.lat, c.lng);
      if (pt) next.set(c.id, pt);
    }
    setPositions(next);
  }, [mapRootRef, mapkitFailed, visible]);

  useEffect(() => {
    patchMapkitMapCapture();
    document.addEventListener("region-change-end", captureMapkitFromEvent, true);
    document.addEventListener("region-change-start", captureMapkitFromEvent, true);
    return () => {
      document.removeEventListener("region-change-end", captureMapkitFromEvent, true);
      document.removeEventListener(
        "region-change-start",
        captureMapkitFromEvent,
        true,
      );
    };
  }, []);

  useEffect(() => {
    updatePositions();
    const root = mapRootRef.current;
    const leaflet = root && mapkitFailed ? getLeafletMap(root) : null;

    const onMapkitRegion = () => updatePositions();
    const onLeafletMove = () => updatePositions();

    document.addEventListener("region-change-end", onMapkitRegion);
    leaflet?.on("move", onLeafletMove);
    leaflet?.on("zoom", onLeafletMove);
    leaflet?.on("zoomend", onLeafletMove);
    const raf = requestAnimationFrame(updatePositions);
    const timer = window.setInterval(updatePositions, 500);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(timer);
      document.removeEventListener("region-change-end", onMapkitRegion);
      leaflet?.off("move", onLeafletMove);
      leaflet?.off("zoom", onLeafletMove);
      leaflet?.off("zoomend", onLeafletMove);
    };
  }, [mapkitFailed, mapRootRef, updatePositions]);

  return (
    <div className="chantier-plans-markers" aria-hidden>
      {visible.map((c) => {
        const point = positions.get(c.id);
        if (!point) return null;
        const status = getStatus(c) as MarkerStatus;
        const color =
          MARKER_STATUS_COLOR[status] ?? MARKER_STATUS_COLOR["À venir"];
        return (
          <ChantierMarkerPin
            key={c.id}
            id={c.id}
            label={shortChantierLabel(c.title)}
            color={color}
            point={point}
            animateIn={shouldAnimate}
          />
        );
      })}
    </div>
  );
}