import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./ChantierMap.css";

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const CENTER: [number, number] = [6.1294, 45.8992];
const ZOOM = 12;

export function ChantierMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [attribOpen, setAttribOpen] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = new maplibregl.Map({
      container,
      style: STYLE_URL,
      center: CENTER,
      zoom: ZOOM,
      pixelRatio: window.devicePixelRatio,
      attributionControl: false,
      dragRotate: false,
    });

    mapRef.current = map;

    map.on("load", () => {
      map.touchZoomRotate.disableRotation();
    });

    const onResize = () => {
      map.resize();
    };
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  return (
    <>
      <div ref={containerRef} className="chantier-map" aria-hidden />
      <div className="chantier-map__top-fade" aria-hidden />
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
        <div className="chantier-map__attrib-panel" role="dialog" aria-label="Attribution">
          <p>
            ©{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener noreferrer"
            >
              OpenStreetMap
            </a>{" "}
            ·{" "}
            <a
              href="https://openfreemap.org"
              target="_blank"
              rel="noopener noreferrer"
            >
              OpenFreeMap
            </a>
          </p>
        </div>
      ) : null}
    </>
  );
}