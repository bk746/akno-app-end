import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { MapApi, MapItem, MapLayer } from "./ChMap";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    mapkit?: any;
  }
}

const MAPKIT_SRC = "https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.js";
const LOAD_TIMEOUT_MS = 8000;

const HELMET_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M14 6a6 6 0 0 1 6 6v3"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><rect x="2" y="15" width="20" height="4" rx="1" fill="#fff"/></svg>`;
const HELMET_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(HELMET_SVG)}`;

let mapkitReady: Promise<any> | null = null;

function loadMapkit(): Promise<any> {
  if (mapkitReady) return mapkitReady;
  mapkitReady = new Promise((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error("MapKit timeout")),
      LOAD_TIMEOUT_MS,
    );
    const fail = (err: unknown) => {
      window.clearTimeout(timer);
      reject(err);
    };

    const init = () => {
      const mk = window.mapkit;
      if (!mk) {
        fail(new Error("MapKit absent"));
        return;
      }
      mk.addEventListener("error", (e: any) => fail(new Error(e?.status ?? "MapKit error")));
      mk.addEventListener("configuration-change", (e: any) => {
        if (e?.status === "Initialized" || e?.status === "Refreshed") {
          window.clearTimeout(timer);
          resolve(mk);
        }
      });
      mk.init({
        language: "fr",
        authorizationCallback: (done: (token: string) => void) => {
          fetch("/api/mapkit-token", { cache: "no-store" })
            .then((r) => {
              if (!r.ok) throw new Error(`token ${r.status}`);
              return r.text();
            })
            .then(done)
            .catch(fail);
        },
      });
    };

    if (window.mapkit) {
      init();
      return;
    }
    const script = document.createElement("script");
    script.src = MAPKIT_SRC;
    script.crossOrigin = "anonymous";
    script.async = true;
    script.onload = init;
    script.onerror = () => fail(new Error("MapKit script"));
    document.head.appendChild(script);
  });
  mapkitReady.catch(() => {
    mapkitReady = null;
  });
  return mapkitReady;
}

function degPerPixel(zoom: number) {
  return 360 / (256 * 2 ** zoom);
}

type Props = {
  items: MapItem[];
  selected: string | null;
  layer: MapLayer;
  me: { lat: number; lng: number; acc?: number } | null;
  initial: { lat: number; lng: number; zoom: number };
  onSelect: (id: string) => void;
  onLongPress?: (lat: number, lng: number) => void;
  onMoveStart?: () => void;
  draft?: { lat: number; lng: number } | null;
  className?: string;
  onUnavailable?: () => void;
};

const AppleMap = forwardRef<MapApi, Props>(function AppleMap(
  { items, selected, layer, initial, onSelect, onMoveStart, className = "", onUnavailable },
  ref,
) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const annotations = useRef(new Map<string, any>());
  const pending = useRef<((m: any) => void)[]>([]);
  const cb = useRef({ onSelect, onMoveStart, onUnavailable });
  cb.current = { onSelect, onMoveStart, onUnavailable };
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const run = (fn: (m: any) => void) => {
    if (map.current) fn(map.current);
    else pending.current.push(fn);
  };

  const setView = (m: any, lat: number, lng: number, zoom: number, offsetY: number, animate: boolean) => {
    const mk = window.mapkit;
    const h = el.current?.clientHeight || window.innerHeight;
    const w = el.current?.clientWidth || window.innerWidth;
    const dpp = degPerPixel(zoom);
    const latDpp = dpp * Math.cos((lat * Math.PI) / 180);
    const center = new mk.Coordinate(lat - offsetY * latDpp, lng);
    const span = new mk.CoordinateSpan(latDpp * h, dpp * w);
    m.setRegionAnimated(new mk.CoordinateRegion(center, span), animate);
  };

  useImperativeHandle(ref, () => ({
    flyTo: (lat, lng, o = {}) =>
      run((m) => setView(m, lat, lng, Math.round(o.zoom ?? 15), o.offsetY || 0, !o.instant)),
    fit: (pts, pad = { top: 140, bottom: 260 }) =>
      run((m) => {
        if (!pts.length) return;
        if (pts.length === 1) {
          setView(m, pts[0].lat, pts[0].lng, 15, 0, false);
          return;
        }
        const mk = window.mapkit;
        const lats = pts.map((p) => p.lat);
        const lngs = pts.map((p) => p.lng);
        const north = Math.max(...lats);
        const south = Math.min(...lats);
        const east = Math.max(...lngs);
        const west = Math.min(...lngs);
        const h = el.current?.clientHeight || window.innerHeight;
        const w = el.current?.clientWidth || window.innerWidth;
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
    view: (lat, lng, zoom) => run((m) => setView(m, lat, lng, zoom, 0, false)),
    zoom: () => {
      const m = map.current;
      if (!m) return initial.zoom;
      const w = el.current?.clientWidth || window.innerWidth;
      return Math.log2((360 * w) / (256 * m.region.span.longitudeDelta));
    },
  }), [initial.zoom]);

  useEffect(() => {
    let cancelled = false;
    loadMapkit()
      .then((mk) => {
        if (cancelled || !el.current) return;
        const m = new mk.Map(el.current, {
          colorScheme: mk.Map.ColorSchemes.Light,
          mapType: layer === "sat" ? mk.Map.MapTypes.Satellite : mk.Map.MapTypes.Standard,
          showsCompass: mk.FeatureVisibility.Hidden,
          showsZoomControl: false,
          showsMapTypeControl: false,
          showsScale: mk.FeatureVisibility.Hidden,
          isRotationEnabled: false,
        });
        map.current = m;
        setView(m, initial.lat, initial.lng, initial.zoom, 0, false);
        m.addEventListener("select", (e: any) => {
          const id = e?.annotation?.data?.id;
          if (id && id !== selectedRef.current) cb.current.onSelect(id);
        });
        m.addEventListener("region-change-start", () => cb.current.onMoveStart?.());
        const queue = pending.current;
        pending.current = [];
        for (const fn of queue) fn(m);
      })
      .catch((err) => {
        console.error("mapkit", err);
        if (!cancelled) cb.current.onUnavailable?.();
      });
    return () => {
      cancelled = true;
      map.current?.destroy();
      map.current = null;
      annotations.current.clear();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    run((m) => {
      const mk = window.mapkit;
      m.mapType = layer === "sat" ? mk.Map.MapTypes.Satellite : mk.Map.MapTypes.Standard;
    });
  }, [layer]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    run((m) => {
      const mk = window.mapkit;
      const seen = new Set<string>();
      for (const it of items) {
        seen.add(it.id);
        const coord = new mk.Coordinate(it.lat, it.lng);
        let a = annotations.current.get(it.id);
        if (a) {
          a.coordinate = coord;
          a.color = it.color;
          a.title = it.label;
        } else {
          a = new mk.MarkerAnnotation(coord, {
            color: it.color,
            title: it.label,
            glyphText: "",
            glyphImage: { 1: HELMET_URL, 2: HELMET_URL, 3: HELMET_URL },
            data: { id: it.id },
          });
          m.addAnnotation(a);
          annotations.current.set(it.id, a);
        }
      }
      for (const [id, a] of annotations.current) {
        if (!seen.has(id)) {
          m.removeAnnotation(a);
          annotations.current.delete(id);
        }
      }
      const sel = selected ? annotations.current.get(selected) : null;
      if (sel && !sel.selected) sel.selected = true;
      if (!sel && m.selectedAnnotation) m.selectedAnnotation = null;
    });
  }, [items, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={el}
      className={`ch-map ${className}`}
      role="application"
      aria-label="Carte des chantiers"
    />
  );
});

export default AppleMap;
