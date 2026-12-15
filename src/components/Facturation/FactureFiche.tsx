import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  BellRing,
  ChevronLeft,
  Copy,
  FileText,
  HandCoins,
  Send,
  Undo2,
} from "lucide-react";
import { SuccessHud } from "../SuccessHud";
import EllipsisIcon from "../../assets/icons/ellipsis.svg?react";
import { MorphMenu } from "../MorphMenu/MorphMenu";
import type { NouveauDocLaunch } from "./NouveauDoc";
import {
  documentTotalsBreakdown,
  findDevisIdByNumber,
  formatClientSnapshotAddress,
} from "../../store/devis";
import { factureDetailToDDoc } from "../../lib/devisDoc";
import { factureNatureLabel } from "../../lib/conformite";
import { loadMakePdf } from "../../lib/loadDevisPdf";
import {
  bootstrapEntrepriseDocumentCoOnAuth,
  ensureDocumentCoFromArtisans,
} from "../../store/facturationSettings";
import {
  markFacturePaid,
  resolveFactureClientContactId,
  type FacturePaymentMode,
} from "../../store/factures";
import { postManualRelance } from "../../lib/relancesApi";
import { FactureApercuFromDetail } from "./ApercuDoc";
import { ClientFicheScreen } from "./ClientFiche";
import { PushPage } from "../StablePushPage";
import { EnvoiSheet } from "../EnvoiSheet";
import {
  FACTURE_AVOIR_STATUS_COLOR,
  FACTURE_AVOIR_STATUS_LABEL,
  FACTURE_STATUS_COLOR,
  canCreateAvoirFromFacture,
  canReleaseRetenueGarantie,
  createPartialAvoirFromFacture,
  createRetenueGarantieReleaseFacture,
  createTotalAvoirFromFacture,
  deleteFacture,
  factureDeletionBlockedReason,
  formatFactureAmountTtc,
  getFactureCurrency,
  formatFactureDisplayNumber,
  getAvoirBillableLinesForFacture,
  getFactureDetail,
  markFactureSeen,
  markFactureSentLocally,
  refreshFactureFromSupabase,
  subscribeFacturePersistErrors,
  previewPartialAvoir,
  type FactureDetail,
  type FactureHistoryEntry,
  type FactureLine,
  type PartialAvoirLineSelection,
} from "../../store/factures";
import {
  motionPushPanelPhase,
  motionPushUnderTarget,
  motionTransitionStandard,
} from "../../lib/motion";
import { fmtDate, fmtTime } from "../../lib/intlCache";

const BG = "#f2f2f7";
const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
const NAV_H = 44;
const NAV_Z = 70;
const PUSH_BACK_GUTTER = 60;
const COLLAPSE_PX = 100;
const NAV_SCROLL_THRESHOLD_PX = 4;
const NAV_BAR_FADE_MS = 150;
const FOOTER_PAD_Y = 12;
const FOOTER_BTN_H = 50;

const FOOTER_SAFE_PAD = 8;
const OVERLAY_OPEN_MS = 300;
const SCROLL_PAD_BOTTOM = `calc(env(safe-area-inset-bottom, 0px) + ${
  FOOTER_PAD_Y + FOOTER_BTN_H + FOOTER_SAFE_PAD
}px)`;

const SHELL: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flex: 1,
  width: "100%",
  minHeight: 0,
  height: "100%",
  maxHeight: "100%",
  background: BG,
  position: "relative",
  boxSizing: "border-box",
  WebkitFontSmoothing: "antialiased",
};

const SCROLL: CSSProperties = {
  flex: "1 1 auto",
  width: "100%",
  height: "100%",
  maxHeight: "100%",
  minHeight: 0,
  overflowY: "auto",
  overflowX: "hidden",
  WebkitOverflowScrolling: "touch",
  overscrollBehavior: "contain",
  touchAction: "pan-y",
  background: BG,
  paddingTop: `calc(${NAV_TOP} + ${NAV_H}px + 8px)`,
  paddingBottom: SCROLL_PAD_BOTTOM,
  boxSizing: "border-box",
  position: "relative",
  zIndex: 0,
};

const VALUE_GRAY = "rgba(60, 60, 67, 0.6)";

const SECTION_TITLE: CSSProperties = {
  margin: "0 0 6px 16px",
  padding: 0,
  color: "#6d6d72",
  fontSize: 13,
  fontWeight: 400,
  lineHeight: 1.2,
  letterSpacing: 0.01,
  textTransform: "uppercase",
};

const CARD: CSSProperties = {
  margin: "0 16px 20px",
  borderRadius: 10,
  background: "#fff",
  overflow: "hidden",
};

const GLASS_MORE_BTN: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 44,
  height: 44,
  margin: 0,
  padding: 0,
  border: "0.5px solid rgba(255, 255, 255, 0.12)",
  borderRadius: "50%",
  background: "rgba(120, 120, 128, 0.24)",
  color: "#000",
  outline: "none",
  transform: "scale(1)",
  transformOrigin: "center center",
  isolation: "isolate",
  contain: "paint",
  WebkitBackdropFilter: "blur(24px) saturate(180%)",
  backdropFilter: "blur(24px) saturate(180%)",
  touchAction: "manipulation",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

const GLASS_MORE_ICON: CSSProperties = {
  display: "block",
  flex: "none",
  width: "auto",
  height: 4,
  color: "#000",
  pointerEvents: "none",
};

function logAction(action: string, facture: FactureDetail) {
  console.log(`[FactureFiche] ${action}`, facture.number);
}

const RELANCE_TOAST_STYLE: CSSProperties = {
  position: "fixed",
  left: "50%",
  bottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)",
  transform: "translateX(-50%)",
  zIndex: 5000,
  margin: 0,
  padding: "10px 16px",
  borderRadius: 10,
  background: "rgba(0, 0, 0, 0.82)",
  color: "#fff",
  fontSize: 15,
  fontWeight: 500,
  pointerEvents: "none",
  maxWidth: "min(320px, calc(100vw - 32px))",
  textAlign: "center",
};

function formatEnvoiHistoryStamp(d = new Date()): string {
  const date = fmtDate(d, "fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const time = fmtTime(d, "fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${date} · ${time}`;
}

function IosAlert({
  open,
  title,
  message,
  confirmLabel,
  destructive,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="alertdialog"
      aria-modal
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 3000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        background: "rgba(0, 0, 0, 0.4)",
        boxSizing: "border-box",
      }}
      onClick={onCancel}
    >
      <div
        style={{
          width: "min(270px, 100%)",
          borderRadius: 14,
          background: "rgba(255, 255, 255, 0.96)",
          overflow: "hidden",
          textAlign: "center",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: "20px 16px 16px" }}>
          <p
            style={{
              margin: "0 0 6px",
              fontSize: 17,
              fontWeight: 600,
              lineHeight: 1.25,
            }}
          >
            {title}
          </p>
          <p
            style={{
              margin: 0,
              fontSize: 13,
              lineHeight: 1.35,
              color: "rgba(60, 60, 67, 0.85)",
            }}
          >
            {message}
          </p>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: confirmLabel === "OK" ? "1fr" : "1fr 1fr",
            borderTop: "0.5px solid rgba(60, 60, 67, 0.16)",
          }}
        >
          {confirmLabel !== "OK" ? (
            <button
              type="button"
              onClick={onCancel}
              style={{
                margin: 0,
                padding: "12px 8px",
                border: "none",
                borderRight: "0.5px solid rgba(60, 60, 67, 0.16)",
                background: "transparent",
                font: "inherit",
                fontSize: 17,
                color: "#007aff",
                cursor: "pointer",
              }}
            >
              Annuler
            </button>
          ) : null}
          <button
            type="button"
            onClick={onConfirm}
            style={{
              margin: 0,
              padding: "12px 8px",
              border: "none",
              background: "transparent",
              font: "inherit",
              fontSize: 17,
              fontWeight: destructive ? 600 : 600,
              color: destructive ? "#ff3b30" : "#007aff",
              cursor: "pointer",
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function AvoirChoiceAlert({
  open,
  onCancel,
  onTotal,
  onPartial,
}: {
  open: boolean;
  onCancel: () => void;
  onTotal: () => void;
  onPartial: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="alertdialog"
      aria-modal
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 3000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        background: "rgba(0, 0, 0, 0.4)",
        boxSizing: "border-box",
      }}
      onClick={onCancel}
    >
      <div
        style={{
          width: "min(270px, 100%)",
          borderRadius: 14,
          background: "rgba(255, 255, 255, 0.96)",
          overflow: "hidden",
          textAlign: "center",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: "20px 16px 16px" }}>
          <p
            style={{
              margin: "0 0 6px",
              fontSize: 17,
              fontWeight: 600,
              lineHeight: 1.25,
            }}
          >
            Créer un avoir
          </p>
          <p
            style={{
              margin: 0,
              fontSize: 13,
              lineHeight: 1.35,
              color: "rgba(60, 60, 67, 0.85)",
            }}
          >
            Choisis le type d&apos;avoir à émettre.
          </p>
        </div>
        <div style={{ borderTop: "0.5px solid rgba(60, 60, 67, 0.16)" }}>
          <button
            type="button"
            onClick={onTotal}
            style={{
              display: "block",
              width: "100%",
              margin: 0,
              padding: "12px 8px",
              border: "none",
              borderBottom: "0.5px solid rgba(60, 60, 67, 0.16)",
              background: "transparent",
              font: "inherit",
              fontSize: 17,
              fontWeight: 600,
              color: "#007aff",
              cursor: "pointer",
            }}
          >
            Avoir total
          </button>
          <button
            type="button"
            onClick={onPartial}
            style={{
              display: "block",
              width: "100%",
              margin: 0,
              padding: "12px 8px",
              border: "none",
              borderBottom: "0.5px solid rgba(60, 60, 67, 0.16)",
              background: "transparent",
              font: "inherit",
              fontSize: 17,
              fontWeight: 600,
              color: "#007aff",
              cursor: "pointer",
            }}
          >
            Avoir partiel
          </button>
          <button
            type="button"
            onClick={onCancel}
            style={{
              display: "block",
              width: "100%",
              margin: 0,
              padding: "12px 8px",
              border: "none",
              background: "transparent",
              font: "inherit",
              fontSize: 17,
              fontWeight: 600,
              color: "#007aff",
              cursor: "pointer",
            }}
          >
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}

function PartialAvoirEditor({
  factureId,
  onBack,
  onCreated,
}: {
  factureId: string;
  onBack: () => void;
  onCreated: (avoirId: string, avoirNumber: string) => void;
}) {
  const billable = useMemo(
    () => getAvoirBillableLinesForFacture(factureId),
    [factureId],
  );
  const [selection, setSelection] = useState<PartialAvoirLineSelection[]>(() =>
    billable.map((line) => ({
      key: line.key,
      enabled: false,
      amountHt: line.maxUnitPriceHt,
    })),
  );

  const preview = useMemo(
    () => previewPartialAvoir(factureId, selection),
    [factureId, selection],
  );

  const canCreate =
    preview != null &&
    !preview.invalid &&
    preview.totalTtc < 0 &&
    preview.lines.length > 0;

  const toggleLine = (key: string, enabled: boolean) => {
    setSelection((prev) =>
      prev.map((row) => (row.key === key ? { ...row, enabled } : row)),
    );
  };

  const setLineAmount = (key: string, raw: string) => {
    const n = Number.parseFloat(raw.replace(",", "."));
    setSelection((prev) =>
      prev.map((row) =>
        row.key === key
          ? { ...row, amountHt: Number.isFinite(n) ? n : 0 }
          : row,
      ),
    );
  };

  const handleCreate = () => {
    if (!canCreate) return;
    const id = createPartialAvoirFromFacture(factureId, selection);
    if (!id) return;
    const number = getFactureDetail(id)?.number ?? "";
    onCreated(id, number);
  };

  return (
    <div style={SHELL}>
      <header
        style={{
          position: "absolute",
          top: NAV_TOP,
          right: 0,
          left: 0,
          zIndex: NAV_Z,
          display: "flex",
          alignItems: "center",
          height: NAV_H,
          padding: "0 16px",
          boxSizing: "border-box",
        }}
      >
        <button
          type="button"
          aria-label="Retour"
          className="akno-bar-btn"
          style={{ ...GLASS_MORE_BTN, color: "#000" }}
          onClick={onBack}
        >
          <ChevronLeft size={20} strokeWidth={2.4} />
        </button>
        <h1
          style={{
            flex: 1,
            margin: 0,
            padding: "0 8px",
            fontSize: 17,
            fontWeight: 600,
            textAlign: "center",
            color: "#000",
          }}
        >
          Avoir
        </h1>
        <button
          type="button"
          style={{
            border: "none",
            background: "transparent",
            padding: "0 4px",
            fontSize: 17,
            fontWeight: 600,
            color: canCreate ? "#007aff" : "rgba(60, 60, 67, 0.3)",
            cursor: canCreate ? "pointer" : "default",
          }}
          disabled={!canCreate}
          onClick={handleCreate}
        >
          Créer
        </button>
      </header>

      <div
        style={{
          ...SCROLL,
          paddingTop: `calc(${NAV_TOP} + ${NAV_H}px + 16px)`,
        }}
      >
        <p style={SECTION_TITLE}>Lignes de la facture</p>
        <section style={CARD} aria-label="Sélection des lignes">
          {billable.map((line, index) => {
            const row = selection.find((s) => s.key === line.key);
            const enabled = row?.enabled ?? false;
            const over =
              (row?.amountHt ?? 0) > line.maxUnitPriceHt + 0.001 ||
              (row?.amountHt ?? 0) <= 0;
            return (
              <div key={line.key}>
                {index > 0 ? (
                  <span
                    aria-hidden
                    style={{
                      display: "block",
                      height: 0.5,
                      marginLeft: 16,
                      background: "rgba(60, 60, 67, 0.12)",
                    }}
                  />
                ) : null}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "12px 16px",
                    boxSizing: "border-box",
                  }}
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => toggleLine(line.key, !enabled)}
                    style={{
                      flex: "none",
                      width: 51,
                      height: 31,
                      margin: 0,
                      padding: 2,
                      border: "none",
                      borderRadius: 16,
                      background: enabled ? "#34C759" : "rgba(120, 120, 128, 0.16)",
                      cursor: "pointer",
                      transition: "background 0.2s ease",
                    }}
                  >
                    <span
                      style={{
                        display: "block",
                        width: 27,
                        height: 27,
                        borderRadius: "50%",
                        background: "#fff",
                        boxShadow: "0 2px 4px rgba(0, 0, 0, 0.18)",
                        transform: enabled ? "translateX(20px)" : "translateX(0)",
                        transition: "transform 0.2s ease",
                      }}
                    />
                  </button>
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
                      {line.designation}
                    </p>
                    <p
                      style={{
                        margin: "4px 0 0",
                        fontSize: 15,
                        color: "#8e8e93",
                      }}
                    >
                      Max {formatFactureAmountTtc(line.maxUnitPriceHt, getFactureCurrency(factureId))} HT
                    </p>
                  </div>
                  <input
                    type="number"
                    inputMode="decimal"
                    disabled={!enabled}
                    value={enabled ? (row?.amountHt ?? "") : ""}
                    onChange={(e) => setLineAmount(line.key, e.target.value)}
                    style={{
                      width: 72,
                      margin: 0,
                      padding: 0,
                      border: "none",
                      background: "transparent",
                      textAlign: "right",
                      font: "inherit",
                      fontSize: 17,
                      fontWeight: 600,
                      color:
                        !enabled || over ? "rgba(60, 60, 67, 0.35)" : "#000",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </section>

        <p style={SECTION_TITLE}>Récapitulatif</p>
        <section style={CARD} aria-label="Récapitulatif avoir partiel">
          <GroupedRow
            label="Total HT"
            value={
              preview
                ? formatFactureAmountTtc(preview.totalHt, getFactureCurrency(factureId))
                : "—"
            }
          />
          <GroupedRow
            label="TVA"
            value={
              preview ? formatFactureAmountTtc(preview.tva, getFactureCurrency(factureId)) : "—"
            }
          />
          <GroupedRow
            label="Total TTC"
            value={
              preview
                ? formatFactureAmountTtc(preview.totalTtc, getFactureCurrency(factureId))
                : "—"
            }
            last
          />
        </section>
      </div>
    </div>
  );
}

function statusDotColor(facture: FactureDetail): string {
  if (facture.factureType === "avoir") return FACTURE_AVOIR_STATUS_COLOR;
  if (facture.statusHeader === "Annulée") return FACTURE_AVOIR_STATUS_COLOR;
  return FACTURE_STATUS_COLOR[facture.status];
}

function TopNav({
  clientName,
  scrollProgress,
  navBarElevated,
  menuOpen,
  menuBtnRef,
  onMenuToggle,
}: {
  clientName: string;
  scrollProgress: number;
  navBarElevated: boolean;
  menuOpen: boolean;
  menuBtnRef: RefObject<HTMLButtonElement | null>;
  onMenuToggle: () => void;
}) {
  return (
    <header
      style={{
        position: "absolute",
        insetInline: 0,
        top: 0,
        zIndex: NAV_Z,
        paddingTop: NAV_TOP,
        pointerEvents: "none",
      }}
    >
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          background: "rgba(242, 242, 247, 0.8)",
          WebkitBackdropFilter: "saturate(180%) blur(20px)",
          backdropFilter: "saturate(180%) blur(20px)",
          borderBottom: navBarElevated
            ? "0.5px solid #c6c6c8"
            : "0.5px solid transparent",
          opacity: navBarElevated ? 1 : 0,
          transition: `opacity ${NAV_BAR_FADE_MS}ms ease, border-color ${NAV_BAR_FADE_MS}ms ease`,
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          height: NAV_H,
          padding: "0 16px 0 8px",
          boxSizing: "border-box",
        }}
      >
        <span
          style={{ width: PUSH_BACK_GUTTER, flexShrink: 0 }}
          aria-hidden
        />
        <div
          style={{
            flex: 1,
            minWidth: 0,
            padding: "0 8px",
            textAlign: "center",
            opacity: scrollProgress,
            pointerEvents: "none",
          }}
        >
          <span
            style={{
              display: "block",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: 17,
              fontWeight: 600,
              color: "#000",
              lineHeight: `${NAV_H}px`,
            }}
          >
            {clientName}
          </span>
        </div>
        <div style={{ position: "relative", pointerEvents: "auto" }}>
          <button
            ref={menuBtnRef}
            type="button"
            className="top-bar__btn akno-bar-btn"
            aria-label="Plus d'options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={(e) => {
              e.stopPropagation();
              onMenuToggle();
            }}
            style={GLASS_MORE_BTN}
          >
            <EllipsisIcon
              className="top-bar__icon akno-bar-btn__ellipsis"
              style={GLASS_MORE_ICON}
              aria-hidden
            />
          </button>
        </div>
      </div>
    </header>
  );
}

/** Spinner iOS (même tracé que DevisLoadingIcon de la fiche client). SMIL : pas de CSS global ajouté. */
function PdfLoadingIcon({ size = 20 }: { size?: number | string; strokeWidth?: number | string }) {
  const px = typeof size === "number" ? size : Number(size) || 20;
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 18 18"
      aria-hidden
      style={{ display: "block" }}
    >
      <circle
        cx="9"
        cy="9"
        r="6.5"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray="28 14"
      >
        <animateTransform
          attributeName="transform"
          type="rotate"
          from="0 9 9"
          to="360 9 9"
          dur="0.75s"
          repeatCount="indefinite"
        />
      </circle>
    </svg>
  );
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

function ActionChip({
  icon: Icon,
  label,
  onPress,
  disabled,
  busy = false,
}: {
  icon: typeof Send | typeof PdfLoadingIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Chargement : bloque les taps sans changer l'apparence du bouton. */
  busy?: boolean;
}) {
  const [pressed, setPressed] = useState(false);

  return (
    <button
      type="button"
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={() => {
        if (!busy) onPress();
      }}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        height: 58,
        margin: 0,
        padding: "0 6px",
        border: "none",
        borderRadius: 12,
        background: "#fff",
        color: "#007aff",
        cursor: "pointer",
        opacity: pressed ? 0.5 : 1,
        transition: "opacity 0.12s ease",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <Icon size={20} strokeWidth={1.85} aria-hidden />
      <span
        style={{
          fontSize: 12,
          fontWeight: 500,
          lineHeight: 1.15,
          color: "#007aff",
        }}
      >
        {label}
      </span>
    </button>
  );
}

const GroupedRow = memo(function GroupedRow({
  label,
  value,
  last,
  onPress,
}: {
  label: string;
  value: string;
  last?: boolean;
  onPress?: () => void;
}) {
  const Wrapper = onPress ? "button" : "div";
  return (
    <Wrapper
      type={onPress ? "button" : undefined}
      onClick={onPress}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        width: "100%",
        minHeight: 44,
        margin: 0,
        padding: "11px 16px",
        border: "none",
        background: "transparent",
        boxSizing: "border-box",
        textAlign: "left",
        font: "inherit",
        cursor: onPress ? "pointer" : undefined,
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span style={{ color: "#000", fontSize: 17, lineHeight: 1.25 }}>{label}</span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          color: onPress ? "#007aff" : VALUE_GRAY,
          fontSize: 17,
          lineHeight: 1.25,
          textAlign: "right",
        }}
      >
        {value}
      </span>
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </Wrapper>
  );
});

const LineRow = memo(function LineRow({
  line,
  last,
  currency,
}: {
  line: FactureLine;
  last?: boolean;
  currency?: string;
}) {
  const total = line.quantity * line.unitPriceHt;
  return (
    <div
      style={{
        position: "relative",
        padding: "12px 16px",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            color: "#000",
            fontSize: 17,
            lineHeight: 1.25,
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {line.designation}
        </span>
        <span
          style={{
            flexShrink: 0,
            color: "#000",
            fontSize: 17,
            fontWeight: 400,
            fontVariantNumeric: "tabular-nums",
            lineHeight: 1.25,
          }}
        >
          {formatFactureAmountTtc(total, currency)}
        </span>
      </div>
      <p
        style={{
          margin: "4px 0 0",
          color: "#8e8e93",
          fontSize: 13,
          lineHeight: 1.25,
        }}
      >
        {line.quantity} × {formatFactureAmountTtc(line.unitPriceHt, currency)}
      </p>
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </div>
  );
});

const TotalRow = memo(function TotalRow({
  label,
  value,
  strong,
  last,
}: {
  label: string;
  value: string;
  strong?: boolean;
  last?: boolean;
}) {
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        minHeight: 44,
        padding: "11px 16px",
        boxSizing: "border-box",
        fontSize: 17,
        fontWeight: strong ? 600 : 400,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <span style={{ color: strong ? "#000" : VALUE_GRAY }}>{label}</span>
      <span style={{ color: "#000", fontWeight: strong ? 600 : 400 }}>{value}</span>
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </div>
  );
});

const PAYMENT_MODES: FacturePaymentMode[] = [
  "Virement",
  "Chèque",
  "Espèces",
  "Carte bancaire",
];

/** Feuille d'actions iOS : choix du mode de règlement avant de passer la facture en « payée ». */
function PaymentModeActionSheet({
  open,
  amountLabel,
  onPick,
  onCancel,
}: {
  open: boolean;
  amountLabel: string;
  onPick: (mode: FacturePaymentMode) => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  const btn: CSSProperties = {
    display: "block",
    width: "100%",
    minHeight: 57,
    margin: 0,
    padding: "0 16px",
    border: "none",
    background: "transparent",
    font: "inherit",
    fontSize: 20,
    color: "#007aff",
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  };
  return (
    <div
      role="dialog"
      aria-modal
      aria-label="Mode de règlement"
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 3000,
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        padding: "0 8px calc(env(safe-area-inset-bottom, 0px) + 8px)",
        background: "rgba(0, 0, 0, 0.4)",
        boxSizing: "border-box",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          borderRadius: 14,
          overflow: "hidden",
          background: "rgba(255, 255, 255, 0.96)",
          textAlign: "center",
        }}
      >
        <div style={{ padding: "14px 16px" }}>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "rgba(60, 60, 67, 0.6)" }}>
            Encaisser {amountLabel}
          </p>
          <p style={{ margin: "2px 0 0", fontSize: 13, color: "rgba(60, 60, 67, 0.6)" }}>
            Comment ton client a-t-il payé ?
          </p>
        </div>
        {PAYMENT_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => onPick(mode)}
            style={{ ...btn, borderTop: "0.5px solid rgba(60, 60, 67, 0.2)" }}
          >
            {mode}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onCancel}
        style={{
          ...btn,
          marginTop: 8,
          borderRadius: 14,
          background: "#fff",
          fontWeight: 600,
        }}
      >
        Annuler
      </button>
    </div>
  );
}

function FixedPrimaryAction({
  facture,
  busy,
  onMarkPaid,
  onOpenDocument,
}: {
  facture: FactureDetail;
  busy: boolean;
  onMarkPaid: () => void;
  onOpenDocument: () => void;
}) {
  const isPaid = facture.status === "payee";
  const label = isPaid ? "Voir la facture" : busy ? "Enregistrement…" : "Marquer comme payée";

  return (
    <div
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 100,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          padding: `${FOOTER_PAD_Y}px 16px calc(env(safe-area-inset-bottom, 0px) + ${FOOTER_SAFE_PAD}px)`,
          background: "rgba(255, 255, 255, 0.94)",
          borderTop: "0.5px solid rgba(60, 60, 67, 0.16)",
          boxSizing: "border-box",
          pointerEvents: "none",
        }}
      >
        <button
          type="button"
          disabled={busy}
          onClick={isPaid ? onOpenDocument : onMarkPaid}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "100%",
            height: FOOTER_BTN_H,
            margin: 0,
            padding: "0 16px",
            border: "none",
            borderRadius: 12,
            background: "#007aff",
            color: "#fff",
            fontSize: 17,
            fontWeight: 600,
            cursor: "pointer",
            pointerEvents: "auto",
            WebkitTapHighlightColor: "transparent",
          }}
        >
          {label}
        </button>
      </div>
    </div>
  );
}

type FactureFicheProps = {
  factureId: string;
  onOpenNouveauDoc: (launch: NouveauDocLaunch) => void;
  onOpenDevis: (devisId: string) => void;
  onFactureDeleted: () => void;
  onDocumentsChanged?: () => void;
};

export function FactureFiche({
  factureId,
  onOpenNouveauDoc,
  onOpenDevis,
  onFactureDeleted,
  onDocumentsChanged,
}: FactureFicheProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const [displayFactureId, setDisplayFactureId] = useState(factureId);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [navBarElevated, setNavBarElevated] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteAlertOpen, setDeleteAlertOpen] = useState(false);
  const [blockedAlertOpen, setBlockedAlertOpen] = useState(false);
  const [avoirChoiceOpen, setAvoirChoiceOpen] = useState(false);
  const [partialAvoirOpen, setPartialAvoirOpen] = useState(false);
  const [apercuOpen, setApercuOpen] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const pdfLoadingRef = useRef(false);
  const pdfMountedRef = useRef(true);
  useEffect(() => {
    pdfMountedRef.current = true;
    return () => {
      pdfMountedRef.current = false;
    };
  }, []);
  /* Le bouton PDF attend la synchro entreprise (réseau) avant d'ouvrir l'aperçu :
     on affiche le spinner dès le tap, après avoir laissé iOS peindre une frame. */
  const handleOpenPdf = async () => {
    if (pdfLoadingRef.current) return;
    pdfLoadingRef.current = true;
    setPdfLoading(true);
    try {
      await nextPaint();
      await ensureDocumentCoFromArtisans();
      setApercuOpen(true);
    } finally {
      pdfLoadingRef.current = false;
      if (pdfMountedRef.current) setPdfLoading(false);
    }
  };
  const [photoLightbox, setPhotoLightbox] = useState<string | null>(null);
  const [clientFicheContactId, setClientFicheContactId] = useState<
    string | null
  >(null);
  const [successHud, setSuccessHud] = useState<{
    title: string;
    subtitle?: string;
  } | null>(null);
  const [envoiOpen, setEnvoiOpen] = useState(false);
  const [sendPatch, setSendPatch] = useState<{
    statusHeader: string;
    history: readonly FactureHistoryEntry[];
    client: FactureDetail["client"];
  } | null>(null);
  const [persistErrorOpen, setPersistErrorOpen] = useState(false);
  const [persistErrorMessage, setPersistErrorMessage] = useState("");
  const [detailTick, setDetailTick] = useState(0);
  const [relanceToast, setRelanceToast] = useState<string | null>(null);
  const [relanceBusy, setRelanceBusy] = useState(false);
  const [paidSheetOpen, setPaidSheetOpen] = useState(false);
  const [paidBusy, setPaidBusy] = useState(false);

  const handlePaymentMode = useCallback(
    (mode: FacturePaymentMode) => {
      setPaidSheetOpen(false);
      if (paidBusy) return;
      setPaidBusy(true);
      void markFacturePaid(displayFactureId, mode).then((error) => {
        setPaidBusy(false);
        if (error) {
          setRelanceToast(error);
          window.setTimeout(() => setRelanceToast(null), 3200);
          return;
        }
        setSuccessHud({ title: "Facture payée", subtitle: mode });
        setDetailTick((t) => t + 1);
        onDocumentsChanged?.();
      });
    },
    [displayFactureId, onDocumentsChanged, paidBusy],
  );
  const deferredDocTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useEffect(() => {
    bootstrapEntrepriseDocumentCoOnAuth();
    void ensureDocumentCoFromArtisans();
  }, []);

  const handleRelancer = useCallback(() => {
    if (relanceBusy) return;
    setRelanceBusy(true);
    void postManualRelance({ facture_id: displayFactureId }).then((res) => {
      setRelanceBusy(false);
      setRelanceToast(res.ok ? "Relance envoyée" : res.error || "Erreur");
      if (res.ok) onDocumentsChanged?.();
      window.setTimeout(() => setRelanceToast(null), 2600);
    });
  }, [displayFactureId, onDocumentsChanged, relanceBusy]);

  const scheduleOpenNouveauDoc = useCallback(
    (launch: NouveauDocLaunch, afterOverlayClose?: () => void) => {
      if (deferredDocTimerRef.current != null) {
        window.clearTimeout(deferredDocTimerRef.current);
      }
      afterOverlayClose?.();
      deferredDocTimerRef.current = window.setTimeout(() => {
        deferredDocTimerRef.current = null;
        onOpenNouveauDoc(launch);
      }, OVERLAY_OPEN_MS);
    },
    [onOpenNouveauDoc],
  );

  useEffect(
    () => () => {
      if (deferredDocTimerRef.current != null) {
        window.clearTimeout(deferredDocTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    setDisplayFactureId(factureId);
    setPartialAvoirOpen(false);
    setAvoirChoiceOpen(false);
    setSendPatch(null);
  }, [factureId]);

  useEffect(() => {
    if (markFactureSeen(factureId)) {
      onDocumentsChanged?.();
    }
  }, [factureId, onDocumentsChanged]);

  useEffect(
    () =>
      subscribeFacturePersistErrors((message) => {
        setPersistErrorMessage(message);
        setPersistErrorOpen(true);
      }),
    [],
  );

  const facture = useMemo(() => {
    const base = getFactureDetail(displayFactureId);
    if (!base || !sendPatch) return base;
    return {
      ...base,
      statusHeader: sendPatch.statusHeader,
      history: sendPatch.history,
      client: sendPatch.client ?? base.client,
    };
  }, [detailTick, displayFactureId, sendPatch]);

  const linkedAvoir = useMemo(() => {
    if (!facture?.linkedAvoirId) return undefined;
    return getFactureDetail(facture.linkedAvoirId);
  }, [detailTick, facture?.linkedAvoirId]);

  const finishAvoirCreation = useCallback(
    (avoirId: string, avoirNumber: string) => {
      setDetailTick((t) => t + 1);
      onDocumentsChanged?.();
      setDisplayFactureId(avoirId);
      setSuccessHud({ title: "Avoir créé", subtitle: avoirNumber });
    },
    [onDocumentsChanged],
  );

  const finishReleaseFactureCreation = useCallback(
    (newId: string, number: string) => {
      setDetailTick((t) => t + 1);
      onDocumentsChanged?.();
      setDisplayFactureId(newId);
      setSuccessHud({ title: "Facture créée", subtitle: number });
    },
    [onDocumentsChanged],
  );

  const getMenuAnchor = useCallback(() => menuBtnRef.current, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const top = el.scrollTop;
      setNavBarElevated(top > NAV_SCROLL_THRESHOLD_PX);
      setScrollProgress(Math.min(1, Math.max(0, top / COLLAPSE_PX)));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, [displayFactureId, detailTick]);

  const reduceMotion = useReducedMotion() ?? false;
  const pushTransition = motionTransitionStandard(reduceMotion);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    setNavBarElevated(false);
    setScrollProgress(0);
    const lock = () => {
      if (el.scrollTop !== 0) el.scrollTop = 0;
    };
    lock();
    requestAnimationFrame(lock);
    const stop = window.setTimeout(lock, 320);
    return () => window.clearTimeout(stop);
  }, [displayFactureId]);

  if (!facture) {
    return (
      <div style={SHELL}>
        <div style={SCROLL}>
          <p style={{ padding: 24, color: "#8e8e93", textAlign: "center" }}>
            Facture introuvable
          </p>
        </div>
      </div>
    );
  }

  const dotColor = statusDotColor(facture);
  const typeDisplay =
    facture.factureType === "avoir"
      ? "Avoir"
      : facture.factureType === "acompte"
        ? facture.typeLabel
        : facture.factureType === "situation"
          ? facture.typeLabel
          : "Solde";
  const canCreateAvoir = canCreateAvoirFromFacture(displayFactureId);
  const canReleaseRetenue = canReleaseRetenueGarantie(displayFactureId);
  const isAvoir = facture.factureType === "avoir";
  const totalsBreakdown = documentTotalsBreakdown({
    totalHt: facture.totalHt,
    tva: facture.tva,
    totalTtc: facture.amountTtc,
    billingOptions: facture.billingOptions,
  });

  const sourceDevisId =
    facture.sourceDevisId ?? findDevisIdByNumber(facture.devisNumber);
  const situation = facture.situation;
  const docPhotos = facture.draftForm?.docPhotos ?? [];
  const clientAddress = formatClientSnapshotAddress(facture.client);
  const clientContactId = resolveFactureClientContactId(facture);

  return (
    <div style={SHELL}>
      <TopNav
        clientName={facture.clientName}
        scrollProgress={scrollProgress}
        navBarElevated={navBarElevated}
        menuOpen={menuOpen}
        menuBtnRef={menuBtnRef}
        onMenuToggle={() => setMenuOpen((v) => !v)}
      />
      <MorphMenu
        variant="light"
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        getAnchor={getMenuAnchor}
        lightItems={[
          ...(canCreateAvoir
            ? [
                {
                  label: "Créer un avoir",
                  icon: <Undo2 size={20} strokeWidth={2} />,
                  onSelect: () => {
                    setMenuOpen(false);
                    setAvoirChoiceOpen(true);
                  },
                },
              ]
            : []),
          ...(canReleaseRetenue
            ? [
                {
                  label: "Libérer la retenue",
                  icon: <HandCoins size={20} strokeWidth={2} />,
                  onSelect: () => {
                    setMenuOpen(false);
                    const id =
                      createRetenueGarantieReleaseFacture(displayFactureId);
                    if (!id) return;
                    const number = getFactureDetail(id)?.number ?? "";
                    finishReleaseFactureCreation(id, number);
                  },
                },
              ]
            : []),
          {
            label: "Dupliquer",
            icon: <Copy size={20} strokeWidth={2} />,
            onSelect: () =>
              scheduleOpenNouveauDoc(
                {
                  type: "facture",
                  mode: "duplicate",
                  sourceId: displayFactureId,
                },
                () => setMenuOpen(false),
              ),
          },
        ]}
        onDangerSelect={() => {
          if (factureDeletionBlockedReason(factureId)) {
            setBlockedAlertOpen(true);
          } else {
            setDeleteAlertOpen(true);
          }
        }}
      />

      <div
        style={{
          position: "relative",
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <motion.div
          animate={motionPushUnderTarget(reduceMotion, partialAvoirOpen)}
          transition={pushTransition}
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            pointerEvents: partialAvoirOpen ? "none" : "auto",
          }}
        >
      <div ref={scrollRef} style={SCROLL}>
        <header
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "24px 24px",
            textAlign: "center",
          }}
        >
          <p
            style={{
              margin: "0 0 6px",
              fontSize: 40,
              fontWeight: 700,
              fontVariantNumeric: "tabular-nums",
              letterSpacing: -0.02,
              lineHeight: 1.05,
              color: "#000",
            }}
          >
            {formatFactureAmountTtc(facture.amountTtc, facture?.currency)}
          </p>
          {isAvoir ? (
            <p
              style={{
                margin: "0 0 6px",
                fontSize: 17,
                fontWeight: 600,
                letterSpacing: -0.01,
                lineHeight: 1.2,
                color: "#000",
              }}
            >
              Avoir
            </p>
          ) : null}
          <p
            style={{
              margin: "0 0 6px",
              fontSize: 17,
              fontWeight: 600,
              letterSpacing: -0.01,
              lineHeight: 1.2,
              color: "#000",
            }}
          >
            {facture.clientName}
          </p>
          {clientAddress ? (
            <p
              style={{
                margin: "0 0 4px",
                fontSize: 15,
                fontWeight: 400,
                lineHeight: 1.25,
                color: "#8e8e93",
              }}
            >
              {clientAddress}
            </p>
          ) : null}
          {facture.client?.phone ? (
            <p
              style={{
                margin: 0,
                fontSize: 15,
                lineHeight: 1.25,
                color: "#8e8e93",
              }}
            >
              {facture.client.phone}
              {facture.client.email ? ` · ${facture.client.email}` : ""}
            </p>
          ) : facture.client?.email ? (
            <p
              style={{
                margin: 0,
                fontSize: 15,
                lineHeight: 1.25,
                color: "#8e8e93",
              }}
            >
              {facture.client.email}
            </p>
          ) : null}
          <p
            style={{
              margin: "6px 0 0",
              fontSize: 15,
              fontWeight: 400,
              lineHeight: 1.2,
            }}
          >
            <span style={{ color: "#8e8e93" }}>
              {formatFactureDisplayNumber(facture.number)}
            </span>
            <span style={{ color: "#8e8e93" }}> · </span>
            <span style={{ color: dotColor }}>● </span>
            <span style={{ color: isAvoir ? FACTURE_AVOIR_STATUS_COLOR : dotColor }}>
              {isAvoir ? FACTURE_AVOIR_STATUS_LABEL : facture.statusHeader}
            </span>
          </p>
        </header>

        <div
          style={{
            display: "flex",
            gap: 8,
            padding: "0 16px 20px",
            boxSizing: "border-box",
          }}
        >
          {!isAvoir ? (
            <ActionChip
              icon={BellRing}
              label="Relancer"
              disabled={relanceBusy}
              onPress={handleRelancer}
            />
          ) : null}
          {!isAvoir ? (
            <>
              <ActionChip
                icon={Send}
                label="Envoyer"
                onPress={() => setEnvoiOpen(true)}
              />
              <ActionChip
                icon={pdfLoading ? PdfLoadingIcon : FileText}
                label={pdfLoading ? "PDF…" : "PDF"}
                busy={pdfLoading}
                onPress={() => {
                  void handleOpenPdf();
                }}
              />
            </>
          ) : null}
        </div>

        <p style={SECTION_TITLE}>Informations</p>
        <section style={CARD} aria-label="Informations">
          <GroupedRow
            label="Client"
            value={facture.clientName}
            onPress={
              clientContactId
                ? () => setClientFicheContactId(clientContactId)
                : undefined
            }
          />
          {clientAddress ? (
            <GroupedRow label="Adresse" value={clientAddress} />
          ) : null}
          {facture.client?.phone ? (
            <GroupedRow label="Téléphone" value={facture.client.phone} />
          ) : null}
          {facture.client?.email ? (
            <GroupedRow label="E-mail" value={facture.client.email} />
          ) : null}
          <GroupedRow label="Type" value={typeDisplay} />
          <GroupedRow label="Nature" value={factureNatureLabel(facture.nature)} />
          {isAvoir && facture.avoir ? (
            <GroupedRow
              label="Facture d'origine"
              value={facture.avoir.sourceFactureNumber}
              onPress={() =>
                setDisplayFactureId(facture.avoir!.sourceFactureId)
              }
            />
          ) : null}
          {!isAvoir && facture.linkedAvoirId ? (
            <GroupedRow
              label="Avoir"
              value={linkedAvoir?.number ?? facture.linkedAvoirId}
              onPress={() => setDisplayFactureId(facture.linkedAvoirId!)}
            />
          ) : null}
          {facture.retenueGarantie ? (
            <GroupedRow
              label="Retenue de garantie"
              value={formatFactureAmountTtc(facture.retenueGarantie.amount, facture?.currency)}
            />
          ) : null}
          {facture.retenueGarantie ? (
            <GroupedRow
              label="Date de libération"
              value={facture.retenueGarantie.releaseDateLabel}
            />
          ) : null}
          <GroupedRow
            label="Devis d'origine"
            value={facture.devisNumber}
            onPress={
              sourceDevisId
                ? () => onOpenDevis(sourceDevisId)
                : undefined
            }
          />
          <GroupedRow
            label="Chantier lié"
            value={facture.chantierName ?? "Aucun"}
          />
          <GroupedRow label="Émission" value={facture.issuedAt} />
          <GroupedRow label="Échéance" value={facture.dueAt} />
          <GroupedRow label="Mode de paiement" value={facture.paymentMode} last />
        </section>

        {docPhotos.length > 0 ? (
          <>
            <p style={SECTION_TITLE}>Photos</p>
            <section style={CARD} aria-label="Photos">
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 10,
                  padding: "12px 16px",
                }}
              >
                {docPhotos.map((ph) => (
                  <button
                    key={ph.id}
                    type="button"
                    onClick={() => setPhotoLightbox(ph.dataUrl)}
                    style={{
                      margin: 0,
                      padding: 0,
                      border: "none",
                      borderRadius: 10,
                      overflow: "hidden",
                      width: 80,
                      height: 80,
                      cursor: "pointer",
                      WebkitTapHighlightColor: "transparent",
                    }}
                  >
                    <img
                      decoding="async"
                      loading="lazy"
                      src={ph.dataUrl}
                      alt={ph.caption.trim() || "Photo"}
                      style={{
                        width: 80,
                        height: 80,
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  </button>
                ))}
              </div>
            </section>
          </>
        ) : null}

        {situation ? (
          <>
            <p style={SECTION_TITLE}>{facture.typeLabel}</p>
            <section style={CARD} aria-label="Lignes de situation">
              {situation.lines.map((line, i) => (
                <div
                  key={line.lineId}
                  style={{
                    position: "relative",
                    padding: "12px 16px",
                    boxSizing: "border-box",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                    }}
                  >
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 17,
                        lineHeight: 1.25,
                        color: "#000",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {line.designation}
                    </span>
                    <span
                      style={{
                        flex: "none",
                        fontSize: 17,
                        fontVariantNumeric: "tabular-nums",
                        color: "#000",
                      }}
                    >
                      {formatFactureAmountTtc(line.lineHt, facture?.currency)}
                    </span>
                  </div>
                  <p
                    style={{
                      margin: "4px 0 0",
                      fontSize: 15,
                      color: "#8e8e93",
                      lineHeight: 1.25,
                      textAlign: "right",
                    }}
                  >
                    Avancement cumulé {line.cumulativePercent} %
                  </p>
                  {i < situation.lines.length - 1 ? (
                    <span
                      aria-hidden
                      style={{
                        position: "absolute",
                        right: 0,
                        bottom: 0,
                        left: 16,
                        height: 0.5,
                        background: "rgba(60, 60, 67, 0.12)",
                      }}
                    />
                  ) : null}
                </div>
              ))}
            </section>

            <p style={SECTION_TITLE}>Récapitulatif</p>
            <section style={CARD} aria-label="Récapitulatif situation">
              <TotalRow
                label="Cumul HT"
                value={formatFactureAmountTtc(situation.cumulativeHt, facture?.currency)}
              />
              <TotalRow
                label="Déjà facturé"
                value={formatFactureAmountTtc(situation.alreadyInvoicedHt, facture?.currency)}
              />
              <TotalRow
                label="Montant de la situation HT"
                value={formatFactureAmountTtc(situation.situationHt, facture?.currency)}
              />
              <TotalRow
                label="TVA"
                value={formatFactureAmountTtc(situation.situationTva, facture?.currency)}
              />
              <TotalRow
                label="Total TTC"
                value={formatFactureAmountTtc(situation.situationTtc, facture?.currency)}
                strong
                last
              />
            </section>
          </>
        ) : (
          <>
            <p style={SECTION_TITLE}>Lignes</p>
            <section style={CARD} aria-label="Lignes de la facture">
              {facture.lines.map((line, i) => (
                <LineRow
                  key={`${line.designation}-${i}`}
                  line={line}
                  last={i === facture.lines.length - 1}
                  currency={facture.currency}
                />
              ))}
            </section>

            <p style={SECTION_TITLE}>Totaux</p>
            <section style={CARD} aria-label="Totaux">
              <TotalRow
                label="Total HT"
                value={formatFactureAmountTtc(facture.totalHt, facture?.currency)}
              />
              <TotalRow
                label="TVA"
                value={formatFactureAmountTtc(totalsBreakdown.displayTva, facture?.currency)}
              />
              <TotalRow
                label="Total TTC"
                value={formatFactureAmountTtc(totalsBreakdown.totalTtc, facture?.currency)}
                strong={
                  !totalsBreakdown.showRetenue && !facture.retenueGarantie
                }
              />
              {totalsBreakdown.showAutoliquidation ? (
                <p
                  style={{
                    margin: 0,
                    padding: "0 16px 11px",
                    fontSize: 15,
                    color: VALUE_GRAY,
                    textAlign: "right",
                  }}
                >
                  Autoliquidation
                </p>
              ) : null}
              {totalsBreakdown.showRetenue ? (
                <TotalRow
                  label={`Retenue de garantie (${totalsBreakdown.retenueRatePercent} %)`}
                  value={formatFactureAmountTtc(-totalsBreakdown.retenueAmount, facture?.currency)}
                />
              ) : null}
              {totalsBreakdown.showRetenue ? (
                <TotalRow
                  label="Net à payer"
                  value={formatFactureAmountTtc(totalsBreakdown.netAPayer, facture?.currency)}
                  strong
                />
              ) : null}
              <TotalRow
                label="Déjà payé"
                value={formatFactureAmountTtc(facture.alreadyPaid, facture?.currency)}
              />
              <TotalRow
                label="Reste à payer"
                value={formatFactureAmountTtc(facture.remainingToPay, facture?.currency)}
                strong
                last
              />
            </section>
          </>
        )}

        <p style={SECTION_TITLE}>Historique</p>
        <section style={CARD} aria-label="Historique">
          {facture.history.map((h, i) => (
            <div
              key={`${h.kind}-${h.date}`}
              style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                minHeight: 44,
                padding: "11px 16px",
                boxSizing: "border-box",
              }}
            >
              <span style={{ color: "#000", fontSize: 15, lineHeight: 1.25 }}>
                {h.label}
              </span>
              <span
                style={{
                  flexShrink: 0,
                  color: VALUE_GRAY,
                  fontSize: 15,
                  lineHeight: 1.25,
                  textAlign: "right",
                }}
              >
                {h.date}
              </span>
              {i < facture.history.length - 1 ? (
                <span
                  aria-hidden
                  style={{
                    position: "absolute",
                    right: 0,
                    bottom: 0,
                    left: 16,
                    height: 0.5,
                    background: "rgba(60, 60, 67, 0.12)",
                  }}
                />
              ) : null}
            </div>
          ))}
        </section>
      </div>

      {!isAvoir ? (
        <FixedPrimaryAction
          facture={facture}
          busy={paidBusy}
          onMarkPaid={() => setPaidSheetOpen(true)}
          onOpenDocument={() => setApercuOpen(true)}
        />
      ) : null}
        </motion.div>
        <AnimatePresence>
          {partialAvoirOpen ? (
            <motion.div
              key="partial-avoir"
              initial={motionPushPanelPhase(reduceMotion, "initial")}
              animate={motionPushPanelPhase(reduceMotion, "animate")}
              exit={motionPushPanelPhase(reduceMotion, "exit")}
              transition={pushTransition}
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 6,
                display: "flex",
                flexDirection: "column",
                minHeight: 0,
                background: BG,
              }}
            >
              <PartialAvoirEditor
                factureId={displayFactureId}
                onBack={() => setPartialAvoirOpen(false)}
                onCreated={(avoirId, avoirNumber) => {
                  setPartialAvoirOpen(false);
                  finishAvoirCreation(avoirId, avoirNumber);
                }}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <PaymentModeActionSheet
        open={paidSheetOpen}
        amountLabel={facture ? formatFactureAmountTtc(facture.remainingToPay > 0 ? facture.remainingToPay : facture.amountTtc, facture?.currency) : ""}
        onPick={handlePaymentMode}
        onCancel={() => setPaidSheetOpen(false)}
      />

      <AvoirChoiceAlert
        open={avoirChoiceOpen}
        onCancel={() => setAvoirChoiceOpen(false)}
        onTotal={() => {
          const id = createTotalAvoirFromFacture(displayFactureId);
          setAvoirChoiceOpen(false);
          if (!id) return;
          const number = getFactureDetail(id)?.number ?? "";
          finishAvoirCreation(id, number);
        }}
        onPartial={() => {
          setAvoirChoiceOpen(false);
          setPartialAvoirOpen(true);
        }}
      />

      <PushPage
        open={clientFicheContactId != null}
        onClose={() => setClientFicheContactId(null)}
        title=""
        transparentHeader
      >
        {clientFicheContactId ? (
          <ClientFicheScreen contactId={clientFicheContactId} />
        ) : null}
      </PushPage>

      <FactureApercuFromDetail
        factureId={displayFactureId}
        open={apercuOpen}
        onClose={() => setApercuOpen(false)}
      />

      {facture ? (
        <EnvoiSheet
          open={envoiOpen}
          onClose={() => setEnvoiOpen(false)}
          title="Envoyer la facture"
          subtitle={formatFactureDisplayNumber(facture.number)}
          kind="facture"
          documentId={displayFactureId}
          defaultEmail={facture.client?.email ?? ""}
          defaultPhone={facture.client?.phone ?? ""}
          buildPdfPayload={async () => {
            const detail = getFactureDetail(displayFactureId);
            if (!detail) return null;
            await ensureDocumentCoFromArtisans();
            const doc = factureDetailToDDoc(detail);
            const makePdf = await loadMakePdf();
            const pdf = makePdf(doc);
            const dataUri = pdf.output("datauristring");
            const pdfBase64 = dataUri.replace(
              /^data:application\/pdf;base64,/i,
              "",
            );
            const prefix =
              detail.factureType === "avoir" ? "Avoir" : "Facture";
            const numLabel = formatFactureDisplayNumber(detail.number).replace(
              /\s+/g,
              "",
            );
            const filename =
              `${prefix}-${numLabel}.pdf`.replace(/[^\w.\-À-ÿ ]+/g, "") ||
              `${prefix}.pdf`;
            return { pdfBase64, filename };
          }}
          onSendSuccess={(channel, destination) => {
            const detail = getFactureDetail(displayFactureId);
            if (!detail) return;
            const entry: FactureHistoryEntry = {
              kind: "envoyee",
              label: "Envoyée",
              date: formatEnvoiHistoryStamp(),
            };
            const client = detail.client
              ? {
                  ...detail.client,
                  ...(channel === "email"
                    ? { email: destination }
                    : { phone: destination }),
                }
              : detail.client;
            setSendPatch({
              statusHeader: "Envoyée",
              history: [entry, ...detail.history],
              client,
            });
            if (channel === "email") {
              markFactureSentLocally(displayFactureId, destination);
            }
            void refreshFactureFromSupabase(displayFactureId).then(() => {
              setDetailTick((t) => t + 1);
              onDocumentsChanged?.();
            });
          }}
        />
      ) : null}

      <SuccessHud
        open={successHud != null}
        title={successHud?.title ?? ""}
        subtitle={successHud?.subtitle}
        onHidden={() => setSuccessHud(null)}
      />

      {relanceToast ? (
        <p style={RELANCE_TOAST_STYLE} role="status">
          {relanceToast}
        </p>
      ) : null}

      {photoLightbox ? (
        <button
          type="button"
          aria-label="Fermer la photo"
          onClick={() => setPhotoLightbox(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 3000,
            margin: 0,
            padding: 24,
            border: "none",
            background: "rgba(0, 0, 0, 0.92)",
            cursor: "zoom-out",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <img
            src={photoLightbox}
            alt=""
            style={{
              maxWidth: "100%",
              maxHeight: "100%",
              objectFit: "contain",
            }}
          />
        </button>
      ) : null}

      <IosAlert
        open={blockedAlertOpen}
        title="Suppression impossible"
        message={
          isAvoir
            ? "Un avoir ne peut pas être supprimé."
            : "Une facture émise ne peut pas être supprimée. Crée un avoir pour l'annuler."
        }
        confirmLabel="OK"
        onCancel={() => setBlockedAlertOpen(false)}
        onConfirm={() => setBlockedAlertOpen(false)}
      />

      <IosAlert
        open={persistErrorOpen}
        title="Enregistrement impossible"
        message={persistErrorMessage}
        confirmLabel="OK"
        onCancel={() => setPersistErrorOpen(false)}
        onConfirm={() => setPersistErrorOpen(false)}
      />

      <IosAlert
        open={deleteAlertOpen}
        title="Supprimer cette facture ?"
        message="Cette action est irréversible."
        confirmLabel="Supprimer"
        destructive
        onCancel={() => setDeleteAlertOpen(false)}
        onConfirm={() => {
          setDeleteAlertOpen(false);
          void deleteFacture(displayFactureId).then((ok) => {
            if (ok) onFactureDeleted();
          });
        }}
      />

    </div>
  );
}

export default FactureFiche;