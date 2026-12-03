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

type MapkitMapLike = {
  convertCoordinateToPoint?: (
    coord: unknown,
  ) => { x: number; y: number };
  convertCoordinateToPointOnPage?: (
    coord: unknown,
  ) => { x: number; y: number };
};

let mapkitMapRef: { current: MapkitMapLike | null } = { current: null };

let mapkitCaptureHooksInstalled = false;

function adoptMapkitMap(candidate: unknown) {
  if (
    candidate &&
    typeof candidate === "object" &&
    (typeof (candidate as MapkitMapLike).convertCoordinateToPoint === "function" ||
      typeof (candidate as MapkitMapLike).convertCoordinateToPointOnPage ===
        "function")
  ) {
    mapkitMapRef.current = candidate as MapkitMapLike;
  }
}

function shortChantierLabel(title: string) {
  const t = title.trim();
  if (t.length <= 14) return t;
  return `${t.slice(0, 13)}…`;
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
    addEventListener?: (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => void;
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

  const captureOnCall = (name: string) => {
    const orig = proto[name];
    if (typeof orig !== "function") return;
    proto[name] = function (this: unknown, ...args: unknown[]) {
      adoptMapkitMap(this);
      return (orig as (...a: unknown[]) => unknown).apply(this, args);
    };
  };

  captureOnCall("convertCoordinateToPoint");
  captureOnCall("convertCoordinateToPointOnPage");
  captureOnCall("setCenterAnimated");
  captureOnCall("setRegionAnimated");
}

function scheduleMapkitCaptureHooks() {
  patchMapkitMapCapture();
  if (window.mapkit?.Map) return;
  let n = 0;
  const tick = () => {
    patchMapkitMapCapture();
    if (window.mapkit?.Map || n++ > 120) window.clearInterval(timer);
  };
  const timer = window.setInterval(tick, 250);
}

scheduleMapkitCaptureHooks();

function captureMapkitFromEvent(e: Event) {
  adoptMapkitMap(e.target);
}

function chantierCoords(
  c: Chantier,
): { lat: number; lng: number } | null {
  const lat = c.lat;
  const lng = c.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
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
    const map = mapkitMapRef.current;
    const mk = window.mapkit;
    if (!map || !mk?.Coordinate) return null;
    const coord = new mk.Coordinate(lat, lng);

    if (typeof map.convertCoordinateToPoint === "function") {
      const local = map.convertCoordinateToPoint(coord);
      if (
        local &&
        Number.isFinite(local.x) &&
        Number.isFinite(local.y)
      ) {
        return { x: local.x, y: local.y };
      }
    }

    if (typeof map.convertCoordinateToPointOnPage === "function") {
      const pagePt = map.convertCoordinateToPointOnPage(coord);
      const rootRect = root.getBoundingClientRect();
      return {
        x: pagePt.x - rootRect.left,
        y: pagePt.y - rootRect.top,
      };
    }

    return null;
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
        if (!(status in MARKER_STATUS_COLOR)) return false;
        return chantierCoords(c) !== null;
      }),
    [chantiers],
  );

  const updatePositions = useCallback(() => {
    const root = mapRootRef.current;
    if (!root) return;
    patchMapkitMapCapture();
    const next = new Map<string, Point>();
    for (const c of visible) {
      const coords = chantierCoords(c);
      if (!coords) continue;
      const pt = projectChantier(
        root,
        !mapkitFailed,
        coords.lat,
        coords.lng,
      );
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
    const root = mapRootRef.current;
    if (!root) return undefined;

    const onRegionFromRoot = (e: Event) => {
      captureMapkitFromEvent(e);
      updatePositions();
    };

    updatePositions();
    root.addEventListener("region-change-end", onRegionFromRoot, true);
    root.addEventListener("region-change-start", onRegionFromRoot, true);

    const leaflet = mapkitFailed ? getLeafletMap(root) : null;

    const onLeafletMove = () => updatePositions();

    document.addEventListener("region-change-end", onRegionFromRoot);
    leaflet?.on("move", onLeafletMove);
    leaflet?.on("zoom", onLeafletMove);
    leaflet?.on("zoomend", onLeafletMove);

    const raf = requestAnimationFrame(updatePositions);
    const timer = window.setInterval(updatePositions, 400);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(timer);
      root.removeEventListener("region-change-end", onRegionFromRoot, true);
      root.removeEventListener("region-change-start", onRegionFromRoot, true);
      document.removeEventListener("region-change-end", onRegionFromRoot);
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