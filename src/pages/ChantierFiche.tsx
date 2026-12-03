import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { Navigation, X } from "lucide-react";
import { useSheetGesture } from "../components/AppleSheet/useSheetGesture";
import "../components/AppleSheet/AppleSheet.css";
import { getStatus, type Chantier } from "../store/chantiers";
import {
  memberFullName,
  memberInitials,
  useTeam,
  type TeamMember,
} from "../store/team";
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

function formatChantierDay(iso: string | undefined): string {
  if (!iso?.trim()) return "—";
  const t = new Date(`${iso}T12:00:00`).getTime();
  if (Number.isNaN(t)) return "—";
  return new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function chantierAddress(chantier: Chantier): string {
  const raw = (chantier.adresse || chantier.address || "").trim();
  return raw || "—";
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
  const { members } = useTeam();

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
  const address = chantierAddress(chantier);
  const addressForMaps = (chantier.adresse || chantier.address || "").trim();

  const teamMembers = useMemo(() => {
    const ids =
      chantier.equipe?.length > 0
        ? chantier.equipe
        : (chantier.employeeIds ?? []);
    const resolved: TeamMember[] = [];
    for (const id of ids) {
      const m = members.find((member) => member.id === id);
      if (m) resolved.push(m);
    }
    return resolved;
  }, [chantier.employeeIds, chantier.equipe, members]);

  const openItineraire = () => {
    if (!addressForMaps) return;
    window.open(
      `https://maps.apple.com/?daddr=${encodeURIComponent(addressForMaps)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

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
          className="sheet-content chantier-fiche-sheet__content"
        >
          <div className="chantier-fiche__body">
            <FicheProgressSection pct={pct} color={color} />

            <FicheSection title="Adresse">
              <div className="chantier-fiche__group">
                <div className="chantier-fiche__row chantier-fiche__row--static">
                  <span className="chantier-fiche__address">{address}</span>
                </div>
                <button
                  type="button"
                  className="chantier-fiche__row chantier-fiche__row--action"
                  disabled={!addressForMaps}
                  onClick={openItineraire}
                >
                  <span className="chantier-fiche__action-label">
                    <Navigation
                      size={17}
                      strokeWidth={2.2}
                      aria-hidden
                    />
                    Itinéraire
                  </span>
                </button>
              </div>
            </FicheSection>

            <FicheSection title="Dates">
              <div className="chantier-fiche__group">
                <div className="chantier-fiche__row chantier-fiche__row--value">
                  <span className="chantier-fiche__label">Début</span>
                  <span className="chantier-fiche__value">
                    {formatChantierDay(chantier.startDate)}
                  </span>
                </div>
                <div className="chantier-fiche__row chantier-fiche__row--value">
                  <span className="chantier-fiche__label">Fin prévue</span>
                  <span className="chantier-fiche__value">
                    {formatChantierDay(chantier.endDate)}
                  </span>
                </div>
              </div>
            </FicheSection>

            <FicheSection title="Équipe">
              <div className="chantier-fiche__group">
                {teamMembers.length === 0 ? (
                  <div className="chantier-fiche__row chantier-fiche__row--static">
                    <span className="chantier-fiche__muted">—</span>
                  </div>
                ) : (
                  teamMembers.map((m) => (
                    <div
                      key={m.id}
                      className="chantier-fiche__row chantier-fiche__row--team"
                    >
                      <span
                        className="chantier-fiche__avatar"
                        style={{ backgroundColor: m.color }}
                        aria-hidden
                      >
                        {memberInitials(m)}
                      </span>
                      <span className="chantier-fiche__team-text">
                        <span className="chantier-fiche__team-name">
                          {memberFullName(m)}
                        </span>
                        <span className="chantier-fiche__team-role">
                          {m.role?.trim() || "—"}
                        </span>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </FicheSection>
          </div>
        </div>
      </div>
    </div>
  );
}

function FicheSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="chantier-fiche__section">
      <h3 className="chantier-fiche__section-title">{title}</h3>
      {children}
    </section>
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