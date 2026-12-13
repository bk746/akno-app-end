import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { createPortal } from "react-dom";
import { ModalSheet } from "../ModalSheet/ModalSheet";
import "../NewChantier/NewChantier.css";
import {
  NewChantier,
  type NewChantierDraft,
} from "../NewChantier/NewChantier";
import {
  Camera,
  ChevronRight,
  FileText,
  MapPin,
  Navigation,
  Phone,
  Plus,
  Receipt,
  Share,
  User,
  Calendar,
  Check,
  Circle,
  MessageCircle,
  X,
} from "lucide-react";
import { ReglageChamp } from "../Facturation/ReglageChamp";
import {
  ChantierSaveErrorToast,
  useChantierDocumentsUi,
  useItinerarySheet,
} from "./ChantierFicheExtras";
import { openSms } from "./chantierLinks";
import { hapticTap } from "../ClientFiche/haptics";
import {
  CHANTIER_STATUS_COLOR,
  getStatus,
  photoUploadFailureMessage,
  resolveChantierStatus,
  STATUT_TERMINE_ID,
  useChantiers,
  type ChantierEvent,
  type JournalEntry,
  type Chantier,
  type ChantierDocument,
  type ChantierDocumentStatus,
  type ChantierPhoto,
  type ChantierPhotoPhase,
  type ChantierPointage,
  type PointageSaveInput,
  type ChantierChecklistItem,
} from "../../store/chantiers";
import {
  chantierAvancementPercent,
  checklistProgress,
  uncheckedChecklistCount,
} from "../../store/checklist";
import {
  readChantierReglages,
  useChantierReglages,
} from "../../store/chantierReglages";
import { supabase } from "../../lib/supabase";
import { api } from "../../lib/accountApi";
// AD-74 · rapport PDF (jsPDF) chargé à la demande : hors bundle de démarrage.
const loadRapportPdf = () => import("../../lib/chantierRapportPdf");
import {
  formatPointageDayShort,
  formatPointageDuration,
  summarizeChantierPointages,
} from "../../store/pointages";
import {
  memberFullName,
  memberInitials,
  useTeam,
  type TeamMember,
} from "../../store/team";
import { fmtDate, fmtTime, fmtNumber } from "../../lib/intlCache";

function progressBarColor(status: ReturnType<typeof getStatus>): string {
  if (status === "En retard") return "#FF3B30";
  if (status === "Terminé") return "#34C759";
  return "#007AFF";
}

function formatRange(start: string, end: string) {
  const fmt = (iso: string) =>
    fmtDate(new Date(`${iso}T12:00:00`), "fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  return `${fmt(start)} → ${fmt(end)}`;
}

function formatRangeShort(start: string, end: string) {
  const fmt = (iso: string) =>
    fmtDate(new Date(`${iso}T12:00:00`), "fr-FR", {
      day: "numeric",
      month: "short",
    });
  return `${fmt(start)} → ${fmt(end)}`;
}

function geocodeAddress(
  address: string,
): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (window as any).mapkit;
    if (!mk?.Geocoder) {
      resolve(null);
      return;
    }
    const timer = window.setTimeout(() => resolve(null), 6000);
    try {
      new mk.Geocoder({ language: "fr-FR" }).lookup(
        address,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (error: unknown, data: any) => {
          window.clearTimeout(timer);
          const coord = data?.results?.[0]?.coordinate;
          resolve(
            error || !coord
              ? null
              : { lat: coord.latitude, lng: coord.longitude },
          );
        },
      );
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

function DeleteActionSheet({
  title,
  onConfirm,
  onCancel,
}: {
  title: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const groupBase: CSSProperties = {
    borderRadius: 14,
    background: "rgba(255, 255, 255, 0.96)",
    overflow: "hidden",
  };
  const actionBtn: CSSProperties = {
    display: "block",
    width: "100%",
    height: 57,
    margin: 0,
    padding: 0,
    border: "none",
    background: "transparent",
    fontFamily: "inherit",
    fontSize: 20,
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };
  return createPortal(
    <div
      role="presentation"
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        padding: "0 8px calc(8px + env(safe-area-inset-bottom, 0px))",
        background: shown ? "rgba(0, 0, 0, 0.3)" : "rgba(0, 0, 0, 0)",
        transition: "background 0.25s ease",
      }}
    >
      <div
        role="alertdialog"
        aria-label="Supprimer le chantier"
        onClick={(e) => e.stopPropagation()}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          transform: shown ? "translateY(0)" : "translateY(110%)",
          transition: "transform 0.32s cubic-bezier(0.32, 0.72, 0, 1)",
        }}
      >
        <div style={groupBase}>
          <p
            style={{
              margin: 0,
              padding: "14px 16px",
              textAlign: "center",
              fontSize: 13,
              lineHeight: 1.3,
              color: "#8E8E93",
              borderBottom: "0.5px solid rgba(60, 60, 67, 0.2)",
            }}
          >
            Supprimer « {title} » ? Cette action est irréversible.
          </p>
          <button
            type="button"
            onClick={onConfirm}
            style={{ ...actionBtn, color: "#FF3B30" }}
          >
            Supprimer
          </button>
        </div>
        <div style={groupBase}>
          <button
            type="button"
            onClick={onCancel}
            style={{ ...actionBtn, color: "#007AFF", fontWeight: 600 }}
          >
            Annuler
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function ListActionSheet({
  ariaLabel,
  heading,
  message,
  actions,
  onCancel,
}: {
  ariaLabel: string;
  heading?: string;
  message?: string;
  actions: {
    label: string;
    onSelect: () => void;
    destructive?: boolean;
    emphasized?: boolean;
    dotColor?: string;
  }[];
  onCancel: () => void;
}) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const groupBase: CSSProperties = {
    borderRadius: 14,
    background: "rgba(255, 255, 255, 0.96)",
    overflow: "hidden",
  };
  const actionBtn: CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
    height: 57,
    margin: 0,
    padding: 0,
    border: "none",
    background: "transparent",
    fontFamily: "inherit",
    fontSize: 20,
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };
  return createPortal(
    <div
      role="presentation"
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        padding: "0 8px calc(8px + env(safe-area-inset-bottom, 0px))",
        background: shown ? "rgba(0, 0, 0, 0.3)" : "rgba(0, 0, 0, 0)",
        transition: "background 0.25s ease",
      }}
    >
      <div
        role="alertdialog"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          transform: shown ? "translateY(0)" : "translateY(110%)",
          transition: "transform 0.32s cubic-bezier(0.32, 0.72, 0, 1)",
        }}
      >
        <div style={groupBase}>
          {heading || message ? (
            <div
              style={{
                borderBottom: "0.5px solid rgba(60, 60, 67, 0.2)",
              }}
            >
              {heading ? (
                <p
                  style={{
                    margin: 0,
                    padding: "14px 16px 0",
                    textAlign: "center",
                    fontSize: 13,
                    lineHeight: 1.3,
                    color: "#8E8E93",
                  }}
                >
                  {heading}
                </p>
              ) : null}
              {message ? (
                <p
                  style={{
                    margin: 0,
                    padding: heading ? "8px 16px 14px" : "14px 16px",
                    textAlign: "center",
                    fontSize: 13,
                    lineHeight: 1.3,
                    color: "#8E8E93",
                  }}
                >
                  {message}
                </p>
              ) : null}
            </div>
          ) : null}
          {actions.map((action, index) => (
            <button
              key={action.label}
              type="button"
              onClick={action.onSelect}
              style={{
                ...actionBtn,
                color: action.destructive ? "#FF3B30" : "#007AFF",
                fontWeight: action.emphasized ? 600 : 400,
                borderTop:
                  heading || message || index > 0
                    ? "0.5px solid rgba(60, 60, 67, 0.2)"
                    : undefined,
              }}
            >
              {action.dotColor ? (
                <span
                  aria-hidden
                  style={{
                    flex: "none",
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background: action.dotColor,
                  }}
                />
              ) : null}
              {action.label}
            </button>
          ))}
        </div>
        <div style={groupBase}>
          <button
            type="button"
            onClick={onCancel}
            style={{ ...actionBtn, color: "#007AFF", fontWeight: 600 }}
          >
            Annuler
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function isoToday() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function snapMinutesStep(value: number): number {
  const n = Math.max(0, Math.min(45, Math.round(value / 15) * 15));
  return n;
}

const PHOTO_PHASE_GROUPS: { phase: ChantierPhotoPhase; label: string }[] = [
  { phase: "avant", label: "Avant travaux" },
  { phase: "pendant", label: "Pendant" },
  { phase: "apres", label: "Après travaux" },
];

function openMaps(address: string) {
  const q = encodeURIComponent(address.trim());
  if (!q) return;
  window.open(`https://maps.apple.com/?q=${q}`, "_blank", "noopener,noreferrer");
}

function callPhone(phone: string) {
  const tel = phone.replace(/\s/g, "");
  if (!tel) return;
  window.location.href = `tel:${tel}`;
}

function shareChantier(c: Chantier) {
  const text = [c.title, c.client, c.address].filter(Boolean).join("\n");
  if (navigator.share) {
    navigator.share({ title: c.title, text }).catch(() => {});
    return;
  }
  navigator.clipboard?.writeText(text).catch(() => {});
}

const STATUS_BG = {
  "En cours": "rgba(255, 149, 0, 0.12)",
  "À venir": "rgba(0, 122, 255, 0.12)",
  Terminé: "rgba(52, 199, 89, 0.12)",
  "En retard": "rgba(255, 59, 48, 0.12)",
} as Record<Chantier["status"], string>;

const roundBtn: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 32,
  height: 32,
  padding: 0,
  border: "none",
  borderRadius: "50%",
  background: "rgba(120, 120, 128, 0.16)",
  color: "#3C3C43",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

const pillBtn: CSSProperties = {
  height: 34,
  margin: 0,
  padding: "0 14px",
  border: "none",
  borderRadius: 17,
  background: "#FFFFFF",
  color: "#007AFF",
  fontFamily: "inherit",
  fontSize: 15,
  fontWeight: 600,
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

const groupStyle: CSSProperties = {
  margin: "0 16px 20px",
  borderRadius: 12,
  background: "#FFFFFF",
  overflow: "hidden",
};

const groupLabel: CSSProperties = {
  margin: "0 32px 6px",
  fontSize: 13,
  color: "#6E6E73",
  textTransform: "uppercase",
  letterSpacing: 0.2,
};

const FICHE_SEPARATOR = "0.5px solid rgba(60, 60, 67, 0.16)";

function blockFicheSheetGesture(
  e: ReactPointerEvent<HTMLElement> | ReactTouchEvent<HTMLElement>,
) {
  e.stopPropagation();
}

const CHANTIER_FICHE_SHEET_SCROLL_CSS = `
.sheet-content.chantier-fiche-sheet-scroll-host {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  overscroll-behavior: contain;
  touch-action: none;
}

.sheet-content.chantier-fiche-sheet-scroll-host.sheet-content--locked {
  overflow: hidden;
  touch-action: none;
}

.chantier-fiche-sheet-stack {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

.chantier-fiche-sheet-panel {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: #ffffff;
}

.chantier-fiche-sheet-body--embedded {
  --chantier-fiche-separator: rgba(60, 60, 67, 0.16);
  flex: 1;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #ffffff;
  box-sizing: border-box;
}

.chantier-fiche-sheet-body--embedded .chantier-fiche-embedded-header {
  position: relative;
  flex: none;
  background: #ffffff;
  padding: 8px 16px 12px;
  box-sizing: border-box;
  pointer-events: auto;
}

.chantier-fiche-embedded-header__actions {
  position: relative;
}

.chantier-fiche-sheet-body--embedded .chantier-fiche-embedded-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  scrollbar-width: none;
  background: #ffffff;
  padding: 0 0 calc(96px + env(safe-area-inset-bottom, 0px));
}

.chantier-fiche-sheet-body--embedded .chantier-fiche-embedded-scroll::-webkit-scrollbar {
  display: none;
}

.chantier-fiche-maps-section {
  margin: 24px 0 0;
  padding: 0 16px;
  border-top: 0.5px solid var(--chantier-fiche-separator, rgba(60, 60, 67, 0.16));
}

.chantier-fiche-maps-section:first-of-type {
  margin-top: 0;
  border-top: none;
}

.chantier-fiche-maps-section__title {
  margin: 0 0 8px;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.25;
  color: #000000;
}

.chantier-fiche-key-stats {
  display: flex;
  align-items: stretch;
  margin-top: 16px;
}

.chantier-fiche-key-stats__cell {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 8px 4px;
  text-align: center;
}

.chantier-fiche-key-stats__cell + .chantier-fiche-key-stats__cell {
  border-left: 0.5px solid var(--chantier-fiche-separator, rgba(60, 60, 67, 0.16));
}

.chantier-fiche-key-stats__value {
  font-size: 17px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #000000;
  line-height: 1.2;
}

.chantier-fiche-key-stats__label {
  font-size: 12px;
  line-height: 1.2;
  color: #6e6e73;
}

.chantier-fiche-detail-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  text-align: left;
  box-sizing: border-box;
  font-family: inherit;
}

button.chantier-fiche-detail-row {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.chantier-fiche-detail-row__icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
}

.chantier-fiche-detail-row__main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 17px;
  line-height: 1.25;
}

.chantier-fiche-detail-row__title {
  flex: none;
  font-size: 13px;
  color: #6e6e73;
}

.chantier-fiche-detail-row__value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #000000;
}

button.chantier-fiche-detail-row .chantier-fiche-detail-row__value {
  color: #007aff;
}

.chantier-fiche-team-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 20px;
  padding: 4px 0 8px;
}

.chantier-fiche-team-person {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 88px;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  font-family: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.chantier-fiche-team-person__avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 600;
  color: #ffffff;
}

.chantier-fiche-team-person__firstname {
  width: 100%;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  color: #000000;
  text-align: center;
  word-break: break-word;
}

.chantier-fiche-team-person__lastname {
  width: 100%;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.15;
  color: #000000;
  text-align: center;
  word-break: break-word;
}

.chantier-fiche-team-person__role {
  width: 100%;
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.2;
  color: #6e6e73;
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chantier-fiche-empty-line {
  margin: 0;
  padding: 4px 0 8px;
  font-size: 15px;
  line-height: 1.25;
  color: #8e8e93;
}

.chantier-fiche-maps-section__body .chantier-fiche-maps-row:last-child {
  border-bottom: none;
}

.chantier-fiche-maps-row {
  border-bottom: 0.5px solid var(--chantier-fiche-separator, rgba(60, 60, 67, 0.16));
}

.chantier-fiche-journal-list .chantier-fiche-journal-row {
  border-bottom: 0.5px solid var(--chantier-fiche-separator, rgba(60, 60, 67, 0.16));
}

.chantier-fiche-doc-row {
  border-bottom: 0.5px solid var(--chantier-fiche-separator, rgba(60, 60, 67, 0.16));
}

.chantier-fiche-maps-pills {
  display: flex;
  gap: 8px;
  margin-top: 14px;
  padding-bottom: 4px;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}

.chantier-fiche-maps-pills::-webkit-scrollbar {
  display: none;
}

.chantier-fiche-maps-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  height: 36px;
  margin: 0;
  padding: 0 14px;
  border-radius: 18px;
  font-family: inherit;
  font-size: 15px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.chantier-fiche-maps-pill--primary {
  border: none;
  background: #007aff;
  color: #ffffff;
}

.chantier-fiche-maps-pill--secondary {
  border: 0.5px solid rgba(60, 60, 67, 0.18);
  background: #ffffff;
  color: #007aff;
}

.chantier-fiche-maps-pill:disabled {
  opacity: 0.4;
  cursor: default;
}

.chantier-fiche-maps-pill:active {
  opacity: 1;
}

.chantier-fiche-maps-pill--pressed.chantier-fiche-maps-pill--primary {
  filter: brightness(0.92);
}

.chantier-fiche-maps-pill--pressed.chantier-fiche-maps-pill--secondary {
  background: rgba(120, 120, 128, 0.12);
}

.chantier-fiche-sheet-body--embedded .chantier-fiche-journal-empty,
.chantier-fiche-sheet-body--embedded .chantier-fiche-journal-list {
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
`;

function chantierDaysRemaining(c: Chantier): number {
  if (c.status === "Terminé") return 0;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const end = new Date(`${c.endDate}T12:00:00`);
  const days = Math.ceil((end.getTime() - today.getTime()) / 86_400_000);
  return Math.max(0, days);
}

function MapsKeyStats({
  progress,
  daysLeft,
  teamCount,
}: {
  progress: number;
  daysLeft: number;
  teamCount: number;
}) {
  return (
    <div className="chantier-fiche-key-stats" aria-label="Indicateurs chantier">
      <div className="chantier-fiche-key-stats__cell">
        <span className="chantier-fiche-key-stats__value">{progress} %</span>
        <span className="chantier-fiche-key-stats__label">Avancement</span>
      </div>
      <div className="chantier-fiche-key-stats__cell">
        <span className="chantier-fiche-key-stats__value">{daysLeft}</span>
        <span className="chantier-fiche-key-stats__label">Jours restants</span>
      </div>
      <div className="chantier-fiche-key-stats__cell">
        <span className="chantier-fiche-key-stats__value">{teamCount}</span>
        <span className="chantier-fiche-key-stats__label">Équipe</span>
      </div>
    </div>
  );
}

function MapsDetailRow({
  icon,
  label,
  value,
  onClick,
  rowClassName,
  muted,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  onClick?: () => void;
  rowClassName?: string;
  muted?: boolean;
}) {
  const rowClass = ["chantier-fiche-detail-row", rowClassName]
    .filter(Boolean)
    .join(" ");
  const body = (
    <>
      <span className="chantier-fiche-detail-row__icon">{icon}</span>
      <span className="chantier-fiche-detail-row__main">
        <span className="chantier-fiche-detail-row__title">{label}</span>
        <span
          className="chantier-fiche-detail-row__value"
          style={muted ? { color: "#8E8E93" } : undefined}
        >
          {value}
        </span>
      </span>
      {onClick ? (
        <ChevronRight size={18} strokeWidth={2} color="#C7C7CC" aria-hidden />
      ) : null}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        className={rowClass}
        onPointerDown={blockFicheSheetGesture}
        onTouchStart={blockFicheSheetGesture}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        {body}
      </button>
    );
  }
  return <div className={rowClass}>{body}</div>;
}

function MapsTeamStrip({
  members,
  onOpen,
}: {
  members: TeamMember[];
  onOpen: (id: string) => void;
}) {
  if (members.length === 0) {
    return <p className="chantier-fiche-empty-line">Aucun salarié attribué.</p>;
  }
  return (
    <div className="chantier-fiche-team-strip">
      {members.map((m) => (
        <button
          key={m.id}
          type="button"
          className="chantier-fiche-team-person"
          onPointerDown={blockFicheSheetGesture}
          onTouchStart={blockFicheSheetGesture}
          onClick={(e) => {
            e.stopPropagation();
            onOpen(m.id);
          }}
        >
          <span
            className="chantier-fiche-team-person__avatar"
            style={{ background: m.color }}
            aria-hidden
          >
            {memberInitials(m)}
          </span>
          <span className="chantier-fiche-team-person__firstname">
            {m.firstName}
          </span>
          <span className="chantier-fiche-team-person__lastname">
            {m.lastName}
          </span>
          <span className="chantier-fiche-team-person__role">{m.role}</span>
        </button>
      ))}
    </div>
  );
}

function MapsSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="chantier-fiche-maps-section">
      <h3 className="chantier-fiche-maps-section__title">{title}</h3>
      <div className="chantier-fiche-maps-section__body">{children}</div>
    </section>
  );
}

function MapsPill({
  icon,
  label,
  primary,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  primary?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const [pressed, setPressed] = useState(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const isDisabled = disabled || !onClick;

  const release = () => {
    startRef.current = null;
    movedRef.current = false;
    setPressed(false);
  };

  return (
    <button
      type="button"
      className={
        primary
          ? `chantier-fiche-maps-pill chantier-fiche-maps-pill--primary${
              pressed ? " chantier-fiche-maps-pill--pressed" : ""
            }`
          : `chantier-fiche-maps-pill chantier-fiche-maps-pill--secondary${
              pressed ? " chantier-fiche-maps-pill--pressed" : ""
            }`
      }
      onClick={onClick}
      disabled={isDisabled}
      onPointerDown={(e) => {
        blockFicheSheetGesture(e);
        if (isDisabled) return;
        movedRef.current = false;
        startRef.current = { x: e.clientX, y: e.clientY };
        setPressed(true);
      }}
      onTouchStart={blockFicheSheetGesture}
      onPointerMove={(e) => {
        blockFicheSheetGesture(e);
        const st = startRef.current;
        if (!st || movedRef.current) return;
        const dx = e.clientX - st.x;
        const dy = e.clientY - st.y;
        if (Math.hypot(dx, dy) > 6) {
          movedRef.current = true;
          setPressed(false);
        }
      }}
      onPointerUp={(e) => {
        blockFicheSheetGesture(e);
        release();
      }}
      onPointerLeave={release}
      onPointerCancel={release}
    >
      {icon}
      {label}
    </button>
  );
}

export type ChantierFicheProps = {
  chantier: Chantier;
  onOpenEmployee: (memberId: string) => void;
  onClose: () => void;
  /** Contenu dans la feuille liste (pas de classe scroll sur .sheet-content). */
  embeddedInSheet?: boolean;
};

/** Avancement affiché en tête de fiche : checklist si présente, sinon progression dates. */
export function ficheAvancementPercent(
  chantier: Pick<Chantier, "checklist" | "progress" | "status">,
): number {
  return chantierAvancementPercent(chantier);
}

export function ChantierFiche({
  chantier: chantierProp,
  onOpenEmployee,
  onClose,
  embeddedInSheet = false,
}: ChantierFicheProps) {
  const { members } = useTeam();
  const {
    chantiers,
    addPhotosWithReport,
    updatePhotoPhase,
    extendChantier,
    markChantierDone,
    updateChantier,
    deleteChantier,
    addJournalEntry,
    deleteJournalEntry,
    savePointage,
    deletePointage,
    seedChantierDefaultChecklist,
    toggleChecklistItem,
    addChecklistItem,
    deleteChecklistItem,
    setChantierStatut,
    noteRapportEnvoye,
  } = useChantiers();
  const { reglages: chantierReglagesLive } = useChantierReglages();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const c = chantiers.find((x) => x.id === chantierProp.id) ?? chantierProp;

  useEffect(() => {
    if (chantiers.some((x) => x.id === chantierProp.id)) return;
    onClose();
  }, [chantiers, chantierProp.id, onClose]);
  const displayedStatus = resolveChantierStatus({
    ...c,
    statutId: c.statutId ?? null,
  });
  void chantierReglagesLive;
  const photos = c.photos;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [customEnd, setCustomEnd] = useState("");

  const photoInputRef = useRef<HTMLInputElement>(null);
  const ficheRootRef = useRef<HTMLDivElement>(null);
  const photosSectionRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (!embeddedInSheet) return undefined;
    const root = ficheRootRef.current;
    if (!root) return undefined;
    const scrollHost = root.closest<HTMLElement>(".sheet-content");
    if (!scrollHost) return undefined;
    scrollHost.classList.add("chantier-fiche-sheet-scroll-host");
    return () => scrollHost.classList.remove("chantier-fiche-sheet-scroll-host");
  }, [embeddedInSheet]);
  const [uploadFailed, setUploadFailed] = useState(false);
  const [uploadFailedMessage, setUploadFailedMessage] = useState("");
  const uploadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[] | null>(
    null,
  );
  const [phaseSheetOpen, setPhaseSheetOpen] = useState(false);
  const [phaseChangePhotoId, setPhaseChangePhotoId] = useState<string | null>(
    null,
  );
  const [photoActionId, setPhotoActionId] = useState<string | null>(null);
  const [missingPhotosOpen, setMissingPhotosOpen] = useState(false);
  const chantierReglages = readChantierReglages();
  const avantApresObligatoires = chantierReglages.photos.avantApresObligatoires;
  const pointageHeuresEnabled = chantierReglages.suivi.pointageHeures;
  const [pointageSheetOpen, setPointageSheetOpen] = useState(false);
  const [editingPointage, setEditingPointage] = useState<ChantierPointage | null>(
    null,
  );
  const [pointageDeleteId, setPointageDeleteId] = useState<string | null>(null);
  const [checklistDeleteId, setChecklistDeleteId] = useState<string | null>(null);
  const [checklistDoneOpen, setChecklistDoneOpen] = useState(false);
  const [checklistSaveFailed, setChecklistSaveFailed] = useState(false);
  const [statusSheetOpen, setStatusSheetOpen] = useState(false);
  const [rapportOpen, setRapportOpen] = useState(false);
  const [rapportNotice, setRapportNotice] = useState<string | null>(null);
  const [termineAt, setTermineAt] = useState<string | null>(null);
  const checklistFailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const openPhotoPicker = useCallback(() => {
    photoInputRef.current?.click();
  }, []);

  const showUploadFailed = useCallback((message?: string) => {
    setUploadFailedMessage(message ?? "");
    setUploadFailed(true);
    if (uploadTimerRef.current) clearTimeout(uploadTimerRef.current);
    uploadTimerRef.current = setTimeout(() => setUploadFailed(false), 3200);
  }, []);

  useEffect(
    () => () => {
      if (uploadTimerRef.current) clearTimeout(uploadTimerRef.current);
    },
    [],
  );

  const handlePhotoFiles = useCallback((files: FileList | null) => {
    const list = Array.from(files ?? []).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (photoInputRef.current) photoInputRef.current.value = "";
    if (list.length === 0) return;
    setPendingUploadFiles(list);
    setPhaseSheetOpen(true);
  }, []);

  const closePhaseSheet = useCallback(() => {
    setPhaseSheetOpen(false);
    setPendingUploadFiles(null);
    setPhaseChangePhotoId(null);
  }, []);

  const applyPhotoPhase = useCallback(
    async (phase: ChantierPhotoPhase) => {
      setPhaseSheetOpen(false);
      if (pendingUploadFiles) {
        const list = pendingUploadFiles;
        setPendingUploadFiles(null);
        const report = await addPhotosWithReport(c.id, list, phase);
        if (report.failed > 0) {
          showUploadFailed(
            photoUploadFailureMessage(report.failed, report.total),
          );
          if (report.uploaded.length === 0) return;
        }
        requestAnimationFrame(() => {
          photosSectionRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        });
        return;
      }
      if (phaseChangePhotoId) {
        const photoId = phaseChangePhotoId;
        setPhaseChangePhotoId(null);
        await updatePhotoPhase(c.id, photoId, phase);
      }
    },
    [
      addPhotosWithReport,
      c.id,
      pendingUploadFiles,
      phaseChangePhotoId,
      showUploadFailed,
      updatePhotoPhase,
    ],
  );

  const showChecklistSaveFailed = useCallback(() => {
    setChecklistSaveFailed(true);
    if (checklistFailTimerRef.current) {
      clearTimeout(checklistFailTimerRef.current);
    }
    checklistFailTimerRef.current = setTimeout(
      () => setChecklistSaveFailed(false),
      3200,
    );
  }, []);

  useEffect(
    () => () => {
      if (checklistFailTimerRef.current) {
        clearTimeout(checklistFailTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!displayedStatus.finished) {
      setTermineAt(null);
      return;
    }
    let active = true;
    void supabase
      .from("chantiers")
      .select("termine_at")
      .eq("id", c.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!active) return;
        const at = (data as { termine_at?: string | null } | null)?.termine_at;
        setTermineAt(at ? String(at) : null);
      });
    return () => {
      active = false;
    };
  }, [c.id, displayedStatus.finished]);

  const offerRapport = useCallback(() => {
    if (!readChantierReglages().finChantier.rapportClient) return;
    setRapportNotice(null);
    setRapportOpen(true);
  }, []);

  const handleMarkDone = useCallback(() => {
    const result = markChantierDone(c.id);
    if (result === "missing_avant_apres") {
      setMissingPhotosOpen(true);
      return;
    }
    if (result === "missing_checklist") {
      setChecklistDoneOpen(true);
      return;
    }
    setPickerOpen(false);
    offerRapport();
  }, [c.id, markChantierDone, offerRapport]);

  const uncheckedChecklist = uncheckedChecklistCount(c.checklist);

  const handleChecklistToggle = useCallback(
    async (itemId: string) => {
      const result = await toggleChecklistItem(c.id, itemId);
      if (result === "failed") {
        showChecklistSaveFailed();
        return;
      }
      void hapticTap("light");
    },
    [c.id, showChecklistSaveFailed, toggleChecklistItem],
  );

  const handleChecklistAdd = useCallback(
    async (label: string) => {
      const result = await addChecklistItem(c.id, label);
      if (result === "failed") showChecklistSaveFailed();
    },
    [addChecklistItem, c.id, showChecklistSaveFailed],
  );

  const handleSeedChecklist = useCallback(async () => {
    const result = await seedChantierDefaultChecklist(c.id);
    if (result === "failed") showChecklistSaveFailed();
  }, [c.id, seedChantierDefaultChecklist, showChecklistSaveFailed]);

  const handleEditSave = useCallback(
    async (draft: NewChantierDraft) => {
      let coords = { lat: c.lat, lng: c.lng };
      if (draft.adresse !== (c.adresse || c.address)) {
        const found = await geocodeAddress(draft.adresse);
        if (found) coords = found;
      }
      // AD-100 : le formulaire affiche « Chantier modifié » puis se ferme lui-même ; en cas d'échec il reste ouvert.
      const saved = await updateChantier(c.id, { ...draft, ...coords });
      if (!saved) throw new Error("update_failed");
    },
    [c.adresse, c.address, c.id, c.lat, c.lng, updateChantier],
  );

  const handleDelete = useCallback(() => {
    setDeleteOpen(false);
    onClose();
    deleteChantier(c.id);
  }, [c.id, deleteChantier, onClose]);

  const addr = c.address.trim();
  const notes = c.notes.trim();
  const rawPhone = c.phone.replace(/\s/g, "");
  const { requestItinerary, itinerarySheet } = useItinerarySheet({
    address: addr,
    lat: c.lat,
    lng: c.lng,
  });
  const { requestLink, openDocument, documentOverlays } =
    useChantierDocumentsUi(c);
  const pct = Math.min(100, Math.max(0, c.progress));
  const teamIds =
    c.equipe?.length > 0 ? c.equipe : (c.employeeIds ?? []);
  const team = teamIds
    .map((id) => members.find((m) => m.id === id))
    .filter((m): m is TeamMember => !!m);

  const [barPct, setBarPct] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setBarPct(pct));
    return () => cancelAnimationFrame(id);
  }, [pct]);

  const noop = () => {};
  const mapsRowClass = embeddedInSheet ? "chantier-fiche-maps-row" : undefined;

  const daysLeft = chantierDaysRemaining(c);

  const detailsSection = (
    <>
      {embeddedInSheet ? (
        <MapsSection title="Détails">
          <MapsDetailRow
            rowClassName={mapsRowClass}
            label="Client"
            value={c.client}
            icon={<User size={18} strokeWidth={2.2} color="#8E8E93" aria-hidden />}
          />
          {addr ? (
            <MapsDetailRow
              rowClassName={mapsRowClass}
              label="Adresse"
              value={addr}
              icon={
                <MapPin size={18} strokeWidth={2.2} color="#8E8E93" aria-hidden />
              }
              onClick={requestItinerary}
            />
          ) : null}
          <MapsDetailRow
            rowClassName={mapsRowClass}
            label="Dates"
            value={formatRange(c.startDate, c.endDate)}
            icon={
              <Calendar size={18} strokeWidth={2.2} color="#8E8E93" aria-hidden />
            }
          />
          {rawPhone ? (
            <MapsDetailRow
              rowClassName={mapsRowClass}
              label="Téléphone"
              value={c.phone}
              icon={
                <Phone size={18} strokeWidth={2.2} color="#8E8E93" aria-hidden />
              }
              onClick={() => callPhone(c.phone)}
            />
          ) : null}
          {rawPhone ? (
            <MapsDetailRow
              rowClassName={mapsRowClass}
              label="SMS"
              value="Envoyer un message"
              icon={
                <MessageCircle size={18} strokeWidth={2.2} color="#8E8E93" aria-hidden />
              }
              onClick={() => openSms(c.phone)}
            />
          ) : null}
        </MapsSection>
      ) : (
        <>
          <p style={groupLabel}>Détails</p>
          <div style={groupStyle}>
            <Row label="Client" value={c.client} />
            {addr ? (
              <Row label="Adresse" value={addr} onClick={requestItinerary} />
            ) : null}
            <Row label="Dates" value={formatRange(c.startDate, c.endDate)} />
            {rawPhone ? (
              <Row
                label="Téléphone"
                value={c.phone}
                onClick={() => callPhone(c.phone)}
              />
            ) : null}
            {rawPhone ? (
              <Row
                label="SMS"
                value="Envoyer un message"
                onClick={() => openSms(c.phone)}
              />
            ) : null}
          </div>
        </>
      )}
    </>
  );

  const openNewPointage = useCallback(() => {
    setEditingPointage(null);
    setPointageSheetOpen(true);
  }, []);

  const openEditPointage = useCallback((p: ChantierPointage) => {
    setEditingPointage(p);
    setPointageSheetOpen(true);
  }, []);

  const pointageName = useCallback(
    (employeId: string | null) => {
      if (employeId === null) return "Moi";
      const onTeam = members.find((m) => m.id === employeId);
      return onTeam ? memberFullName(onTeam) : "Ancien membre";
    },
    [members],
  );

  const checklistSection = (
    <ChecklistSection
      items={c.checklist}
      mapsLayout={embeddedInSheet}
      saveFailed={checklistSaveFailed}
      onSeedDefault={() => void handleSeedChecklist()}
      onToggle={(id) => void handleChecklistToggle(id)}
      onAdd={(label) => void handleChecklistAdd(label)}
      onRequestDelete={setChecklistDeleteId}
    />
  );

  const hoursSection = pointageHeuresEnabled ? (
    <HeuresSection
      pointages={c.pointages}
      mapsLayout={embeddedInSheet}
      pointageName={pointageName}
      membresRates={chantierReglages.equipe.membres}
      onAdd={openNewPointage}
      onEdit={openEditPointage}
      onRequestDelete={setPointageDeleteId}
    />
  ) : null;

  const teamSection = (
    <>
      {embeddedInSheet ? (
        <MapsSection title="Équipe">
          <MapsTeamStrip members={team} onOpen={onOpenEmployee} />
        </MapsSection>
      ) : (
        <>
          <p style={groupLabel}>Équipe</p>
          <div style={groupStyle}>
            {team.length === 0 ? (
              <Row value="Aucun salarié attribué." muted />
            ) : (
              team.map((m) => (
                <Row
                  key={m.id}
                  value={memberFullName(m)}
                  label={m.role}
                  onClick={() => onOpenEmployee(m.id)}
                  leading={
                    <span
                      aria-hidden
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 28,
                        height: 28,
                        borderRadius: "50%",
                        background: m.color,
                        color: "#FFFFFF",
                        fontSize: 11,
                        fontWeight: 600,
                        flex: "none",
                      }}
                    >
                      {memberInitials(m)}
                    </span>
                  }
                />
              ))
            )}
          </div>
        </>
      )}
    </>
  );

  return (
  <>
    <style>{CHANTIER_FICHE_SHEET_SCROLL_CSS}</style>
    <div
      ref={ficheRootRef}
      className={
        embeddedInSheet
          ? "chantier-fiche-sheet-body chantier-fiche-sheet-body--embedded"
          : "chantier-fiche-sheet-body"
      }
      style={{
        background: embeddedInSheet ? "#FFFFFF" : "#F2F2F7",
        minHeight: embeddedInSheet ? undefined : "100%",
      }}
    >
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => void handlePhotoFiles(e.target.files)}
      />
      <div
        className={
          embeddedInSheet ? "chantier-fiche-embedded-header" : undefined
        }
        style={embeddedInSheet ? undefined : { padding: "0 16px 16px" }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <h2
            style={{
              flex: 1,
              minWidth: 0,
              margin: 0,
              fontSize: 22,
              fontWeight: 600,
              lineHeight: 1.2,
              color: "#000",
            }}
          >
            {c.title}
          </h2>
          <div
            className="chantier-fiche-embedded-header__actions"
            style={{ position: "relative", display: "flex", gap: 6 }}
          >
            <button
              type="button"
              style={roundBtn}
              aria-label="Partager ou modifier"
              aria-expanded={shareMenuOpen}
              onPointerDown={blockFicheSheetGesture}
              onTouchStart={blockFicheSheetGesture}
              onClick={(e) => {
                e.stopPropagation();
                setShareMenuOpen((v) => !v);
              }}
            >
              <Share size={16} strokeWidth={2.2} aria-hidden />
            </button>
            {shareMenuOpen ? (
              <div
                style={{
                  position: "absolute",
                  top: 38,
                  right: 0,
                  zIndex: 5,
                  minWidth: 168,
                  padding: 6,
                  borderRadius: 12,
                  background: "#FFFFFF",
                  boxShadow: "0 8px 28px rgba(0,0,0,0.12)",
                  border: "0.5px solid rgba(60,60,67,0.12)",
                }}
              >
                <button
                  type="button"
                  style={{
                    display: "block",
                    width: "100%",
                    margin: 0,
                    padding: "10px 12px",
                    border: "none",
                    borderRadius: 8,
                    background: "transparent",
                    textAlign: "left",
                    fontFamily: "inherit",
                    fontSize: 17,
                    color: "#007AFF",
                    cursor: "pointer",
                  }}
                  onPointerDown={blockFicheSheetGesture}
                  onTouchStart={blockFicheSheetGesture}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShareMenuOpen(false);
                    shareChantier(c);
                  }}
                >
                  Partager
                </button>
                <button
                  type="button"
                  style={{
                    display: "block",
                    width: "100%",
                    margin: 0,
                    padding: "10px 12px",
                    border: "none",
                    borderRadius: 8,
                    background: "transparent",
                    textAlign: "left",
                    fontFamily: "inherit",
                    fontSize: 17,
                    color: "#007AFF",
                    cursor: "pointer",
                  }}
                  onPointerDown={blockFicheSheetGesture}
                  onTouchStart={blockFicheSheetGesture}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShareMenuOpen(false);
                    setEditOpen(true);
                  }}
                >
                  Modifier
                </button>
              </div>
            ) : null}
            <button
              type="button"
              style={roundBtn}
              aria-label="Fermer"
              onPointerDown={blockFicheSheetGesture}
              onTouchStart={blockFicheSheetGesture}
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
            >
              <X size={17} strokeWidth={2.5} aria-hidden />
            </button>
          </div>
        </div>

        <p
          style={{
            margin: "6px 0 0",
            fontSize: 15,
            lineHeight: 1.35,
            color: "#6E6E73",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
          }}
        >
          <button
            type="button"
            className="chantier-fiche__status-pill"
            style={{
              margin: 0,
              border: "none",
              background: `${displayedStatus.color}1F`,
              color: displayedStatus.color,
              fontFamily: "inherit",
              cursor: "pointer",
            }}
            onClick={() => setStatusSheetOpen(true)}
          >
            {displayedStatus.name}
          </button>
          {displayedStatus.late ? (
            <span
              className="chantier-fiche__status-pill"
              style={{
                margin: 0,
                background: "rgba(255, 59, 48, 0.12)",
                color: "#FF3B30",
              }}
            >
              En retard
            </span>
          ) : null}
          <span>
            {[c.client, formatRangeShort(c.startDate, c.endDate)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </p>
        {rapportNotice ? (
          <p
            role="status"
            style={{
              margin: "8px 0 0",
              fontSize: 15,
              lineHeight: 1.3,
              color: rapportNotice.startsWith("Envoi") ? "#FF3B30" : "#34C759",
            }}
          >
            {rapportNotice}
          </p>
        ) : null}
        {displayedStatus.finished ? (
          <button
            type="button"
            onClick={() => setRapportOpen(true)}
            style={{ ...pillBtn, marginTop: 10 }}
          >
            {c.rapportEnvoyeAt
              ? `Renvoyer le rapport · envoyé le ${fmtDate(new Date(c.rapportEnvoyeAt), "fr-FR", { day: "numeric", month: "short" })}`
              : "Envoyer le rapport"}
          </button>
        ) : null}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginTop: 12,
          }}
        >
          <div
            aria-hidden
            style={{
              flex: 1,
              height: 3,
              borderRadius: 2,
              background: "rgba(120, 120, 128, 0.2)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${barPct}%`,
                borderRadius: 2,
                background: "#007AFF",
                transition: "width 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
          </div>
          <span
            style={{
              flex: "none",
              fontSize: 15,
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              color: "#000",
            }}
          >
            {c.progress} %
          </span>
        </div>

        <div className="chantier-fiche-maps-pills">
          <MapsPill
            primary
            icon={<Navigation size={17} strokeWidth={2.2} aria-hidden />}
            label="Itinéraire"
            onClick={addr ? requestItinerary : undefined}
            disabled={!addr}
          />
          <MapsPill
            icon={<Phone size={17} strokeWidth={2.2} aria-hidden />}
            label="Appeler"
            onClick={rawPhone ? () => callPhone(c.phone) : undefined}
            disabled={!rawPhone}
          />
          <MapsPill
            icon={<MessageCircle size={17} strokeWidth={2.2} aria-hidden />}
            label="SMS"
            onClick={rawPhone ? () => openSms(c.phone) : undefined}
            disabled={!rawPhone}
          />
          <MapsPill
            icon={<Receipt size={17} strokeWidth={2.2} aria-hidden />}
            label="Devis"
            onClick={() => {
              const first = c.documents.find((d) => d.kind === "devis");
              if (first) openDocument(first);
              else requestLink();
            }}
          />
          <MapsPill
            icon={<Camera size={17} strokeWidth={2.2} aria-hidden />}
            label="Photos"
            onClick={openPhotoPicker}
          />
          {!displayedStatus.finished ? (
            <>
              <MapsPill
                icon={<Plus size={17} strokeWidth={2.2} aria-hidden />}
                label="Ajouter des jours"
                onClick={() => setPickerOpen((v) => !v)}
              />
              <MapsPill
                icon={<FileText size={17} strokeWidth={2.2} aria-hidden />}
                label="Marquer terminé"
                onClick={handleMarkDone}
              />
            </>
          ) : null}
        </div>

        {embeddedInSheet ? (
          <MapsKeyStats
            progress={c.progress}
            daysLeft={daysLeft}
            teamCount={team.length}
          />
        ) : null}

        {pickerOpen && !displayedStatus.finished ? (
          <div style={{ marginTop: 10, paddingBottom: 4 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {[1, 2, 5, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  style={pillBtn}
                  onClick={() => {
                    extendChantier(c.id, { days: n });
                    setPickerOpen(false);
                  }}
                >
                  +{n} j
                </button>
              ))}
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginTop: 10,
              }}
            >
              <input
                type="date"
                value={customEnd}
                min={c.startDate}
                onChange={(e) => setCustomEnd(e.target.value)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 36,
                  border: "0.5px solid rgba(60, 60, 67, 0.18)",
                  borderRadius: 8,
                  background: "#FFFFFF",
                  padding: "0 8px",
                  fontFamily: "inherit",
                  fontSize: 16,
                  color: "#007AFF",
                }}
              />
              <button
                type="button"
                disabled={!customEnd}
                style={{ ...pillBtn, opacity: customEnd ? 1 : 0.4 }}
                onClick={() => {
                  extendChantier(c.id, { endDate: customEnd });
                  setCustomEnd("");
                  setPickerOpen(false);
                }}
              >
                Valider
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div
        className={
          embeddedInSheet ? "chantier-fiche-embedded-scroll" : undefined
        }
        style={embeddedInSheet ? undefined : { padding: "20px 0 4px" }}
      >
        {detailsSection}
        {teamSection}
        {hoursSection}
        {checklistSection}
        {displayedStatus.finished && termineAt ? (
          <GarantiesSection termineAt={termineAt} mapsLayout={embeddedInSheet} />
        ) : null}

        {embeddedInSheet ? (
          <MapsSection title="Notes">
            {notes ? (
              <p
                className="chantier-fiche-empty-line"
                style={{ color: "#000000", whiteSpace: "pre-wrap" }}
              >
                {notes}
              </p>
            ) : (
              <p className="chantier-fiche-empty-line">Aucune note</p>
            )}
          </MapsSection>
        ) : (
          <>
            <p style={groupLabel}>Notes</p>
            <div style={groupStyle}>
              <Row value={notes || "Aucune note."} muted={!notes} multiline />
            </div>
          </>
        )}

        {embeddedInSheet ? (
          <MapsSection title="Historique">
            {c.history.length === 0 ? (
              <p className="chantier-fiche-empty-line">Aucun historique</p>
            ) : (
              [...c.history].reverse().map((e: ChantierEvent) => (
                <div
                  key={e.id}
                  className={mapsRowClass}
                  style={{ padding: "6px 0", minHeight: 44, boxSizing: "border-box" }}
                >
                  <p style={{ margin: 0, fontSize: 13, color: "#6E6E73" }}>
                    {fmtDate(new Date(e.date), "fr-FR", {
                      day: "numeric",
                      month: "short",
                    })}
                  </p>
                  <p style={{ margin: "2px 0 0", fontSize: 17, lineHeight: 1.25, color: "#000" }}>
                    {e.text}
                  </p>
                </div>
              ))
            )}
          </MapsSection>
        ) : (
          <>
            <p style={groupLabel}>Historique</p>
            <div style={groupStyle}>
              {c.history.length === 0 ? (
                <Row value="Aucun historique pour l'instant." muted />
              ) : (
                [...c.history]
                  .reverse()
                  .map((e: ChantierEvent) => (
                    <Row
                      key={e.id}
                      value={e.text}
                      label={fmtDate(new Date(e.date), "fr-FR", {
                        day: "numeric",
                        month: "short",
                      })}
                    />
                  ))
              )}
            </div>
          </>
        )}

      <div
        style={
          embeddedInSheet
            ? { padding: "24px 16px 0" }
            : {
                padding: "24px 16px calc(140px + env(safe-area-inset-bottom, 0px))",
              }
        }
      >
        {embeddedInSheet ? (
          <MapsSection title="Journal">
            <JournalSection
              mapsLayout
              hideTitle
              entries={c.journal}
              onAdd={(entry) => addJournalEntry(c.id, entry)}
              onDelete={(id) => {
                void deleteJournalEntry(c.id, id);
              }}
            />
          </MapsSection>
        ) : (
          <JournalSection
            entries={c.journal}
            onAdd={(entry) => addJournalEntry(c.id, entry)}
            onDelete={(id) => {
              void deleteJournalEntry(c.id, id);
            }}
          />
        )}
        {embeddedInSheet ? (
          <MapsSection title="Photos">
            <PhotosSection
              mapsLayout
              hideTitle
              sectionRef={photosSectionRef}
              photos={photos}
              onAddClick={openPhotoPicker}
              uploadFailed={uploadFailed}
              uploadFailedMessage={uploadFailedMessage}
              avantApresObligatoires={avantApresObligatoires}
              onPhotoLongPress={(photoId) => setPhotoActionId(photoId)}
            />
          </MapsSection>
        ) : (
          <PhotosSection
            sectionRef={photosSectionRef}
            photos={photos}
            onAddClick={openPhotoPicker}
            uploadFailed={uploadFailed}
            uploadFailedMessage={uploadFailedMessage}
            avantApresObligatoires={avantApresObligatoires}
            onPhotoLongPress={(photoId) => setPhotoActionId(photoId)}
          />
        )}
        {embeddedInSheet ? (
          <MapsSection title="Documents">
            <DocumentsSection
              mapsLayout
              hideTitle
              documents={c.documents}
              onRequestLink={requestLink}
              onOpenDocument={openDocument}
            />
          </MapsSection>
        ) : (
          <DocumentsSection
            documents={c.documents}
            onRequestLink={requestLink}
            onOpenDocument={openDocument}
          />
        )}
        {!embeddedInSheet ? (
          <p
            style={{
              margin: "12px 0 0",
              fontSize: 15,
              lineHeight: 1.35,
              color: "#8E8E93",
            }}
          >
            Les photos du chantier se joignent au devis et aux factures.
          </p>
        ) : null}
        {embeddedInSheet ? (
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            style={{
              display: "block",
              width: "100%",
              margin: "24px 0 0",
              padding: "10px 16px",
              border: "none",
              background: "transparent",
              color: "#007AFF",
              fontFamily: "inherit",
              fontSize: 17,
              fontWeight: 500,
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            Modifier le chantier
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          style={{
            display: "block",
            margin: "32px auto 0",
            padding: "8px 12px",
            border: "none",
            background: "transparent",
            color: "#FF3B30",
            fontFamily: "inherit",
            fontSize: 17,
            cursor: "pointer",
            WebkitTapHighlightColor: "transparent",
          }}
        >
          Supprimer le chantier
        </button>
      </div>
      </div>
      <ModalSheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {editOpen ? (
          <NewChantier
            onClose={() => setEditOpen(false)}
            onSave={handleEditSave}
            initial={c}
            heading="Modifier le chantier"
            submitLabel="Enregistrer"
            savingLabel="Enregistrement…"
          />
        ) : null}
      </ModalSheet>
      <ModalSheet
        open={pointageSheetOpen}
        onClose={() => setPointageSheetOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {pointageSheetOpen ? (
          <PointageSheet
            key={editingPointage?.id ?? "new"}
            team={team}
            initial={editingPointage}
            onClose={() => setPointageSheetOpen(false)}
            onSave={async (input) => {
              const result = await savePointage(
                c.id,
                input,
                editingPointage?.id,
              );
              if (result === "failed") return "failed";
              setPointageSheetOpen(false);
              setEditingPointage(null);
              return "ok";
            }}
          />
        ) : null}
      </ModalSheet>
      <ModalSheet
        open={rapportOpen}
        onClose={() => setRapportOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {rapportOpen ? (
          <RapportSheet
            chantier={c}
            members={members}
            statusName={displayedStatus.name}
            onClose={() => setRapportOpen(false)}
            onResult={(message, at) => {
              setRapportNotice(message);
              if (at) noteRapportEnvoye(c.id, at);
              if (!message.startsWith("Envoi")) setRapportOpen(false);
            }}
          />
        ) : null}
      </ModalSheet>
      {deleteOpen ? (
        <DeleteActionSheet
          title={c.title}
          onConfirm={handleDelete}
          onCancel={() => setDeleteOpen(false)}
        />
      ) : null}
      {statusSheetOpen ? (
        <ListActionSheet
          ariaLabel="Statut du chantier"
          actions={[
            ...chantierReglagesLive.suivi.statuts.map((statut) => ({
              label: statut.name,
              dotColor: statut.color,
              onSelect: () => {
                setStatusSheetOpen(false);
                const result = setChantierStatut(c.id, statut.id);
                if (statut.id !== STATUT_TERMINE_ID) return;
                if (result === "missing_avant_apres") {
                  setMissingPhotosOpen(true);
                  return;
                }
                if (result === "missing_checklist") {
                  setChecklistDoneOpen(true);
                  return;
                }
                if (result === "ok" && !displayedStatus.finished) offerRapport();
              },
            })),
            {
              label: "Automatique (selon les dates)",
              onSelect: () => {
                setStatusSheetOpen(false);
                setChantierStatut(c.id, null);
              },
            },
          ]}
          onCancel={() => setStatusSheetOpen(false)}
        />
      ) : null}
      {phaseSheetOpen ? (
        <ListActionSheet
          ariaLabel="Phase de la photo"
          actions={PHOTO_PHASE_GROUPS.map(({ label, phase }) => ({
            label,
            onSelect: () => {
              void applyPhotoPhase(phase);
            },
          }))}
          onCancel={closePhaseSheet}
        />
      ) : null}
      {photoActionId ? (
        <ListActionSheet
          ariaLabel="Photo"
          actions={[
            {
              label: "Changer de phase",
              onSelect: () => {
                setPhaseChangePhotoId(photoActionId);
                setPhotoActionId(null);
                setPhaseSheetOpen(true);
              },
            },
          ]}
          onCancel={() => setPhotoActionId(null)}
        />
      ) : null}
      {checklistDeleteId ? (
        <ListActionSheet
          ariaLabel="Supprimer l'élément"
          heading="Supprimer cet élément ?"
          actions={[
            {
              label: "Supprimer",
              destructive: true,
              onSelect: () => {
                const id = checklistDeleteId;
                setChecklistDeleteId(null);
                void deleteChecklistItem(c.id, id);
              },
            },
          ]}
          onCancel={() => setChecklistDeleteId(null)}
        />
      ) : null}
      {checklistDoneOpen ? (
        <ListActionSheet
          ariaLabel="Checklist incomplète"
          message={
            uncheckedChecklist === 1
              ? "1 élément de la checklist n'est pas coché."
              : `${uncheckedChecklist} éléments de la checklist ne sont pas cochés.`
          }
          actions={[
            {
              label: "Terminer quand même",
              emphasized: true,
              onSelect: () => {
                setChecklistDoneOpen(false);
                const result = markChantierDone(c.id, { ignoreChecklist: true });
                if (result === "missing_avant_apres") {
                  setMissingPhotosOpen(true);
                  return;
                }
                setPickerOpen(false);
                offerRapport();
              },
            },
          ]}
          onCancel={() => setChecklistDoneOpen(false)}
        />
      ) : null}
      {pointageDeleteId ? (
        <ListActionSheet
          ariaLabel="Supprimer le pointage"
          heading="Supprimer ce pointage ?"
          actions={[
            {
              label: "Supprimer",
              destructive: true,
              onSelect: () => {
                const id = pointageDeleteId;
                setPointageDeleteId(null);
                void deletePointage(c.id, id);
              },
            },
          ]}
          onCancel={() => setPointageDeleteId(null)}
        />
      ) : null}
      {missingPhotosOpen ? (
        <ListActionSheet
          ariaLabel="Photos manquantes"
          heading="Photos manquantes"
          message="Ajoute au moins une photo avant et une photo après travaux."
          actions={[
            {
              label: "Ajouter une photo",
              emphasized: true,
              onSelect: () => {
                setMissingPhotosOpen(false);
                openPhotoPicker();
              },
            },
          ]}
          onCancel={() => setMissingPhotosOpen(false)}
        />
      ) : null}
      {itinerarySheet}
      {documentOverlays}
      <ChantierSaveErrorToast />
    </div>
  </>
  );
}

const sectionTitle: CSSProperties = {
  margin: 0,
  fontSize: 22,
  fontWeight: 700,
  lineHeight: 1.2,
  color: "#000",
};

export function HeuresSection({
  pointages,
  mapsLayout,
  embedInFicheGroup,
  pointageName,
  membresRates,
  onAdd,
  onEdit,
  onRequestDelete,
}: {
  pointages: ChantierPointage[];
  mapsLayout?: boolean;
  embedInFicheGroup?: boolean;
  pointageName: (employeId: string | null) => string;
  membresRates: Record<string, { hourlyRate: string }>;
  onAdd: () => void;
  onEdit: (p: ChantierPointage) => void;
  onRequestDelete: (id: string) => void;
}) {
  const summary = useMemo(
    () => summarizeChantierPointages(pointages, membresRates),
    [pointages, membresRates],
  );
  const sorted = useMemo(
    () => [...pointages].sort((a, b) => b.jour.localeCompare(a.jour)),
    [pointages],
  );
  const layoutMaps = Boolean(mapsLayout || embedInFicheGroup);
  const addPill: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 4,
    height: 34,
    margin: 0,
    padding: "0 14px",
    border: "none",
    borderRadius: 17,
    background: "#FFFFFF",
    color: "#007AFF",
    fontFamily: "inherit",
    fontSize: 17,
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };
  const body =
    sorted.length === 0 ? (
      layoutMaps ? (
        <p className="chantier-fiche-empty-line">Aucune heure pointée</p>
      ) : (
        <div style={groupStyle}>
          <Row value="Aucune heure pointée" muted />
        </div>
      )
    ) : layoutMaps ? (
      <div>
        {sorted.map((p, i) => (
          <PointageRow
            key={p.id}
            pointage={p}
            last={i === sorted.length - 1}
            mapsLayout
            label={formatPointageDayShort(p.jour)}
            subtitle={`${pointageName(p.employeId)} · ${formatPointageDuration(p.minutes)}`}
            onEdit={() => onEdit(p)}
            onRequestDelete={() => onRequestDelete(p.id)}
          />
        ))}
        <PointageRow
          pointage={null}
          last
          mapsLayout
          label="Total"
          subtitle={
            summary.costLabel
              ? `${summary.totalLabel} · ${summary.costLabel}`
              : summary.totalLabel
          }
          onEdit={undefined}
          onRequestDelete={undefined}
        />
        {summary.showCostExclusionNote ? (
          <p className="chantier-fiche-empty-line">Coût hors heures sans taux</p>
        ) : null}
      </div>
    ) : (
      <div style={groupStyle}>
        {sorted.map((p) => (
          <PointageRow
            key={p.id}
            pointage={p}
            last={false}
            label={formatPointageDayShort(p.jour)}
            subtitle={`${pointageName(p.employeId)} · ${formatPointageDuration(p.minutes)}`}
            onEdit={() => onEdit(p)}
            onRequestDelete={() => onRequestDelete(p.id)}
          />
        ))}
        <PointageRow
          pointage={null}
          last
          label="Total"
          subtitle={
            summary.costLabel
              ? `${summary.totalLabel} · ${summary.costLabel}`
              : summary.totalLabel
          }
          onEdit={undefined}
          onRequestDelete={undefined}
        />
        {summary.showCostExclusionNote ? (
          <p className="chantier-fiche-empty-line">Coût hors heures sans taux</p>
        ) : null}
      </div>
    );

  const addButton = (
    <button type="button" style={addPill} onClick={onAdd}>
      <Plus size={18} strokeWidth={2.4} aria-hidden />
      Ajouter des heures
    </button>
  );

  if (embedInFicheGroup) {
    return (
      <>
        {sorted.length === 0 ? (
          <div className="chantier-fiche__row chantier-fiche__row--static">
            <span className="chantier-fiche__muted">Aucune heure</span>
          </div>
        ) : (
          body
        )}
        <button
          type="button"
          className="chantier-fiche__row chantier-fiche__row--action"
          onClick={onAdd}
        >
          <span className="chantier-fiche__action-label">
            <Plus size={17} strokeWidth={2.2} aria-hidden />
            Ajouter des heures
          </span>
        </button>
      </>
    );
  }

  if (mapsLayout) {
    return (
      <MapsSection title="Heures">
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            marginTop: -12,
            marginBottom: 12,
          }}
        >
          {addButton}
        </div>
        {body}
      </MapsSection>
    );
  }

  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          margin: "20px 32px 6px",
        }}
      >
        <p style={{ ...groupLabel, margin: 0 }}>Heures</p>
        {addButton}
      </div>
      {body}
    </>
  );
}

function PointageRow({
  pointage,
  last,
  mapsLayout,
  label,
  subtitle,
  onEdit,
  onRequestDelete,
}: {
  pointage: ChantierPointage | null;
  last: boolean;
  mapsLayout?: boolean;
  label: string;
  subtitle: string;
  onEdit?: () => void;
  onRequestDelete?: () => void;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const lockedRef = useRef(false);
  const movedRef = useRef(false);
  const swipeable = Boolean(pointage && onRequestDelete);

  const end = () => {
    const wasSwipe = movedRef.current;
    startRef.current = null;
    lockedRef.current = false;
    setDragging(false);
    movedRef.current = false;
    if (swipeable && dx <= -SWIPE_DELETE_PX) {
      setDx(0);
      onRequestDelete?.();
    } else {
      setDx(0);
      if (!wasSwipe && pointage && onEdit) onEdit();
    }
  };

  if (!swipeable) {
    return (
      <div
        className={mapsLayout ? "chantier-fiche-maps-row" : undefined}
        style={
          mapsLayout
            ? { padding: "6px 0", minHeight: 44, boxSizing: "border-box" }
            : {
                padding: "11px 16px",
                borderBottom: last ? "none" : FICHE_SEPARATOR,
                background: "#FFFFFF",
              }
        }
      >
        <Row label={label} value={subtitle} />
      </div>
    );
  }

  return (
    <div
      style={{
        position: "relative",
        overflow: "hidden",
        background: "#FF3B30",
        maxHeight: 600,
      }}
    >
      <span
        aria-hidden
        style={{
          position: "absolute",
          top: 0,
          right: 20,
          bottom: 0,
          display: "flex",
          alignItems: "center",
          color: "#FFFFFF",
          fontSize: 17,
          fontWeight: 600,
        }}
      >
        Supprimer
      </span>
      <div
        className={
          mapsLayout && !last ? "chantier-fiche-journal-row" : undefined
        }
        onPointerDown={(e) => {
          startRef.current = { x: e.clientX, y: e.clientY };
          lockedRef.current = false;
          movedRef.current = false;
        }}
        onPointerMove={(e) => {
          const st = startRef.current;
          if (!st) return;
          const mx = e.clientX - st.x;
          const my = e.clientY - st.y;
          if (!lockedRef.current) {
            if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) {
              lockedRef.current = true;
              setDragging(true);
              movedRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
            } else if (Math.abs(my) > 8) {
              startRef.current = null;
              return;
            } else {
              return;
            }
          }
          setDx(Math.min(0, mx));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        style={{
          display: "flex",
          alignItems: "center",
          padding: mapsLayout ? "12px 16px" : "11px 16px",
          background: "#FFFFFF",
          borderBottom:
            mapsLayout || last ? "none" : FICHE_SEPARATOR,
          transform: `translateX(${dx}px)`,
          transition: dragging
            ? "none"
            : "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)",
          touchAction: "pan-y",
        }}
      >
        <Row label={label} value={subtitle} />
      </div>
    </div>
  );
}

export function PointageSheet({
  team,
  initial,
  onClose,
  onSave,
}: {
  team: TeamMember[];
  initial: ChantierPointage | null;
  onClose: () => void;
  onSave: (input: PointageSaveInput) => Promise<"ok" | "failed">;
}) {
  const [employeId, setEmployeId] = useState<string | null>(
    initial?.employeId ?? null,
  );
  const [jour, setJour] = useState(initial?.jour ?? isoToday());
  const [hours, setHours] = useState(
    String(initial ? Math.floor(initial.minutes / 60) : 0),
  );
  const [minutes, setMinutes] = useState(
    String(initial ? initial.minutes % 60 : 0),
  );
  const [note, setNote] = useState(initial?.note ?? "");
  const [quiOpen, setQuiOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const quiLabel =
    employeId === null
      ? "Moi"
      : team.find((m) => m.id === employeId)
        ? memberFullName(team.find((m) => m.id === employeId)!)
        : "Ancien membre";

  const canSave =
    Number.parseInt(hours, 10) >= 0 &&
    (Number.parseInt(hours, 10) > 0 ||
      snapMinutesStep(Number.parseInt(minutes, 10) || 0) > 0);

  const handleSave = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    setSaveFailed(false);
    const h = Math.max(0, Number.parseInt(hours, 10) || 0);
    const m = snapMinutesStep(Number.parseInt(minutes, 10) || 0);
    const total = h * 60 + m;
    if (total <= 0) {
      setSaving(false);
      return;
    }
    const result = await onSave({
      employeId,
      jour,
      minutes: total,
      note,
    });
    setSaving(false);
    if (result === "failed") {
      setSaveFailed(true);
      return;
    }
  };

  return (
  <>
    <div className="chantier-form">
      <header className="chantier-form__nav">
        <button
          type="button"
          className="chantier-form__nav-btn chantier-form__nav-btn--cancel"
          onClick={onClose}
        >
          Annuler
        </button>
        <h1 className="chantier-form__nav-title">
          {initial ? "Modifier les heures" : "Ajouter des heures"}
        </h1>
        <button
          type="button"
          className="chantier-form__nav-btn chantier-form__nav-btn--save"
          disabled={!canSave || saving}
          onClick={() => void handleSave()}
        >
          {saving ? "Enregistrement…" : "Valider"}
        </button>
      </header>
      <div className="chantier-form__scroll">
        <section className="chantier-form__group">
          <button
            type="button"
            className="chantier-form__row chantier-form__row--nav"
            onClick={() => setQuiOpen(true)}
          >
            <span className="chantier-form__label">Qui</span>
            <span className="chantier-form__value">{quiLabel}</span>
            <ChevronRight
              className="chantier-form__chevron"
              size={17}
              strokeWidth={2.2}
              aria-hidden
            />
          </button>
          <label className="chantier-form__row">
            <span className="chantier-form__label">Jour</span>
            <input
              type="date"
              className="chantier-form__field"
              value={jour}
              onChange={(e) => setJour(e.target.value)}
            />
          </label>
          <div className="chantier-form__row">
            <span className="chantier-form__label">Durée</span>
            <input
              type="tel"
              inputMode="numeric"
              className="chantier-form__field"
              value={hours}
              onChange={(e) =>
                setHours(e.target.value.replace(/[^\d]/g, "").slice(0, 2))
              }
              aria-label="Heures"
              placeholder="0"
            />
            <input
              type="tel"
              inputMode="numeric"
              className="chantier-form__field"
              value={minutes}
              onChange={(e) => {
                const raw = Number.parseInt(
                  e.target.value.replace(/[^\d]/g, "").slice(0, 2),
                  10,
                );
                setMinutes(
                  String(
                    Number.isNaN(raw) ? 0 : snapMinutesStep(Math.min(45, raw)),
                  ),
                );
              }}
              aria-label="Minutes"
              placeholder="00"
            />
          </div>
        </section>
        <section className="chantier-form__group chantier-form__group--last">
          <textarea
            className="chantier-form__field chantier-form__field--notes"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (facultatif)"
            rows={3}
          />
        </section>
        {saveFailed ? (
          <p
            role="alert"
            style={{
              margin: "0 16px 16px",
              fontSize: 15,
              lineHeight: 1.3,
              color: "#FF3B30",
              textAlign: "center",
            }}
          >
            Enregistrement impossible, réessaie.
          </p>
        ) : null}
      </div>
    </div>
    {quiOpen ? (
      <ListActionSheet
        ariaLabel="Qui pointe les heures"
        actions={[
          {
            label: "Moi",
            onSelect: () => {
              setEmployeId(null);
              setQuiOpen(false);
            },
          },
          ...team.map((m) => ({
            label: memberFullName(m),
            onSelect: () => {
              setEmployeId(m.id);
              setQuiOpen(false);
            },
          })),
        ]}
        onCancel={() => setQuiOpen(false)}
      />
    ) : null}
  </>
  );
}

const SWIPE_DELETE_PX = 90;

export function ChecklistSection({
  items,
  mapsLayout,
  embedInFicheGroup,
  saveFailed,
  onSeedDefault,
  onToggle,
  onAdd,
  onRequestDelete,
}: {
  items: ChantierChecklistItem[];
  mapsLayout?: boolean;
  embedInFicheGroup?: boolean;
  saveFailed: boolean;
  onSeedDefault: () => void;
  onToggle: (id: string) => void;
  onAdd: (label: string) => void;
  onRequestDelete: (id: string) => void;
}) {
  const { done, total } = checklistProgress(items);
  const [draft, setDraft] = useState("");
  const [addingTask, setAddingTask] = useState(false);
  const taskInputRef = useRef<HTMLInputElement>(null);
  const title =
    total > 0 ? `Checklist ${done}/${total}` : "Checklist";
  const seedPill: CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    width: mapsLayout || embedInFicheGroup ? "100%" : "calc(100% - 64px)",
    margin: mapsLayout || embedInFicheGroup ? "0" : "8px 32px 0",
    height: 44,
    padding: "0 14px",
    border: "none",
    borderRadius: 12,
    background: "#FFFFFF",
    color: "#007AFF",
    fontFamily: "inherit",
    fontSize: 17,
    fontWeight: 600,
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };

  const failAlert = saveFailed ? (
    <p
      role="alert"
      style={{
        margin: "8px 0 0",
        fontSize: 15,
        lineHeight: 1.3,
        color: "#FF3B30",
        textAlign: "center",
      }}
    >
      Enregistrement impossible, réessaie.
    </p>
  ) : null;

  const addRow = (
    <div
      style={
        mapsLayout || embedInFicheGroup ? undefined : groupStyle
      }
    >
      <ReglageChamp
        label="Nouvel élément"
        value={draft}
        editing
        onChange={setDraft}
        last
        placeholder=""
      />
    </div>
  );

  const commitDraft = () => {
    const t = draft.trim();
    if (!t) return;
    onAdd(t);
    setDraft("");
    if (embedInFicheGroup) {
      setAddingTask(true);
      requestAnimationFrame(() => taskInputRef.current?.focus());
    }
  };

  const openFicheTaskDraft = () => {
    setAddingTask(true);
    requestAnimationFrame(() => taskInputRef.current?.focus());
  };

  const ficheTaskAddRow = embedInFicheGroup ? (
    addingTask ? (
      <div className="chantier-fiche__row chantier-fiche__row--static">
        <input
          ref={taskInputRef}
          type="text"
          className="chantier-fiche__task-text"
          value={draft}
          aria-label="Nouvelle tâche"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            commitDraft();
          }}
        />
      </div>
    ) : (
      <button
        type="button"
        className={`chantier-fiche__row chantier-fiche__row--action${
          total > 0 ? " chantier-fiche__row--add-task" : ""
        }`}
        onClick={openFicheTaskDraft}
      >
        <span className="chantier-fiche__action-label">
          <Plus size={17} strokeWidth={2.2} aria-hidden />
          Ajouter une tâche
        </span>
      </button>
    )
  ) : null;

  const body =
    total === 0 ? (
      <>
        <button type="button" style={seedPill} onClick={onSeedDefault}>
          Ajouter la checklist par défaut
        </button>
        {failAlert}
      </>
    ) : null;

  const addItemButton =
    total > 0 ? (
      <button
        type="button"
        onClick={commitDraft}
        style={{
          display: "block",
          width: mapsLayout || embedInFicheGroup ? "100%" : "calc(100% - 64px)",
          margin:
            mapsLayout || embedInFicheGroup ? "16px 0 0" : "8px 32px 0",
          padding: "12px 16px",
          border: "none",
          borderRadius: 12,
          background: "#007AFF",
          color: "#FFFFFF",
          fontFamily: "inherit",
          fontSize: 17,
          fontWeight: 600,
          cursor: "pointer",
          WebkitTapHighlightColor: "transparent",
        }}
      >
        Ajouter
      </button>
    ) : null;

  if (embedInFicheGroup) {
    return (
      <>
        {total === 0 ? body : null}
        {total > 0
          ? items.map((item, i) => (
              <ChecklistRow
                key={item.id}
                item={item}
                // La ligne « Ajouter une tâche » suit toujours : séparateur partout.
                last={false}
                fiche
                onToggle={() => onToggle(item.id)}
                onRequestDelete={() => onRequestDelete(item.id)}
              />
            ))
          : null}
        {ficheTaskAddRow}
        {failAlert}
      </>
    );
  }

  return mapsLayout ? (
    <MapsSection title={title}>
      {total === 0 ? body : (
        <>
          {items.map((item, i) => (
            <ChecklistRow
              key={item.id}
              item={item}
              last={i === items.length - 1}
              mapsLayout
              onToggle={() => onToggle(item.id)}
              onRequestDelete={() => onRequestDelete(item.id)}
            />
          ))}
          {addRow}
          {addItemButton}
          {failAlert}
        </>
      )}
    </MapsSection>
  ) : (
    <>
      <p style={{ ...groupLabel, margin: "20px 32px 6px" }}>{title}</p>
      {total === 0 ? (
        body
      ) : (
        <>
          <div style={groupStyle}>
            {items.map((item, i) => (
              <ChecklistRow
                key={item.id}
                item={item}
                last={i === items.length - 1}
                onToggle={() => onToggle(item.id)}
                onRequestDelete={() => onRequestDelete(item.id)}
              />
            ))}
          </div>
          {addRow}
          {addItemButton}
          {failAlert}
        </>
      )}
    </>
  );
}

function ChecklistRow({
  item,
  last,
  mapsLayout,
  fiche,
  onToggle,
  onRequestDelete,
}: {
  item: ChantierChecklistItem;
  last: boolean;
  mapsLayout?: boolean;
  /** Fiche chantier (carte groupée iOS) : cercle au retrait 16 pt, séparateur sous le texte. */
  fiche?: boolean;
  onToggle: () => void;
  onRequestDelete: () => void;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const lockedRef = useRef(false);
  const movedRef = useRef(false);

  const leading = item.fait ? (
    <Check
      className="chantier-form__team-check"
      size={20}
      strokeWidth={2.5}
      aria-hidden
    />
  ) : (
    <Circle size={20} strokeWidth={2} color="#C7C7CC" aria-hidden />
  );

  const end = () => {
    const wasSwipe = movedRef.current;
    startRef.current = null;
    lockedRef.current = false;
    setDragging(false);
    movedRef.current = false;
    if (dx <= -SWIPE_DELETE_PX) {
      setDx(0);
      onRequestDelete();
    } else {
      setDx(0);
      if (!wasSwipe) onToggle();
    }
  };

  return (
    <div
      style={{
        position: "relative",
        overflow: "hidden",
        background: "#FF3B30",
        maxHeight: 600,
      }}
    >
      <span
        aria-hidden
        style={{
          position: "absolute",
          top: 0,
          right: 20,
          bottom: 0,
          display: "flex",
          alignItems: "center",
          color: "#FFFFFF",
          fontSize: 17,
          fontWeight: 600,
        }}
      >
        Supprimer
      </span>
      <div
        className={
          fiche
            ? `chantier-fiche__row chantier-fiche__row--task${
                last ? "" : " chantier-fiche__row--sep-text"
              }`
            : mapsLayout && !last
              ? "chantier-fiche-journal-row"
              : undefined
        }
        role={fiche ? "checkbox" : undefined}
        aria-checked={fiche ? item.fait : undefined}
        onPointerDown={(e) => {
          startRef.current = { x: e.clientX, y: e.clientY };
          lockedRef.current = false;
          movedRef.current = false;
        }}
        onPointerMove={(e) => {
          const st = startRef.current;
          if (!st) return;
          const mx = e.clientX - st.x;
          const my = e.clientY - st.y;
          if (!lockedRef.current) {
            if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) {
              lockedRef.current = true;
              setDragging(true);
              movedRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
            } else if (Math.abs(my) > 8) {
              startRef.current = null;
              return;
            } else {
              return;
            }
          }
          setDx(Math.min(0, mx));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        style={
          fiche
            ? {
                transform: `translateX(${dx}px)`,
                transition: dragging
                  ? "none"
                  : "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)",
                touchAction: "pan-y",
              }
            : {
          display: "flex",
          alignItems: "center",
          padding: mapsLayout ? "12px 16px" : "11px 16px",
          background: "#FFFFFF",
          borderBottom:
            mapsLayout || last ? "none" : FICHE_SEPARATOR,
          transform: `translateX(${dx}px)`,
          transition: dragging
            ? "none"
            : "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)",
          touchAction: "pan-y",
        }
        }
      >
        {fiche ? (
          <>
            <span
              className={`chantier-fiche__task-check${
                item.fait ? " chantier-fiche__task-check--done" : ""
              }`}
              aria-hidden
            >
              {item.fait ? <Check size={14} strokeWidth={3} /> : null}
            </span>
            <span
              className={`chantier-fiche__task-text${
                item.fait ? " chantier-fiche__task-text--done" : ""
              }`}
            >
              {item.label}
            </span>
          </>
        ) : (
          <Row value={item.label} leading={leading} />
        )}
      </div>
    </div>
  );
}

function addCalendar(iso: string, years: number) {
  const d = new Date(iso);
  d.setFullYear(d.getFullYear() + years);
  return d;
}

function garantieDateLabel(iso: string) {
  return iso
    ? fmtDate(new Date(iso), "fr-FR", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";
}

export function GarantiesSection({
  termineAt,
  mapsLayout,
  hideTitle,
}: {
  termineAt: string;
  mapsLayout?: boolean;
  hideTitle?: boolean;
}) {
  const rows = [
    { label: "Parfait achèvement", until: addCalendar(termineAt, 1) },
    { label: "Décennale", until: addCalendar(termineAt, 10) },
  ];
  const body = rows.map((row) => {
    const past = row.until.getTime() < Date.now();
    return (
      <Row
        key={row.label}
        label={row.label}
        value={past ? "Échue" : `jusqu'au ${garantieDateLabel(row.until.toISOString())}`}
        muted={past}
      />
    );
  });
  if (mapsLayout) {
    return hideTitle ? (
      <>{body}</>
    ) : (
      <MapsSection title="Garanties">{body}</MapsSection>
    );
  }
  return (
    <>
      <p style={{ ...groupLabel, marginTop: 20 }}>Garanties</p>
      <div style={groupStyle}>{body}</div>
    </>
  );
}

let pendingChantierDeepLinkId: string | null = null;

export function queueChantierDeepLink(id: string) {
  const trimmed = id.trim();
  if (trimmed) pendingChantierDeepLinkId = trimmed;
}

export function takeChantierDeepLink(): string | null {
  return pendingChantierDeepLinkId;
}

export function clearChantierDeepLink() {
  pendingChantierDeepLinkId = null;
}

export function parseChantierIdFromUrl(url?: string): string | null {
  try {
    const base =
      typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const u = url ? new URL(url, base) : new URL(window.location.href);
    return u.searchParams.get("chantier")?.trim() || null;
  } catch {
    return null;
  }
}

export function stripChantierSearchParam() {
  if (typeof window === "undefined") return;
  const u = new URL(window.location.href);
  if (!u.searchParams.has("chantier")) return;
  u.searchParams.delete("chantier");
  const qs = u.searchParams.toString();
  window.history.replaceState(
    null,
    "",
    `${u.pathname}${qs ? `?${qs}` : ""}${u.hash}`,
  );
}

function chantierClientMeta(notes: string): {
  clientId?: string;
  devisId?: string;
} {
  const m = notes.match(/<!--akno-chantier-meta:([^>]+)-->/);
  if (!m?.[1]) return {};
  try {
    return JSON.parse(decodeURIComponent(m[1])) as {
      clientId?: string;
      devisId?: string;
    };
  } catch {
    return {};
  }
}

function stripChantierMetaNotes(notes: string) {
  return notes.replace(/<!--akno-chantier-meta:[^>]+-->\n?/g, "").trim();
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function RapportSheet({
  chantier,
  members,
  statusName,
  onClose,
  onResult,
}: {
  chantier: Chantier;
  members: TeamMember[];
  statusName: string;
  onClose: () => void;
  onResult: (message: string, sentAt?: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const contenu = readChantierReglages().finChantier.rapportContenu;

  useEffect(() => {
    let active = true;
    void (async () => {
      const meta = chantierClientMeta(chantier.notes);
      if (meta.clientId) {
        // client_fiches n'a pas de colonne id : clé = (artisan_id, cle).
        const { data: auth } = await supabase.auth.getUser();
        const artisanId = auth?.user?.id;
        const { data } = artisanId
          ? await supabase
              .from("client_fiches")
              .select("email")
              .eq("artisan_id", artisanId)
              .eq("cle", meta.clientId)
              .maybeSingle()
          : { data: null };
        const found = String((data as { email?: string } | null)?.email ?? "").trim();
        if (active && found) {
          setEmail(found);
          return;
        }
      }
      if (meta.devisId) {
        const { data } = await supabase
          .from("devis")
          .select("client_email")
          .eq("id", meta.devisId)
          .maybeSingle();
        const found = String(
          (data as { client_email?: string } | null)?.client_email ?? "",
        ).trim();
        if (active && found) setEmail(found);
      }
    })();
    return () => {
      active = false;
    };
  }, [chantier.notes]);

  const buildPdf = async () => {
    const byPerson = new Map<string, number>();
    for (const row of chantier.pointages) {
      const name =
        row.employeId === null
          ? "Moi"
          : memberFullName(
              members.find((m) => m.id === row.employeId) ?? {
                firstName: "Ancien",
                lastName: "membre",
              },
            );
      byPerson.set(name, (byPerson.get(name) ?? 0) + row.minutes);
    }
    const { makeChantierRapportPdf } = await loadRapportPdf();
    return makeChantierRapportPdf({
      title: chantier.title,
      client: chantier.client,
      address: chantier.address || chantier.adresse,
      phone: chantier.phone,
      startDate: chantier.startDate,
      endDate: chantier.endDate,
      statusName,
      notes: stripChantierMetaNotes(chantier.notes),
      include: contenu,
      photos: chantier.photos.map((photo) => ({
        phase: photo.phase ?? "pendant",
        src: photo.dataUrl,
      })),
      hours: [...byPerson.entries()].map(([name, minutes]) => ({
        name,
        minutes,
      })),
      journal: chantier.journal.map((entry) => ({
        date: entry.date,
        text: entry.text,
      })),
      checklist: chantier.checklist.map((item) => ({
        label: item.label,
        fait: item.fait,
      })),
    });
  };

  const preview = async () => {
    if (previewing) return;
    setPreviewing(true);
    try {
      const pdf = await buildPdf();
      const url = URL.createObjectURL(pdf.output("blob"));
      window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } finally {
      setPreviewing(false);
    }
  };

  const send = async () => {
    if (!validEmail(email) || sending) return;
    setSending(true);
    try {
      const pdf = await buildPdf();
      const { rapportPdfBase64 } = await loadRapportPdf();
      const res = await api("/api/account", {
        action: "chantier_rapport",
        chantier_id: chantier.id,
        email: email.trim(),
        pdf_base64: rapportPdfBase64(pdf),
      });
      if (!res.ok) {
        onResult("Envoi impossible, réessaie.");
        return;
      }
      const at =
        typeof res.rapport_envoye_at === "string"
          ? res.rapport_envoye_at
          : new Date().toISOString();
      onResult(`Rapport envoyé à ${email.trim()}`, at);
    } catch {
      onResult("Envoi impossible, réessaie.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="chantier-form">
      <header className="chantier-form__nav">
        <button
          type="button"
          className="chantier-form__nav-btn chantier-form__nav-btn--cancel"
          onClick={onClose}
        >
          Plus tard
        </button>
        <h1 className="chantier-form__nav-title">Envoyer le rapport au client ?</h1>
        <button
          type="button"
          className="chantier-form__nav-btn chantier-form__nav-btn--save"
          disabled={!validEmail(email) || sending}
          onClick={() => void send()}
        >
          {sending ? "Envoi…" : "Envoyer"}
        </button>
      </header>
      <div className="chantier-form__scroll">
        <section className="chantier-form__group">
          <button
            type="button"
            className="chantier-form__row chantier-form__row--nav"
            onClick={() => void preview()}
          >
            <span className="chantier-form__label">
              {previewing ? "Préparation…" : "Aperçu"}
            </span>
            <ChevronRight
              className="chantier-form__chevron"
              size={17}
              strokeWidth={2.2}
              aria-hidden
            />
          </button>
          <label className="chantier-form__row">
            <span className="chantier-form__label">Email</span>
            <input
              type="email"
              inputMode="email"
              className="chantier-form__field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="client@email.fr"
              autoComplete="email"
            />
          </label>
        </section>
      </div>
    </div>
  );
}

function formatJournalDate(iso: string) {
  const d = new Date(iso);
  const day = fmtDate(d, "fr-FR", { day: "numeric", month: "long" });
  const time = fmtTime(d, "fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${day}, ${time}`;
}

function JournalRow({
  entry,
  last,
  mapsLayout,
  onDelete,
}: {
  entry: JournalEntry;
  last: boolean;
  mapsLayout?: boolean;
  onDelete: () => void;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [gone, setGone] = useState(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const lockedRef = useRef(false);

  const end = () => {
    startRef.current = null;
    lockedRef.current = false;
    setDragging(false);
    if (dx <= -SWIPE_DELETE_PX) {
      setGone(true);
      setDx(-400);
      window.setTimeout(onDelete, 180);
    } else {
      setDx(0);
    }
  };

  return (
    <div
      style={{
        position: "relative",
        overflow: "hidden",
        background: "#FF3B30",
        maxHeight: gone ? 0 : 600,
        opacity: gone ? 0 : 1,
        transition: gone ? "max-height 0.2s ease 0.1s, opacity 0.2s" : undefined,
      }}
    >
      <span
        aria-hidden
        style={{
          position: "absolute",
          top: 0,
          right: 20,
          bottom: 0,
          display: "flex",
          alignItems: "center",
          color: "#FFFFFF",
          fontSize: 17,
          fontWeight: 600,
        }}
      >
        Supprimer
      </span>
      <div
        className={
          mapsLayout && !last ? "chantier-fiche-journal-row" : undefined
        }
        onPointerDown={(e) => {
          startRef.current = { x: e.clientX, y: e.clientY };
          lockedRef.current = false;
        }}
        onPointerMove={(e) => {
          const st = startRef.current;
          if (!st) return;
          const mx = e.clientX - st.x;
          const my = e.clientY - st.y;
          if (!lockedRef.current) {
            if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) {
              lockedRef.current = true;
              setDragging(true);
              e.currentTarget.setPointerCapture(e.pointerId);
            } else if (Math.abs(my) > 8) {
              startRef.current = null;
              return;
            } else {
              return;
            }
          }
          setDx(Math.min(0, mx));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: 12,
          padding: "12px 16px",
          background: "#FFFFFF",
          borderBottom:
            mapsLayout || last ? "none" : FICHE_SEPARATOR,
          transform: `translateX(${dx}px)`,
          transition: dragging
            ? "none"
            : "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)",
          touchAction: "pan-y",
          userSelect: "none",
          WebkitUserSelect: "none",
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.3, color: "#8E8E93" }}>
            {formatJournalDate(entry.date)}
          </p>
          {entry.text ? (
            <p
              style={{
                margin: "2px 0 0",
                fontSize: 17,
                lineHeight: 1.3,
                color: "#000",
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
              }}
            >
              {entry.text}
            </p>
          ) : null}
        </div>
        {entry.photo ? (
          <img
            decoding="async"
            loading="lazy"
            src={entry.photo}
            alt=""
            draggable={false}
            style={{
              flex: "none",
              width: 56,
              height: 56,
              borderRadius: 8,
              objectFit: "cover",
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

export function JournalSection({
  entries,
  onAdd,
  onDelete,
  mapsLayout,
  hideTitle,
  embedInFicheGroup,
}: {
  entries: JournalEntry[];
  onAdd: (entry: {
    text: string;
    photoFile?: File;
  }) => Promise<"ok" | "upload_failed">;
  onDelete: (id: string) => void;
  mapsLayout?: boolean;
  hideTitle?: boolean;
  embedInFicheGroup?: boolean;
}) {
  const [composing, setComposing] = useState(false);
  const [text, setText] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const sorted = useMemo(
    () => [...entries].sort((a, b) => b.date.localeCompare(a.date)),
    [entries],
  );

  const close = () => {
    setComposing(false);
    setText("");
    setPhotoFile(null);
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoPreview(null);
    setUploadError(false);
  };

  const canSave = text.trim().length > 0 || photoFile !== null;

  const save = () => {
    if (!canSave) return;
    void (async () => {
      const result = await onAdd({
        text: text.trim(),
        ...(photoFile ? { photoFile } : {}),
      });
      if (result === "upload_failed") {
        setUploadError(true);
        return;
      }
      close();
    })();
  };

  const smallPill: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 4,
    height: 34,
    margin: 0,
    padding: "0 14px",
    border: "none",
    borderRadius: 17,
    background: "#FFFFFF",
    color: "#007AFF",
    fontFamily: "inherit",
    fontSize: 17,
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };

  const titleStyle: CSSProperties = mapsLayout
    ? { margin: 0, fontSize: 15, fontWeight: 600, color: "#000" }
    : sectionTitle;

  if (embedInFicheGroup) {
    return (
      <>
        {sorted.length > 0 ? (
          <div className="chantier-fiche-journal-list">
            {sorted.map((e, i) => (
              <JournalRow
                key={e.id}
                entry={e}
                last={i === sorted.length - 1}
                mapsLayout
                onDelete={() => onDelete(e.id)}
              />
            ))}
          </div>
        ) : null}
        {composing ? (
          <div className="chantier-fiche__row chantier-fiche__row--static">
            <textarea
              ref={areaRef}
              data-tour="mission-journal-text"
              className="chantier-fiche__task-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Écrire une note…"
              rows={3}
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f || !f.type.startsWith("image/")) return;
                if (photoPreview) URL.revokeObjectURL(photoPreview);
                setPhotoFile(f);
                setPhotoPreview(URL.createObjectURL(f));
              }}
            />
            {photoPreview ? (
              <img
                src={photoPreview}
                alt=""
                className="chantier-fiche__photo-thumb"
              />
            ) : null}
            {uploadError ? (
              <p role="alert" className="chantier-fiche__muted">
                Envoi impossible, réessaie.
              </p>
            ) : null}
            <button
              type="button"
              className="chantier-fiche__row chantier-fiche__row--action"
              disabled={!canSave}
              data-tour="mission-journal-ajouter"
              onClick={save}
            >
              <span className="chantier-fiche__action-label">Enregistrer</span>
            </button>
            <button
              type="button"
              className="chantier-fiche__row chantier-fiche__row--action"
              onClick={close}
            >
              <span className="chantier-fiche__action-label">Annuler</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="chantier-fiche__row chantier-fiche__row--action"
            data-tour="mission-chantier-journal-note"
            onClick={() => {
              setComposing(true);
              requestAnimationFrame(() => areaRef.current?.focus());
            }}
          >
            <span className="chantier-fiche__action-label">
              <Plus size={17} strokeWidth={2.2} aria-hidden />
              Ajouter une note
            </span>
          </button>
        )}
      </>
    );
  }

  return (
    <section style={{ marginBottom: mapsLayout ? 0 : 28 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 12,
        }}
      >
        {hideTitle ? <span /> : <h3 style={titleStyle}>Journal</h3>}
        {!composing ? (
          <button
            type="button"
            style={smallPill}
            data-tour="mission-chantier-journal-note"
            onClick={() => {
              setComposing(true);
              requestAnimationFrame(() => areaRef.current?.focus());
            }}
          >
            <Plus size={18} strokeWidth={2.4} aria-hidden />
            Note
          </button>
        ) : null}
      </div>

      {composing ? (
        <div
          style={{
            marginBottom: 12,
            padding: 12,
            borderRadius: 12,
            background: "#FFFFFF",
          }}
        >
          <textarea
            ref={areaRef}
            data-tour="mission-journal-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Écrire une note…"
            rows={3}
            style={{
              display: "block",
              width: "100%",
              boxSizing: "border-box",
              border: "none",
              outline: "none",
              resize: "none",
              background: "transparent",
              fontFamily: "inherit",
              fontSize: 17,
              lineHeight: 1.3,
              color: "#000",
            }}
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f || !f.type.startsWith("image/")) return;
              if (photoPreview) URL.revokeObjectURL(photoPreview);
              setPhotoFile(f);
              setPhotoPreview(URL.createObjectURL(f));
            }}
          />
          {photoPreview ? (
            <div style={{ position: "relative", width: 72, marginTop: 8 }}>
              <img
                src={photoPreview}
                alt=""
                style={{
                  display: "block",
                  width: 72,
                  height: 72,
                  borderRadius: 8,
                  objectFit: "cover",
                }}
              />
              <button
                type="button"
                aria-label="Retirer la photo"
                onClick={() => {
                  if (photoPreview) URL.revokeObjectURL(photoPreview);
                  setPhotoPreview(null);
                  setPhotoFile(null);
                }}
                style={{
                  position: "absolute",
                  top: -6,
                  right: -6,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 22,
                  height: 22,
                  padding: 0,
                  border: "none",
                  borderRadius: "50%",
                  background: "rgba(60, 60, 67, 0.8)",
                  color: "#FFFFFF",
                }}
              >
                <X size={13} strokeWidth={2.6} aria-hidden />
              </button>
            </div>
          ) : null}
          {uploadError ? (
            <p role="alert" style={{ margin: "8px 0 0", fontSize: 15, color: "#FF3B30" }}>
              Envoi impossible, réessaie.
            </p>
          ) : null}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginTop: 10,
            }}
          >
            <button
              type="button"
              style={{ ...smallPill, background: "#F2F2F7" }}
              onClick={() => fileRef.current?.click()}
            >
              <Camera size={18} strokeWidth={2.2} aria-hidden />
              Photo
            </button>
            <span style={{ flex: 1 }} />
            <button
              type="button"
              style={{ ...smallPill, background: "#F2F2F7" }}
              onClick={close}
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={!canSave}
              data-tour="mission-journal-ajouter"
              style={{
                ...smallPill,
                background: "#007AFF",
                color: "#FFFFFF",
                fontWeight: 600,
                opacity: canSave ? 1 : 0.4,
              }}
              onClick={save}
            >
              Ajouter
            </button>
          </div>
        </div>
      ) : null}

      {sorted.length === 0 ? (
        !composing ? (
          mapsLayout ? (
            <p className="chantier-fiche-empty-line">Aucune note</p>
          ) : (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: 64,
                borderRadius: 12,
                background: "#FFFFFF",
                color: "#8E8E93",
                fontSize: 17,
              }}
            >
              Aucune note pour l&apos;instant
            </div>
          )
        ) : null
      ) : (
        <div
          className={mapsLayout ? "chantier-fiche-journal-list" : undefined}
          style={{
            borderRadius: mapsLayout ? 0 : 12,
            overflow: "hidden",
            background: mapsLayout ? "transparent" : "#FFFFFF",
          }}
        >
          {sorted.map((e, i) => (
            <JournalRow
              key={e.id}
              entry={e}
              last={i === sorted.length - 1}
              mapsLayout={mapsLayout}
              onDelete={() => onDelete(e.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function PhotoGridCell({
  photo,
  index,
  onLongPress,
}: {
  photo: ChantierPhoto;
  index: number;
  onLongPress: () => void;
}) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  return (
    <img
      decoding="async"
      loading="lazy"
      src={photo.dataUrl}
      alt={`Photo ${index + 1}`}
      draggable={false}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={() => {
        clearTimer();
        timerRef.current = setTimeout(() => {
          onLongPress();
        }, 500);
      }}
      onPointerUp={clearTimer}
      onPointerLeave={clearTimer}
      onPointerCancel={clearTimer}
      style={{
        display: "block",
        width: "100%",
        aspectRatio: "1 / 1",
        objectFit: "cover",
        borderRadius: 12,
        background: "#F2F2F7",
      }}
    />
  );
}

function PhotosSection({
  sectionRef,
  photos,
  onAddClick,
  uploadFailed,
  uploadFailedMessage,
  avantApresObligatoires,
  onPhotoLongPress,
  mapsLayout,
  hideTitle,
}: {
  sectionRef: RefObject<HTMLElement | null>;
  photos: ChantierPhoto[];
  onAddClick: () => void;
  uploadFailed: boolean;
  uploadFailedMessage?: string;
  avantApresObligatoires: boolean;
  onPhotoLongPress: (photoId: string) => void;
  mapsLayout?: boolean;
  hideTitle?: boolean;
}) {
  const titleStyle: CSSProperties = mapsLayout
    ? { margin: 0, fontSize: 15, fontWeight: 600, color: "#000" }
    : sectionTitle;
  const photosByPhase = useMemo(() => {
    const map: Record<ChantierPhotoPhase, ChantierPhoto[]> = {
      avant: [],
      pendant: [],
      apres: [],
    };
    for (const photo of photos) {
      const phase = photo.phase ?? "pendant";
      map[phase].push(photo);
    }
    return map;
  }, [photos]);

  const showGrouped =
    photos.length > 0 ||
    avantApresObligatoires;

  const gridStyle: CSSProperties = {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: 8,
  };

  return (
    <section ref={sectionRef} style={{ marginBottom: mapsLayout ? 0 : undefined }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 12,
        }}
      >
        {hideTitle ? <span /> : <h3 style={titleStyle}>Photos</h3>}
        <button
          type="button"
          onClick={onAddClick}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            height: 34,
            padding: "0 14px",
            border: "none",
            borderRadius: 17,
            background: "#FFFFFF",
            color: "#007AFF",
            fontFamily: "inherit",
            fontSize: 17,
            cursor: "pointer",
            WebkitTapHighlightColor: "transparent",
          }}
        >
          <Plus size={18} strokeWidth={2.4} aria-hidden />
          Ajouter
        </button>
      </div>

      {uploadFailed ? (
        <p
          role="alert"
          style={{
            margin: "0 0 10px",
            fontSize: 15,
            lineHeight: 1.3,
            color: "#FF3B30",
            textAlign: "center",
          }}
        >
          {uploadFailedMessage || "Envoi impossible, réessaie."}
        </p>
      ) : null}

      {!showGrouped ? (
        mapsLayout ? (
          <p className="chantier-fiche-empty-line">Aucune photo</p>
        ) : (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              height: 100,
              borderRadius: 12,
              background: "#FFFFFF",
              color: "#8E8E93",
              fontSize: 17,
            }}
          >
            <Camera size={20} strokeWidth={2} aria-hidden />
            Aucune photo pour l&apos;instant
          </div>
        )
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {PHOTO_PHASE_GROUPS.map(({ phase, label }) => {
            const groupPhotos = photosByPhase[phase];
            const isEmpty = groupPhotos.length === 0;
            if (isEmpty) {
              if (phase === "pendant") return null;
              if (!avantApresObligatoires) return null;
              return (
                <div key={phase}>
                  {mapsLayout ? (
                    <h3 className="chantier-fiche-maps-section__title">
                      {label}
                    </h3>
                  ) : (
                    <h4 style={{ ...sectionTitle, margin: "0 0 8px" }}>{label}</h4>
                  )}
                  <p className="chantier-fiche-empty-line">Aucune photo</p>
                </div>
              );
            }
            return (
              <div key={phase}>
                {mapsLayout ? (
                  <h3 className="chantier-fiche-maps-section__title">{label}</h3>
                ) : (
                  <h4 style={{ ...sectionTitle, margin: "0 0 8px" }}>{label}</h4>
                )}
                <div style={gridStyle}>
                  {groupPhotos.map((photo, i) => (
                    <PhotoGridCell
                      key={photo.id}
                      photo={photo}
                      index={i}
                      onLongPress={() => onPhotoLongPress(photo.id)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const DOC_STATUS_COLOR: Record<ChantierDocumentStatus, string> = {
  Signé: "#34C759",
  Payée: "#34C759",
  "En attente": "#FF9500",
  Brouillon: "#8E8E93",
  Refusé: "#FF3B30",
};

const DOC_ICON_PX = 44;
const DOC_ROW_INSET_PX = 16;
const DOC_ICON_GAP_PX = 12;

function formatAmount(amount: number) {
  return fmtNumber(amount, "fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatDocDate(iso: string) {
  return fmtDate(new Date(`${iso}T12:00:00`), "fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function DocumentsSection({
  documents,
  mapsLayout,
  hideTitle,
  embedInFicheGroup,
  onRequestLink,
  onOpenDocument,
}: {
  documents: ChantierDocument[];
  mapsLayout?: boolean;
  hideTitle?: boolean;
  embedInFicheGroup?: boolean;
  onRequestLink?: () => void;
  onOpenDocument?: (doc: ChantierDocument) => void;
}) {
  const linkRow = onRequestLink ? (
    <button
      type="button"
      className="chantier-fiche__row chantier-fiche__row--action"
      onClick={onRequestLink}
    >
      <span className="chantier-fiche__action-label">
        <Plus size={17} strokeWidth={2.2} aria-hidden />
        Lier un devis ou une facture
      </span>
    </button>
  ) : null;
  const rowButtonReset: CSSProperties = {
    width: "100%",
    margin: 0,
    border: "none",
    background: "transparent",
    font: "inherit",
    textAlign: "left",
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };
  const titleStyle: CSSProperties = mapsLayout
    ? { margin: "0 0 4px", fontSize: 15, fontWeight: 600, color: "#000" }
    : { ...sectionTitle, marginBottom: 12 };

  if (embedInFicheGroup) {
    return (
      <>
        {documents.length === 0 ? (
          <>
            <div className="chantier-fiche__row chantier-fiche__row--static">
              <span className="chantier-fiche__muted">Aucun document</span>
            </div>
            {linkRow}
          </>
        ) : (
          <>
          {documents.map((d) => (
            <button
              key={`${d.kind ?? "doc"}:${d.id}`}
              type="button"
              className="chantier-fiche__row chantier-fiche__row--doc"
              style={rowButtonReset}
              disabled={!onOpenDocument}
              onClick={onOpenDocument ? () => onOpenDocument(d) : undefined}
            >
              <span className="chantier-fiche__doc-icon" aria-hidden>
                <FileText size={20} strokeWidth={2} />
              </span>
              <div className="chantier-fiche__doc-main">
                <span className="chantier-fiche__doc-title">{d.title}</span>
                <span className="chantier-fiche__doc-badge">{d.status}</span>
              </div>
              <span className="chantier-fiche__doc-amount">
                {formatAmount(d.amount)}
              </span>
            </button>
          ))}
          {linkRow}
          </>
        )}
      </>
    );
  }

  return (
    <section style={{ marginTop: mapsLayout ? 0 : 28 }}>
      {hideTitle ? null : (
        <h3 style={titleStyle}>{mapsLayout ? "Documents" : "Documents liés"}</h3>
      )}
      <div
        style={{
          background: mapsLayout ? "transparent" : "#FFFFFF",
          borderRadius: mapsLayout ? 0 : 12,
          overflow: "hidden",
        }}
      >
        {documents.length === 0 ? (
          mapsLayout ? (
            <p className="chantier-fiche-empty-line">Aucun document</p>
          ) : (
            <p
              style={{
                margin: 0,
                padding: "14px 16px",
                fontSize: 17,
                color: "#8E8E93",
              }}
            >
              Aucun document lié.
            </p>
          )
        ) : (
          documents.map((d, i) => (
            <button
              key={`${d.kind ?? "doc"}:${d.id}`}
              type="button"
              disabled={!onOpenDocument}
              onClick={onOpenDocument ? () => onOpenDocument(d) : undefined}
              style={{
                ...rowButtonReset,
                display: "flex",
                alignItems: "center",
                gap: DOC_ICON_GAP_PX,
                paddingLeft: DOC_ROW_INSET_PX,
                paddingRight: 0,
                paddingTop: 0,
                paddingBottom: 0,
                color: "inherit",
              }}
            >
              <span
                aria-hidden
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flex: "none",
                  width: DOC_ICON_PX,
                  height: DOC_ICON_PX,
                  borderRadius: 12,
                  background: "#F2F2F7",
                  color: "#007AFF",
                }}
              >
                <FileText size={22} strokeWidth={2} />
              </span>
              <div
                className={
                  mapsLayout && i !== documents.length - 1
                    ? "chantier-fiche-doc-row"
                    : undefined
                }
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: `12px ${DOC_ROW_INSET_PX}px 12px 0`,
                  borderBottom:
                    i === documents.length - 1
                      ? "none"
                      : mapsLayout
                        ? "none"
                        : FICHE_SEPARATOR,
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p
                    style={{
                      margin: 0,
                      fontSize: 17,
                      lineHeight: 1.25,
                      color: "#000",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {d.title}
                  </p>
                  <p
                    style={{
                      margin: "2px 0 0",
                      fontSize: 15,
                      lineHeight: 1.3,
                      color: "#8E8E93",
                    }}
                  >
                    <span style={{ fontWeight: 700, color: "#000" }}>
                      {formatAmount(d.amount)}
                    </span>
                    {" · "}
                    {formatDocDate(d.date)}
                  </p>
                </div>
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    flex: "none",
                    fontSize: 15,
                    color: "#3C3C43",
                  }}
                >
                  <span
                    aria-hidden
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: DOC_STATUS_COLOR[d.status],
                    }}
                  />
                  {d.status}
                </span>
              </div>
            </button>
          ))
        )}
        {onRequestLink ? (
          <button
            type="button"
            onClick={onRequestLink}
            style={{
              ...rowButtonReset,
              display: "flex",
              alignItems: "center",
              gap: 8,
              minHeight: 44,
              padding: `12px ${DOC_ROW_INSET_PX}px`,
              fontSize: 17,
              color: "#007AFF",
            }}
          >
            <Plus size={17} strokeWidth={2.2} aria-hidden />
            Lier un devis ou une facture
          </button>
        ) : null}
      </div>
    </section>
  );
}

function ActionButton({
  icon,
  label,
  primary,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  primary?: boolean;
  onClick?: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const release = () => setPressed(false);
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      onPointerDown={() => onClick && setPressed(true)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        minWidth: 0,
        height: 56,
        margin: 0,
        padding: "0 4px",
        border: "none",
        borderRadius: 12,
        background: primary ? "#007AFF" : "#FFFFFF",
        color: primary ? "#FFFFFF" : "#007AFF",
        fontFamily: "inherit",
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1.1,
        opacity: !onClick ? 0.4 : pressed ? 0.7 : 1,
        transition: "opacity 0.12s ease",
        cursor: onClick ? "pointer" : "default",
        WebkitTapHighlightColor: "transparent",
        boxSizing: "border-box",
      }}
    >
      <span
        aria-hidden
        style={{ display: "flex", flex: "none", lineHeight: 0 }}
      >
        {icon}
      </span>
      <span
        style={{
          maxWidth: "100%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </span>
    </button>
  );
}

function Row({
  label,
  value,
  onClick,
  muted,
  multiline,
  leading,
  rowClassName,
}: {
  label?: string;
  value: string;
  onClick?: () => void;
  muted?: boolean;
  multiline?: boolean;
  leading?: ReactNode;
  rowClassName?: string;
}) {
  const content = (
    <>
      {leading}
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        {label ? (
          <span style={{ fontSize: 13, color: "#6E6E73" }}>{label}</span>
        ) : null}
        <span
          style={{
            fontSize: 17,
            lineHeight: 1.3,
            color: muted ? "#8E8E93" : onClick ? "#007AFF" : "#000",
            whiteSpace: multiline ? "pre-wrap" : undefined,
          }}
        >
          {value}
        </span>
      </span>
      {onClick ? (
        <ChevronRight size={18} strokeWidth={2} color="#C7C7CC" aria-hidden />
      ) : null}
    </>
  );
  const style: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: "100%",
    minHeight: 44,
    margin: 0,
    padding: "10px 16px",
    border: "none",
    borderBottom: rowClassName?.includes("chantier-fiche-maps-row")
      ? "none"
      : FICHE_SEPARATOR,
    background: "transparent",
    textAlign: "left",
    boxSizing: "border-box",
    fontFamily: "inherit",
  };
  return onClick ? (
    <button
      type="button"
      className={rowClassName}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={{ ...style, cursor: "pointer", WebkitTapHighlightColor: "transparent" }}
    >
      {content}
    </button>
  ) : (
    <div className={rowClassName} style={style}>
      {content}
    </div>
  );
}

type ChantierFicheState = {
  open: (id: string) => void;
  close: () => void;
  chantier: Chantier | null;
  openEmployee: (memberId: string) => void;
  closeEmployee: () => void;
  employeeId: string | null;
};

const ChantierFicheContext = createContext<ChantierFicheState>({
  open: () => {},
  close: () => {},
  chantier: null,
  openEmployee: () => {},
  closeEmployee: () => {},
  employeeId: null,
});

export function useOpenChantierFiche() {
  return useContext(ChantierFicheContext).open;
}

export function useChantierFiche() {
  return useContext(ChantierFicheContext);
}

export function ChantierFicheProvider({ children }: { children: ReactNode }) {
  const { chantiers } = useChantiers();
  const { members } = useTeam();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [employeeId, setEmployeeId] = useState<string | null>(null);

  const chantier = useMemo(
    () =>
      selectedId ? chantiers.find((c) => c.id === selectedId) ?? null : null,
    [chantiers, selectedId],
  );

  const open = useCallback(
    (id: string) => {
      if (chantiers.some((c) => c.id === id)) setSelectedId(id);
    },
    [chantiers],
  );

  const close = useCallback(() => setSelectedId(null), []);

  const openEmployee = useCallback(
    (id: string) => {
      if (members.some((m) => m.id === id)) setEmployeeId(id);
    },
    [members],
  );

  const closeEmployee = useCallback(() => setEmployeeId(null), []);

  const value = useMemo(
    () => ({
      open,
      close,
      chantier,
      openEmployee,
      closeEmployee,
      employeeId,
    }),
    [open, close, chantier, openEmployee, closeEmployee, employeeId],
  );

  return (
    <ChantierFicheContext.Provider value={value}>
      {children}
    </ChantierFicheContext.Provider>
  );
}
