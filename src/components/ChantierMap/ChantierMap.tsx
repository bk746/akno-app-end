import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Layers } from "lucide-react";
import * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Chantier } from "../../store/chantiers";
import { CHANTIER_STATUS_COLOR } from "../../store/chantiers";
import "./ChantierMap.css";

const PLAN_RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    plan: {
      type: "raster",
      tileSize: 256,
      maxzoom: 19,
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      ],
    },
  },
  layers: [{ id: "plan", type: "raster", source: "plan" }],
};

const ESRI_RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    sat: {
      type: "raster",
      tileSize: 256,
      maxzoom: 19,
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
    },
    labels: {
      type: "raster",
      tileSize: 256,
      maxzoom: 19,
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      ],
    },
  },
  layers: [
    { id: "sat", type: "raster", source: "sat" },
    { id: "labels", type: "raster", source: "labels" },
  ],
};

type BasemapMode = "plan" | "satellite";

const DEFAULT_CENTER: [number, number] = [6.1294, 45.8992];
const DEFAULT_ZOOM = 12;

function sheetBottomPaddingPx() {
  return Math.round(window.innerHeight * 0.35 + 24);
}

function hardHatSvg(size = 16) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "#fff");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const path = document.createElementNS(ns, "path");
  path.setAttribute(
    "d",
    "M2 18a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v2z",
  );
  const path2 = document.createElementNS(ns, "path");
  path2.setAttribute("d", "M10 10V5a2 2 0 0 1 4 0v5");
  const path3 = document.createElementNS(ns, "path");
  path3.setAttribute("d", "M4 15v-3a8 8 0 0 1 16 0v3");
  svg.append(path, path2, path3);
  return svg;
}

function createPinElement(chantier: Chantier, selected: boolean) {
  const root = document.createElement("button");
  root.type = "button";
  root.className = `chantier-pin chantier-pin--${statusClass(chantier.status)}${
    selected ? " chantier-pin--selected" : ""
  }`;
  root.style.setProperty(
    "--pin-color",
    CHANTIER_STATUS_COLOR[chantier.status],
  );
  root.setAttribute("aria-label", chantier.title);

  if (chantier.status === "En cours") {
    const pulse = document.createElement("span");
    pulse.className = "chantier-pin__pulse-dot";
    pulse.setAttribute("aria-hidden", "true");
    root.appendChild(pulse);
  }

  const drop = document.createElement("span");
  drop.className = "chantier-pin__drop";
  drop.appendChild(hardHatSvg(16));
  root.appendChild(drop);

  const shadow = document.createElement("span");
  shadow.className = "chantier-pin__shadow";
  shadow.setAttribute("aria-hidden", "true");
  root.appendChild(shadow);

  return root;
}

function statusClass(status: Chantier["status"]) {
  if (status === "En cours") return "en-cours";
  if (status === "À venir") return "a-venir";
  return "termine";
}

function styleForMode(mode: BasemapMode) {
  return mode === "plan" ? PLAN_RASTER_STYLE : ESRI_RASTER_STYLE;
}

export type ChantierMapHandle = {
  flyToChantier: (c: Chantier, zoom?: number) => void;
  fitAllChantiers: (items: Chantier[]) => void;
};

export type ChantierMapProps = {
  chantiers: Chantier[];
  selectedId?: string | null;
  onPinClick: (id: string) => void;
};

export const ChantierMap = forwardRef<ChantierMapHandle, ChantierMapProps>(
  function ChantierMap({ chantiers, selectedId = null, onPinClick }, ref) {
    const rootRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const markersRef = useRef<maplibregl.Marker[]>([]);
    const fittedRef = useRef(false);
    const onPinClickRef = useRef(onPinClick);
    const [attribOpen, setAttribOpen] = useState(false);
    const [basemap, setBasemap] = useState<BasemapMode>("plan");
    const skipBasemapEffect = useRef(true);

    useEffect(() => {
      onPinClickRef.current = onPinClick;
    }, [onPinClick]);

    const flyToChantier = (c: Chantier, zoom = 15) => {
      const map = mapRef.current;
      if (!map) return;
      map.flyTo({
        center: [c.lng, c.lat],
        zoom,
        essential: true,
      });
    };

    const fitAllChantiers = (items: Chantier[]) => {
      const map = mapRef.current;
      if (!map || items.length === 0) return;
      if (items.length === 1) {
        flyToChantier(items[0], 13);
        return;
      }
      const bounds = new maplibregl.LngLatBounds();
      for (const c of items) {
        bounds.extend([c.lng, c.lat]);
      }
      map.fitBounds(bounds, {
        padding: {
          top: 100,
          left: 48,
          right: 48,
          bottom: sheetBottomPaddingPx(),
        },
        maxZoom: 13,
        essential: true,
      });
    };

    const syncMarkers = useCallback(() => {
      const map = mapRef.current;
      if (!map) return;

      for (const m of markersRef.current) m.remove();
      markersRef.current = [];

      for (const c of chantiers) {
        const el = createPinElement(c, c.id === selectedId);
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          onPinClickRef.current(c.id);
        });
        const marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
          .setLngLat([c.lng, c.lat])
          .addTo(map);
        markersRef.current.push(marker);
      }
    }, [chantiers, selectedId]);

    useImperativeHandle(ref, () => ({
      flyToChantier,
      fitAllChantiers,
    }));

    useEffect(() => {
      const container = containerRef.current;
      const root = rootRef.current;
      if (!container || !root || mapRef.current) return;

      const map = new maplibregl.Map({
        container,
        style: styleForMode("plan"),
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        pixelRatio: window.devicePixelRatio,
        attributionControl: false,
        dragRotate: false,
      });

      mapRef.current = map;

      map.on("error", (e) => {
        console.error("map", e);
      });

      map.on("load", () => {
        map.resize();
        map.touchZoomRotate.disableRotation();
        syncMarkers();
        if (!fittedRef.current && chantiers.length > 0) {
          fittedRef.current = true;
          fitAllChantiers(chantiers);
        }
      });

      const ro = new ResizeObserver(() => {
        map.resize();
      });
      ro.observe(root);

      return () => {
        ro.disconnect();
        for (const m of markersRef.current) m.remove();
        markersRef.current = [];
        map.remove();
        mapRef.current = null;
        fittedRef.current = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- map instance unique
    }, []);

    useEffect(() => {
      if (skipBasemapEffect.current) {
        skipBasemapEffect.current = false;
        return;
      }
      const map = mapRef.current;
      if (!map) return;
      map.setStyle(styleForMode(basemap));
      map.once("style.load", () => {
        map.resize();
        map.touchZoomRotate.disableRotation();
        syncMarkers();
      });
    }, [basemap, syncMarkers]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map || !map.isStyleLoaded()) return;
      syncMarkers();
    }, [syncMarkers]);

    const attributionText =
      basemap === "plan"
        ? "Esri, HERE, Garmin, © OpenStreetMap"
        : "Esri, Maxar, Earthstar Geographics";

    const toggleBasemap = () => {
      setBasemap((m) => (m === "plan" ? "satellite" : "plan"));
    };

    return (
      <>
        <div ref={rootRef} className="chantier-map-root">
          <div ref={containerRef} className="chantier-map__canvas" aria-hidden />
        </div>
        <button
          type="button"
          className="chantier-map__layers-btn"
          aria-label={basemap === "plan" ? "Passer en vue Satellite" : "Passer en vue Plan"}
          onClick={toggleBasemap}
        >
          <Layers size={20} strokeWidth={2} aria-hidden />
        </button>
        <button
          type="button"
          className="chantier-map__attrib-btn"
          aria-label="Attribution carte"
          aria-expanded={attribOpen}
          onClick={() => setAttribOpen((o) => !o)}
        >
          i
        </button>
        {attribOpen ? (
          <div
            className="chantier-map__attrib-panel"
            role="dialog"
            aria-label="Attribution"
          >
            <p>{attributionText}</p>
          </div>
        ) : null}
      </>
    );
  },
);