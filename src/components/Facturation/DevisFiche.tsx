import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  BellRing,
  ChartNoAxesColumnIncreasing,
  ChevronLeft,
  Copy,
  FileText,
  Pencil,
  Percent,
  Send,
} from "lucide-react";
import { SuccessHud } from "../SuccessHud";
import {
  createSituationFactureFromDevis,
  formatFactureAmountTtc,
  getDevisLineBillingBases,
  getFactureDetail,
  getLastSituationPercentsByLine,
  getSituationCountForDevis,
  previewSituationInvoice,
} from "../../store/factures";
import EllipsisIcon from "../../assets/icons/ellipsis.svg?react";
import { MorphMenu } from "../MorphMenu/MorphMenu";
import { DevisApercu } from "./DevisApercu";
import { ClientFicheScreen } from "./ClientFiche";
import { SignatureSheet } from "./SignatureSheet";
import { PushPage } from "../StablePushPage";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  documentTotalsBreakdown,
  formatClientSnapshotAddress,
  applyDevisEnvoiLocal,
  formatDevisAmountTtc,
  getDevisCurrency,
  getDevisDetail,
  devisDeletionBlockedReason,
  loadDevisFromSupabase,
  markDevisSeen,
  resolveDocumentClientContactId,
  signDevisOnSite,
  type DevisDetail,
  type DevisHistoryEntry,
  type DevisLine,
  type DevisStatus,
} from "../../store/devis";
import { devisDetailToDDoc } from "../../lib/devisDoc";
import { cleanTravauxInfo, formatDebutTravaux } from "../../lib/conformite";
import { loadMakePdf } from "../../lib/loadDevisPdf";
import {
  bootstrapEntrepriseDocumentCoOnAuth,
  ensureDocumentCoFromArtisans,
} from "../../store/facturationSettings";
import { EnvoiSheet } from "../EnvoiSheet";
import { postManualRelance } from "../../lib/relancesApi";
import {
  MOTION_SPRING_STANDARD,
  motionPushPanelPhase,
  motionPushUnderTarget,
  motionTransitionStandard,
} from "../../lib/motion";
import { fmtDate, fmtTime } from "../../lib/intlCache";
import { keyboardHeight as currentKeyboardHeight, onKeyboardChange } from "../../lib/keyboard";
import {
  NOUVEAU_DOC_KEYBOARD_SCROLL,
  onNouveauDocFieldFocusCapture,
  scrollFieldInNouveauDocContainer,
} from "../../hooks/useKeyboardInset";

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

function resetWindowScrollTop() {
  if (window.scrollY !== 0) {
    window.scrollTo(0, 0);
  }
}

const MIN_PDF_BYTES = 1024;

/** Même binaire que DevisApercu (output blob / partage). */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function buildDevisPdfForEmail(detail: DevisDetail): Promise<{
  pdfBase64: string;
  filename: string;
} | null> {
  await ensureDocumentCoFromArtisans();
  const doc = devisDetailToDDoc(detail);
  const makePdf = await loadMakePdf();
  const pdf = makePdf(doc);
  const buffer = pdf.output("arraybuffer") as ArrayBuffer;
  if (buffer.byteLength < MIN_PDF_BYTES) return null;
  const head = new Uint8Array(buffer, 0, 5);
  if (String.fromCharCode(...head) !== "%PDF-") return null;
  const num = detail.number.replace(/\s+/g, "");
  const filename =
    `Devis-${num}.pdf`.replace(/[^\w.\-À-ÿ ]+/g, "") || "Devis.pdf";
  return { pdfBase64: arrayBufferToBase64(buffer), filename };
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

const BG = "#f2f2f7";
const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
const NAV_H = 44;
/** Sous `.push-page-back` (z-index 100) — comme `.cf-head` (70) sur la fiche client. */
const NAV_Z = 70;
/** Espace pour le bouton rond PushPage (left 16px + 44px). */
const PUSH_BACK_GUTTER = 60;
const COLLAPSE_PX = 100;
const NAV_SCROLL_THRESHOLD_PX = 4;
const NAV_BAR_FADE_MS = 150;
const FOOTER_PAD_Y = 12;
const FOOTER_BTN_H = 50;

const FOOTER_SAFE_PAD = 8;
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

/** Même verre que `.push-page-back` (PushPage.css), icône noire. */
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

const GLASS_MORE_ICON: CSSProperties = {
  display: "block",
  flex: "none",
  width: "auto",
  height: 4,
  color: "#000",
  pointerEvents: "none",
};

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
            gridTemplateColumns: "1fr 1fr",
            borderTop: "0.5px solid rgba(60, 60, 67, 0.16)",
          }}
        >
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
              fontWeight: destructive ? 600 : 400,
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

function TopNav({
  clientName,
  scrollProgress,
  navBarElevated,
  menuOpen,
  menuBtnRef,
  onMenuToggle,
  hidden = false,
}: {
  clientName: string;
  scrollProgress: number;
  navBarElevated: boolean;
  menuOpen: boolean;
  menuBtnRef: RefObject<HTMLButtonElement | null>;
  onMenuToggle: () => void;
  /** AD-116 · Page « Situation » ouverte par-dessus : la barre de la fiche (« … ») s'efface. */
  hidden?: boolean;
}) {
  return (
    <header
      aria-hidden={hidden || undefined}
      style={{
        position: "absolute",
        insetInline: 0,
        top: 0,
        zIndex: NAV_Z,
        paddingTop: NAV_TOP,
        pointerEvents: "none",
        opacity: hidden ? 0 : 1,
        visibility: hidden ? "hidden" : "visible",
        transition: hidden
          ? "opacity 200ms ease, visibility 0s linear 200ms"
          : "opacity 200ms ease",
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
        <div
          style={{ position: "relative", pointerEvents: hidden ? "none" : "auto" }}
        >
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

function ActionChip({
  icon: Icon,
  label,
  onPress,
  disabled = false,
  busy = false,
  dataTour,
}: {
  icon: typeof Send | typeof PdfLoadingIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Chargement : bloque les taps sans changer l'opacité du bouton. */
  busy?: boolean;
  dataTour?: string;
}) {
  const [pressed, setPressed] = useState(false);

  return (
    <button
      type="button"
      aria-label={label}
      aria-busy={busy || undefined}
      data-tour={dataTour}
      disabled={disabled}
      onClick={() => {
        if (!disabled && !busy) onPress();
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
        color: disabled ? "#8e8e93" : "#007aff",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.38 : pressed ? 0.5 : 1,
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
          color: VALUE_GRAY,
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
  line: DevisLine;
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
          {formatDevisAmountTtc(total, currency)}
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
        {line.quantity} × {formatDevisAmountTtc(line.unitPriceHt, currency)}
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
      <span style={{ color: "#000" }}>{value}</span>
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

/** AD-116 · Saisie d'un pourcentage : chiffres et une virgule (2 décimales max), « . » devient « , ». */
function sanitizePercentInput(raw: string): string {
  const cleaned = raw.replace(/\./g, ",").replace(/[^0-9,]/g, "");
  const comma = cleaned.indexOf(",");
  if (comma < 0) return cleaned.slice(0, 3);
  const int = cleaned.slice(0, comma).slice(0, 3);
  const dec = cleaned.slice(comma + 1).replace(/,/g, "").slice(0, 2);
  return `${int},${dec}`;
}

function formatPercentValue(n: number): string {
  if (!Number.isFinite(n)) return "";
  return String(Math.round(n * 100) / 100).replace(".", ",");
}

function SituationFactureEditor({
  devisId,
  onBack,
  onCreated,
}: {
  devisId: string;
  onBack: () => void;
  onCreated: (factureId: string, factureNumber: string) => void;
}) {
  const situationNumber = getSituationCountForDevis(devisId) + 1;
  const bases = useMemo(
    () => getDevisLineBillingBases(devisId) ?? [],
    [devisId],
  );
  const [percents, setPercents] = useState<Record<string, number>>(() => {
    const prev = getLastSituationPercentsByLine(devisId);
    const out: Record<string, number> = {};
    for (const base of getDevisLineBillingBases(devisId) ?? []) {
      out[base.lineId] = prev[base.lineId] ?? 0;
    }
    return out;
  });
  const [bulkPercent, setBulkPercent] = useState("");
  /* AD-116 · Texte en cours de saisie par ligne (le champ ne repart plus d'un « 0 » collé devant). */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [kbHeight, setKbHeight] = useState(() => currentKeyboardHeight());
  /* AD-116 · Barre floutée sous le titre dès que le contenu défile (comme la barre de la fiche). */
  const [navElevated, setNavElevated] = useState(false);

  useEffect(() => onKeyboardChange((h) => setKbHeight(h)), []);

  /* AD-116 · Une fois la marge du clavier appliquée, le champ actif (et le récapitulatif s'il tient) remonte. */
  useEffect(() => {
    if (kbHeight <= 0) return;
    const active = document.activeElement;
    const scrollEl = scrollRef.current;
    if (!(active instanceof HTMLInputElement) || !scrollEl?.contains(active)) return;
    const raf = requestAnimationFrame(() => scrollFieldInNouveauDocContainer(active));
    return () => cancelAnimationFrame(raf);
  }, [kbHeight]);

  const preview = useMemo(
    () => previewSituationInvoice(devisId, percents),
    [devisId, percents],
  );

  const canCreate =
    preview != null &&
    !preview.invalid &&
    preview.situationHt > 0 &&
    preview.billLines.length > 0;

  const applyBulkPercent = () => {
    const n = Number.parseFloat(bulkPercent.replace(",", "."));
    if (!Number.isFinite(n)) return;
    const clamped = Math.min(100, Math.max(0, n));
    setDrafts({});
    setPercents((prev) => {
      const next = { ...prev };
      for (const base of bases) {
        next[base.lineId] = clamped;
      }
      return next;
    });
  };

  const setLinePercent = (lineId: string, raw: string) => {
    const n = Number.parseFloat(raw.replace(",", "."));
    setPercents((prev) => ({
      ...prev,
      [lineId]: Number.isFinite(n) ? n : 0,
    }));
  };

  const handleCreate = () => {
    if (!canCreate) return;
    const id = createSituationFactureFromDevis(devisId, percents);
    if (!id) return;
    const number = getFactureDetail(id)?.number ?? "";
    onCreated(id, number);
  };

  return (
    /* AD-116 · Comme AD-85 : l'app est en color-scheme: dark (index.html), le texte sans couleur était blanc. */
    <div style={{ ...SHELL, color: "#000", colorScheme: "light" }}>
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
        <div
          aria-hidden
          style={{
            position: "absolute",
            top: `calc(-1 * ${NAV_TOP})`,
            right: 0,
            bottom: 0,
            left: 0,
            zIndex: -1,
            background: "rgba(242, 242, 247, 0.8)",
            WebkitBackdropFilter: "saturate(180%) blur(20px)",
            backdropFilter: "saturate(180%) blur(20px)",
            borderBottom: navElevated
              ? "0.5px solid #c6c6c8"
              : "0.5px solid transparent",
            opacity: navElevated ? 1 : 0,
            transition: `opacity ${NAV_BAR_FADE_MS}ms ease, border-color ${NAV_BAR_FADE_MS}ms ease`,
            pointerEvents: "none",
          }}
        />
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
          Situation n°{situationNumber}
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
        ref={scrollRef}
        className={NOUVEAU_DOC_KEYBOARD_SCROLL}
        onFocusCapture={onNouveauDocFieldFocusCapture}
        onScroll={(e) => {
          const elevated = e.currentTarget.scrollTop > NAV_SCROLL_THRESHOLD_PX;
          setNavElevated((prev) => (prev === elevated ? prev : elevated));
        }}
        style={{
          ...SCROLL,
          paddingTop: `calc(${NAV_TOP} + ${NAV_H}px + 16px)`,
          paddingBottom: kbHeight > 0 ? kbHeight + 16 : SCROLL_PAD_BOTTOM,
        }}
      >
        <div style={{ ...CARD, marginTop: 0 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "12px 16px",
              boxSizing: "border-box",
            }}
          >
            <span style={{ flex: 1, fontSize: 15, color: "#007aff" }}>
              Tout à
            </span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              value={bulkPercent}
              onChange={(e) => setBulkPercent(sanitizePercentInput(e.target.value))}
              placeholder="0"
              style={{
                width: 56,
                margin: 0,
                padding: 0,
                border: "none",
                background: "transparent",
                textAlign: "right",
                font: "inherit",
                fontSize: 17,
                fontWeight: 600,
              }}
            />
            <span style={{ fontSize: 17, fontWeight: 600 }}>%</span>
            <button
              type="button"
              onClick={applyBulkPercent}
              style={{
                margin: 0,
                padding: "4px 10px",
                border: "none",
                borderRadius: 8,
                background: "rgba(0, 122, 255, 0.12)",
                color: "#007aff",
                fontSize: 15,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Appliquer
            </button>
          </div>
        </div>

        <p style={SECTION_TITLE}>Lignes du devis</p>
        <section style={CARD} aria-label="Avancement par ligne">
          {bases.map((base, index) => {
            const pct = percents[base.lineId] ?? 0;
            const over = pct > 100.001;
            return (
              <div key={base.lineId}>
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
                      {base.designation}
                    </p>
                    <p
                      style={{
                        margin: "4px 0 0",
                        fontSize: 15,
                        color: "#8e8e93",
                        lineHeight: 1.2,
                      }}
                    >
                      {formatDevisAmountTtc(base.htNet, getDevisCurrency(devisId))} HT
                    </p>
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    enterKeyHint="done"
                    placeholder="0"
                    value={drafts[base.lineId] ?? formatPercentValue(pct)}
                    onFocus={(e) => {
                      const el = e.currentTarget;
                      const text = pct === 0 ? "" : formatPercentValue(pct);
                      setDrafts((prev) => ({ ...prev, [base.lineId]: text }));
                      requestAnimationFrame(() => {
                        if (document.activeElement === el && el.value) {
                          el.setSelectionRange(0, el.value.length);
                        }
                      });
                    }}
                    onChange={(e) => {
                      const text = sanitizePercentInput(e.target.value);
                      setDrafts((prev) => ({ ...prev, [base.lineId]: text }));
                      setLinePercent(base.lineId, text);
                    }}
                    onBlur={() =>
                      setDrafts((prev) => {
                        const next = { ...prev };
                        delete next[base.lineId];
                        return next;
                      })
                    }
                    aria-label={`Avancement ${base.designation}`}
                    style={{
                      width: 52,
                      margin: 0,
                      padding: 0,
                      border: "none",
                      background: "transparent",
                      textAlign: "right",
                      font: "inherit",
                      fontSize: 17,
                      fontWeight: 600,
                      color: over ? "#ff3b30" : "#000",
                    }}
                  />
                  <span
                    style={{
                      flex: "none",
                      fontSize: 15,
                      color: "#8e8e93",
                    }}
                  >
                    %
                  </span>
                </div>
              </div>
            );
          })}
        </section>

        <p style={SECTION_TITLE}>Récapitulatif</p>
        <section
          style={CARD}
          aria-label="Récapitulatif situation"
          data-keyboard-companion
        >
          <GroupedRow
            label="Cumul HT"
            value={
              preview
                ? formatFactureAmountTtc(preview.cumulativeHt, getDevisCurrency(devisId))
                : "—"
            }
          />
          <GroupedRow
            label="Déjà facturé"
            value={
              preview
                ? formatFactureAmountTtc(preview.alreadyInvoicedHt, getDevisCurrency(devisId))
                : "—"
            }
          />
          <GroupedRow
            label="Montant de cette situation HT"
            value={
              preview
                ? formatFactureAmountTtc(preview.situationHt, getDevisCurrency(devisId))
                : "—"
            }
          />
          <GroupedRow
            label="TVA"
            value={
              preview
                ? formatFactureAmountTtc(preview.situationTva, getDevisCurrency(devisId))
                : "—"
            }
          />
          <GroupedRow
            label="TTC"
            value={
              preview
                ? formatFactureAmountTtc(preview.situationTtc, getDevisCurrency(devisId))
                : "—"
            }
            last
          />
        </section>
      </div>
    </div>
  );
}

function AcomptePercentAlert({
  open,
  value,
  onChange,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  value: number;
  onChange: (n: number) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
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
          /* AD-116 · Comme AD-85 : sans couleur explicite, titre et « 30 % » héritaient du blanc (color-scheme: dark). */
          color: "#000",
          colorScheme: "light",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: "20px 16px 12px", textAlign: "center" }}>
          <p
            style={{
              margin: "0 0 12px",
              fontSize: 17,
              fontWeight: 600,
              lineHeight: 1.25,
            }}
          >
            Facturer un acompte
          </p>
          <motion.div
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.25 }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "8px 12px",
                borderRadius: 10,
                background: "rgba(118, 118, 128, 0.12)",
              }}
            >
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                value={value}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(n)) onChange(Math.min(100, Math.max(1, n)));
                }}
                style={{
                  width: 48,
                  margin: 0,
                  padding: 0,
                  border: "none",
                  background: "transparent",
                  textAlign: "right",
                  font: "inherit",
                  fontSize: 17,
                  fontWeight: 600,
                }}
              />
              <span style={{ fontSize: 17, fontWeight: 600 }}>%</span>
            </div>
          </motion.div>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            borderTop: "0.5px solid rgba(60, 60, 67, 0.16)",
          }}
        >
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
            }}
          >
            Annuler
          </button>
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
              fontWeight: 600,
              color: "#007aff",
            }}
          >
            Créer
          </button>
        </div>
      </div>
    </div>
  );
}

function FixedPrimaryAction({
  devis,
  onSign,
  onFacturer,
  onViewFacture,
}: {
  devis: DevisDetail;
  onSign: () => void;
  onFacturer: () => void;
  onViewFacture: (factureId: string) => void;
}) {
  const primary =
    devis.status === "brouillon" || devis.status === "en_attente"
      ? { label: "Faire signer", action: "sign" as const }
      : devis.status === "signe"
        ? { label: "Facturer", action: "facture" as const }
        : devis.status === "facture" && devis.linkedFactureId
          ? { label: "Voir la facture", action: "view" as const }
          : null;

  if (!primary) return null;

  return (
    <div
      style={{
        flex: "none",
        flexShrink: 0,
        zIndex: 50,
        padding: `${FOOTER_PAD_Y}px 16px calc(env(safe-area-inset-bottom, 0px) + ${FOOTER_SAFE_PAD}px)`,
        background: "rgba(255, 255, 255, 0.94)",
        borderTop: "0.5px solid rgba(60, 60, 67, 0.16)",
        boxSizing: "border-box",
        pointerEvents: "auto",
      }}
    >
      <button
        type="button"
        data-tour={
          primary.action === "sign"
            ? "mission-devis-faire-signer"
            : primary.action === "facture"
              ? "mission-devis-facturer"
              : undefined
        }
        onClick={() => {
          if (primary.action === "sign") onSign();
          else if (primary.action === "facture") onFacturer();
          else if (devis.linkedFactureId) onViewFacture(devis.linkedFactureId);
        }}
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
          WebkitTapHighlightColor: "transparent",
        }}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={primary.label}
            initial={{ opacity: 0, transform: "translateY(6px)" }}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            exit={{ opacity: 0, transform: "translateY(-6px)" }}
            transition={MOTION_SPRING_STANDARD}
            style={{ display: "block" }}
          >
            {primary.label}
          </motion.span>
        </AnimatePresence>
      </button>
    </div>
  );
}

type DevisFicheProps = {
  devisId: string;
  /** Incrémenté après édition en feuille — relit le store sans remonter la fiche. */
  detailRevision?: number;
  onEditDevis: () => void;
  onDuplicateDevis: () => void;
  onFacturerSolde: (devisId: string) => void;
  onFacturerAcompte: (devisId: string, percent: number) => void;
  onDevisSigned: () => void;
  onOpenFacture: (factureId: string) => void;
  onDevisDeleted: () => void;
  onDocumentsChanged?: () => void;
};

export function DevisFiche({
  devisId,
  detailRevision = 0,
  onEditDevis,
  onDuplicateDevis,
  onFacturerSolde,
  onFacturerAcompte,
  onDevisSigned: _onDevisSigned,
  onOpenFacture,
  onDevisDeleted,
  onDocumentsChanged,
}: DevisFicheProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [navBarElevated, setNavBarElevated] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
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
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [deleteAlertOpen, setDeleteAlertOpen] = useState(false);
  const [acompteAlertOpen, setAcompteAlertOpen] = useState(false);
  const [acomptePercent, setAcomptePercent] = useState(30);
  const [situationEditorOpen, setSituationEditorOpen] = useState(false);
  const [photoLightbox, setPhotoLightbox] = useState<string | null>(null);
  const [clientFicheContactId, setClientFicheContactId] = useState<
    string | null
  >(null);
  const [successHud, setSuccessHud] = useState<{
    title: string;
    subtitle?: string;
  } | null>(null);
  const [envoiOpen, setEnvoiOpen] = useState(false);
  const [relanceToast, setRelanceToast] = useState<string | null>(null);
  const [relanceBusy, setRelanceBusy] = useState(false);
  const [sendPatch, setSendPatch] = useState<{
    statusLabel: string;
    status: DevisStatus;
    history: readonly DevisHistoryEntry[];
    client: DevisDetail["client"];
  } | null>(null);
  const [detailTick, setDetailTick] = useState(0);

  useEffect(() => {
    setSendPatch(null);
  }, [devisId]);

  useEffect(() => {
    bootstrapEntrepriseDocumentCoOnAuth();
    void ensureDocumentCoFromArtisans();
  }, []);

  const devis = useMemo(() => {
    const base = getDevisDetail(devisId);
    if (!base || !sendPatch) return base;
    return {
      ...base,
      status: sendPatch.status,
      history: sendPatch.history,
      client: sendPatch.client ?? base.client,
    };
  }, [devisId, detailTick, detailRevision, sendPatch]);

  const getMenuAnchor = useCallback(
    () => menuBtnRef.current,
    [],
  );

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
  }, [devisId]);

  useEffect(() => {
    void loadDevisFromSupabase(true).then(() => setDetailTick((t) => t + 1));
  }, [devisId]);

  useEffect(() => {
    if (markDevisSeen(devisId)) {
      onDocumentsChanged?.();
    }
  }, [devisId, onDocumentsChanged]);

  const reduceMotion = useReducedMotion() ?? false;
  const pushTransition = motionTransitionStandard(reduceMotion);

  if (!devis) {
    return (
      <div style={SHELL}>
        <div style={SCROLL}>
          <p style={{ padding: 24, color: "#8e8e93", textAlign: "center" }}>
            Devis introuvable
          </p>
        </div>
      </div>
    );
  }

  const statusColor = DEVIS_STATUS_COLOR[devis.status];
  /* Devis signé ou déjà facturé : conservé comme preuve, la base refuse sa suppression. */
  const deleteBlockedReason = devisDeletionBlockedReason(devisId);
  const deleteBlocked =
    devis.status === "signe" || devis.status === "facture" || deleteBlockedReason != null;
  const statusLabel = sendPatch?.statusLabel ?? DEVIS_STATUS_LABEL[devis.status];
  const totalsBreakdown = documentTotalsBreakdown({
    totalHt: devis.totalHt,
    tva: devis.tva,
    totalTtc: devis.amountTtc,
    billingOptions: devis.draftForm?.billingOptions,
    acompteAmount: devis.draftForm?.totals?.acompteAmount,
  });
  const docPhotos = devis.draftForm?.docPhotos ?? [];
  const ficheTravaux = cleanTravauxInfo(devis.draftForm?.travaux);
  const clientAddress = formatClientSnapshotAddress(devis.client);
  const clientContactId = resolveDocumentClientContactId(
    devis.client,
    devis.clientName,
  );

  return (
    <div style={SHELL}>
      <TopNav
        clientName={devis.clientName}
        scrollProgress={scrollProgress}
        navBarElevated={navBarElevated}
        menuOpen={menuOpen}
        menuBtnRef={menuBtnRef}
        onMenuToggle={() => setMenuOpen((v) => !v)}
        hidden={situationEditorOpen}
      />
      <MorphMenu
        variant="light"
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        getAnchor={getMenuAnchor}
        lightItems={[
          ...(devis.status !== "signe" && devis.status !== "facture"
            ? [
                {
                  label: "Modifier",
                  icon: <Pencil size={20} strokeWidth={2} />,
                  onSelect: () => {
                    setMenuOpen(false);
                    onEditDevis();
                  },
                },
              ]
            : []),
          {
            label: "Dupliquer",
            icon: <Copy size={20} strokeWidth={2} />,
            onSelect: () => {
              setMenuOpen(false);
              onDuplicateDevis();
            },
          },
          ...(devis.status === "signe"
            ? [
                {
                  label: "Facturer une situation",
                  icon: (
                    <ChartNoAxesColumnIncreasing size={20} strokeWidth={2} />
                  ),
                  onSelect: () => {
                    setMenuOpen(false);
                    setSituationEditorOpen(true);
                  },
                },
                {
                  label: "Facturer un acompte",
                  icon: <Percent size={20} strokeWidth={2} />,
                  onSelect: () => {
                    setMenuOpen(false);
                    setAcompteAlertOpen(true);
                  },
                },
              ]
            : []),
        ]}
        onDangerSelect={() => setDeleteAlertOpen(true)}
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
          animate={motionPushUnderTarget(reduceMotion, situationEditorOpen)}
          transition={pushTransition}
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            pointerEvents: situationEditorOpen ? "none" : "auto",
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
            {formatDevisAmountTtc(devis.amountTtc, getDevisCurrency(devisId))}
          </p>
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
            {devis.clientName}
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
          {devis.client?.phone ? (
            <p
              style={{
                margin: 0,
                fontSize: 15,
                lineHeight: 1.25,
                color: "#8e8e93",
              }}
            >
              {devis.client.phone}
              {devis.client.email ? ` · ${devis.client.email}` : ""}
            </p>
          ) : devis.client?.email ? (
            <p
              style={{
                margin: 0,
                fontSize: 15,
                lineHeight: 1.25,
                color: "#8e8e93",
              }}
            >
              {devis.client.email}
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
            <span style={{ color: "#8e8e93" }}>{devis.number}</span>
            <span style={{ color: "#8e8e93" }}> · </span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={devis.status}
                initial={{ opacity: 0, transform: "translateY(4px)" }}
                animate={{ opacity: 1, transform: "translateY(0px)" }}
                exit={{ opacity: 0, transform: "translateY(-4px)" }}
                transition={MOTION_SPRING_STANDARD}
                style={{ color: statusColor, display: "inline-block" }}
              >
                ● {statusLabel}
              </motion.span>
            </AnimatePresence>
          </p>
        </header>

        <DevisQuickActions
          devis={devis}
          signed={devis.status === "signe" || devis.status === "facture"}
          relanceBusy={relanceBusy}
          onRelancer={() => {
            if (relanceBusy) return;
            setRelanceBusy(true);
            void postManualRelance({ devis_id: devisId }).then((res) => {
              setRelanceBusy(false);
              setRelanceToast(res.ok ? "Relance envoyée" : res.error || "Erreur");
              if (res.ok) onDocumentsChanged?.();
              window.setTimeout(() => setRelanceToast(null), 2600);
            });
          }}
          onEnvoi={() => setEnvoiOpen(true)}
          pdfLoading={pdfLoading}
          onPdf={() => {
            void handleOpenPdf();
          }}
          onEdit={() => onEditDevis()}
          onEditBlocked={() => {
            window.alert(
              "Un devis signé ne peut plus être modifié. Duplique-le pour en faire un nouveau.",
            );
          }}
        />

        <p style={SECTION_TITLE}>Informations</p>
        <section style={CARD} aria-label="Informations">
          <GroupedRow
            label="Client"
            value={devis.clientName}
            onPress={
              clientContactId
                ? () => setClientFicheContactId(clientContactId)
                : undefined
            }
          />
          {clientAddress ? (
            <GroupedRow label="Adresse" value={clientAddress} />
          ) : null}
          {devis.client?.phone ? (
            <GroupedRow label="Téléphone" value={devis.client.phone} />
          ) : null}
          {devis.client?.email ? (
            <GroupedRow label="E-mail" value={devis.client.email} />
          ) : null}
          <GroupedRow label="Objet" value={devis.subject} />
          <GroupedRow
            label="Chantier lié"
            value={devis.chantierName ?? "Aucun"}
          />
          <GroupedRow label="Émission" value={devis.issuedAt} />
          <GroupedRow label="Validité" value={devis.validUntil} last={!ficheTravaux} />
          {ficheTravaux?.debut ? (
            <GroupedRow
              label="Début des travaux"
              value={formatDebutTravaux(ficheTravaux.debut)}
              last={!ficheTravaux.duree && !ficheTravaux.dechets}
            />
          ) : null}
          {ficheTravaux?.duree ? (
            <GroupedRow
              label="Durée estimée"
              value={ficheTravaux.duree}
              last={!ficheTravaux.dechets}
            />
          ) : null}
          {ficheTravaux?.dechets ? (
            <GroupedRow
              label="Déchets (loi AGEC)"
              value={ficheTravaux.dechets.modalites || "Renseignés"}
              last
            />
          ) : null}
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

        <p style={SECTION_TITLE}>Lignes</p>
        <section style={CARD} aria-label="Lignes du devis">
          {devis.lines.map((line, i) => (
            <LineRow
              key={`${line.designation}-${i}`}
              line={line}
              last={i === devis.lines.length - 1}
              currency={getDevisCurrency(devisId)}
            />
          ))}
        </section>

        <p style={SECTION_TITLE}>Totaux</p>
        <section style={CARD} aria-label="Totaux">
          <TotalRow
            label="Total HT"
            value={formatDevisAmountTtc(devis.totalHt, getDevisCurrency(devisId))}
          />
          <TotalRow
            label="TVA"
            value={formatDevisAmountTtc(totalsBreakdown.displayTva, getDevisCurrency(devisId))}
          />
          <TotalRow
            label="Total TTC"
            value={formatDevisAmountTtc(totalsBreakdown.totalTtc, getDevisCurrency(devisId))}
            strong={!totalsBreakdown.showRetenue}
            last={
              !totalsBreakdown.showAutoliquidation &&
              !totalsBreakdown.showRetenue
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
              value={formatDevisAmountTtc(-totalsBreakdown.retenueAmount, getDevisCurrency(devisId))}
            />
          ) : null}
          {totalsBreakdown.showRetenue ? (
            <TotalRow
              label="Net à payer"
              value={formatDevisAmountTtc(totalsBreakdown.netAPayer, getDevisCurrency(devisId))}
              strong
              last
            />
          ) : null}
        </section>

        <p style={SECTION_TITLE}>Historique</p>
        <section style={CARD} aria-label="Historique">
          {devis.history.map((h, i) => (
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
              {i < devis.history.length - 1 ? (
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

      <FixedPrimaryAction
        devis={devis}
        onSign={() => setSignatureOpen(true)}
        onFacturer={() => onFacturerSolde(devisId)}
        onViewFacture={onOpenFacture}
      />
        </motion.div>
        <AnimatePresence>
          {situationEditorOpen ? (
            <motion.div
              key="situation-facture"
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
              <SituationFactureEditor
                devisId={devisId}
                onBack={() => setSituationEditorOpen(false)}
                onCreated={(factureId, factureNumber) => {
                  setSituationEditorOpen(false);
                  setDetailTick((t) => t + 1);
                  onDocumentsChanged?.();
                  onOpenFacture(factureId);
                  setSuccessHud({
                    title: "Facture créée",
                    subtitle: factureNumber,
                  });
                }}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <SignatureSheet
        open={signatureOpen}
        clientName={devis.clientName}
        devisNumber={devis.number}
        amountTtc={devis.amountTtc}
        currency={getDevisCurrency(devisId)}
        onClose={() => setSignatureOpen(false)}
        onValidate={({ nom, pngDataUrl }) => {
          const scrollEl = scrollRef.current;
          const scrollTop = scrollEl?.scrollTop ?? 0;
          if (signDevisOnSite(devisId, { nom, pngDataUrl })) {
            setSignatureOpen(false);
            setDetailTick((t) => t + 1);
            onDocumentsChanged?.();
            setSuccessHud({ title: "Devis signé" });
            const restore = () => {
              if (scrollEl) scrollEl.scrollTop = scrollTop;
            };
            requestAnimationFrame(restore);
            window.setTimeout(restore, 0);
          }
        }}
      />

      <DevisApercu
        devisId={devisId}
        open={apercuOpen}
        onClose={() => setApercuOpen(false)}
      />

      <EnvoiSheet
        open={envoiOpen}
        onClose={() => setEnvoiOpen(false)}
        title="Envoyer le devis"
        subtitle={devis.number}
        kind="devis"
        documentId={devisId}
        defaultEmail={devis.client?.email ?? ""}
        defaultPhone={devis.client?.phone ?? ""}
        buildPdfPayload={async () => {
          const detail = getDevisDetail(devisId);
          if (!detail) return null;
          return buildDevisPdfForEmail(detail);
        }}
        onSendSuccess={(channel, destination) => {
          const detail = getDevisDetail(devisId);
          if (!detail) return;
          const entry: DevisHistoryEntry = {
            kind: "envoye",
            label: "Envoyé",
            date: formatEnvoiHistoryStamp(),
          };
          const nextStatus: DevisStatus =
            detail.status === "brouillon" ? "en_attente" : detail.status;
          const client = detail.client
            ? {
                ...detail.client,
                ...(channel === "email"
                  ? { email: destination }
                  : { phone: destination }),
              }
            : detail.client;
          const history = [entry, ...detail.history];
          applyDevisEnvoiLocal(devisId, {
            status: nextStatus,
            history,
            client,
          });
          setSendPatch({
            statusLabel: "Envoyé",
            status: nextStatus,
            history,
            client,
          });
          setDetailTick((t) => t + 1);
          onDocumentsChanged?.();
        }}
      />

      <AcomptePercentAlert
        open={acompteAlertOpen}
        value={acomptePercent}
        onChange={setAcomptePercent}
        onCancel={() => setAcompteAlertOpen(false)}
        onConfirm={() => {
          setAcompteAlertOpen(false);
          onFacturerAcompte(devisId, acomptePercent);
        }}
      />

      <IosAlert
        open={deleteAlertOpen}
        title={deleteBlocked ? "Suppression impossible" : "Supprimer ce devis ?"}
        message={
          deleteBlocked
            ? (deleteBlockedReason ??
              "Un devis signé est conservé comme preuve : il ne peut pas être supprimé.")
            : "Cette action est irréversible."
        }
        confirmLabel={deleteBlocked ? "OK" : "Supprimer"}
        destructive={!deleteBlocked}
        onCancel={() => setDeleteAlertOpen(false)}
        onConfirm={() => {
          setDeleteAlertOpen(false);
          if (deleteBlocked) return;
          onDocumentsChanged?.();
          onDevisDeleted();
        }}
      />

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
    </div>
  );
}

function DevisQuickActions({
  devis: _devis,
  signed,
  relanceBusy,
  pdfLoading = false,
  onRelancer,
  onEnvoi,
  onPdf,
  onEdit,
  onEditBlocked,
}: {
  devis: DevisDetail;
  signed: boolean;
  relanceBusy?: boolean;
  pdfLoading?: boolean;
  onRelancer: () => void;
  onEnvoi: () => void;
  onPdf: () => void;
  onEdit: () => void;
  onEditBlocked: () => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        padding: "0 16px 20px",
        boxSizing: "border-box",
      }}
    >
      <ActionChip
        icon={BellRing}
        label="Relancer"
        disabled={relanceBusy}
        onPress={onRelancer}
      />
      <ActionChip
        icon={Send}
        label="Envoyer"
        disabled={signed}
        onPress={() => {
          if (!signed) onEnvoi();
        }}
      />
      <ActionChip
        icon={Pencil}
        label="Modifier"
        disabled={signed}
        onPress={() => {
          if (signed) onEditBlocked();
          else onEdit();
        }}
      />
      <ActionChip
        icon={pdfLoading ? PdfLoadingIcon : FileText}
        label={pdfLoading ? "PDF…" : "PDF"}
        busy={pdfLoading}
        onPress={onPdf}
      />
    </div>
  );
}

export default DevisFiche;