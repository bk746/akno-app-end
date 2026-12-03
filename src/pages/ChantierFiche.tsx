import { useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import { useSheetGesture } from "../components/AppleSheet/useSheetGesture";
import "../components/AppleSheet/AppleSheet.css";
import { getStatus, type Chantier } from "../store/chantiers";
import "./ChantierFiche.css";

const FICHE_STATUS_COLOR = {
  "En cours": "#007AFF",
  "En retard": "#FF9500",
  "À venir": "#8E8E93",
} as const;

type FicheStatus = keyof typeof FICHE_STATUS_COLOR;

function cityFromAdresse(adresse: string) {
  const parts = adresse.split(",").map((s) => s.trim());
  if (parts.length < 2) return adresse.trim();
  const last = parts[parts.length - 1] ?? "";
  const city = last.replace(/^\d{5}\s*/, "").trim();
  return city || last;
}

function clientCityLine(chantier: Chantier) {
  const city = cityFromAdresse(chantier.adresse || chantier.address);
  return `${chantier.client} · ${city}`;
}

export type ChantierFicheProps = {
  chantier: Chantier;
  onClose: () => void;
};

export function ChantierFiche({ chantier, onClose }: ChantierFicheProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const sheetHeaderRef = useRef<HTMLElement>(null);
  const topBarFallbackRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    const header = sheetHeaderRef.current;
    if (!sheet || !header) return;

    const syncHeaderHeight = () => {
      sheet.style.setProperty(
        "--sheet-header-height",
        `${header.offsetHeight}px`,
      );
    };

    syncHeaderHeight();
    const observer = new ResizeObserver(syncHeaderHeight);
    observer.observe(header);
    return () => observer.disconnect();
  }, [chantier.id]);

  useSheetGesture({
    sheetRef,
    veilRef,
    contentRef,
    topBarRef: topBarFallbackRef,
    initialSnap: "mid",
  });

  const status = getStatus(chantier);
  const color =
    status in FICHE_STATUS_COLOR
      ? FICHE_STATUS_COLOR[status as FicheStatus]
      : FICHE_STATUS_COLOR["À venir"];
  const pct = Math.min(100, Math.max(0, chantier.progress));

  return (
    <div className="chantier-fiche-layer" aria-hidden={false}>
      <div ref={veilRef} className="sheet-veil chantier-fiche-layer__veil" />
      <div ref={sheetRef} className="sheet chantier-fiche-sheet">
        <header ref={sheetHeaderRef} className="sheet-header chantier-fiche-sheet__header">
          <div className="sheet-grabber">
            <div className="sheet-handle" />
          </div>
          <div className="chantier-fiche__head">
            <div className="chantier-fiche__head-text">
              <h2 className="chantier-fiche__title">{chantier.title}</h2>
              <p className="chantier-fiche__meta">{clientCityLine(chantier)}</p>
              <span className="chantier-fiche__badge" style={{ color }}>
                {status}
              </span>
            </div>
            <button
              type="button"
              className="chantier-fiche__close"
              aria-label="Fermer la fiche"
              onPointerUp={(e) => {
                e.stopPropagation();
                onClose();
              }}
            >
              <span className="chantier-fiche__close-disc" aria-hidden>
                <X size={16} strokeWidth={2.5} />
              </span>
            </button>
          </div>
        </header>
        <div
          ref={contentRef}
          className="sheet-content sheet-content--locked chantier-fiche-sheet__content"
        >
          <FicheProgressSection pct={pct} color={color} />
        </div>
      </div>
    </div>
  );
}

function FicheProgressSection({ pct, color }: { pct: number; color: string }) {
  return (
    <section className="chantier-fiche__progress">
      <div className="chantier-fiche__progress-row">
        <span className="chantier-fiche__progress-label">Avancement</span>
        <span className="chantier-fiche__progress-pct">{pct} %</span>
      </div>
      <div className="chantier-fiche__track" aria-hidden>
        <span
          className="chantier-fiche__fill"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
    </section>
  );
}