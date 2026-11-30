import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  BellRing,
  ChevronLeft,
  Ellipsis,
  FileText,
  Send,
} from "lucide-react";
import {
  FACTURE_STATUS_COLOR,
  formatFactureAmountTtc,
  getFactureDetail,
  type FactureDetail,
  type FactureLine,
} from "../../store/factures";

const BG = "#f2f2f7";
const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
const NAV_H = 44;
const NAV_Z = 200;
const COLLAPSE_PX = 100;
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

function logAction(action: string, facture: FactureDetail) {
  console.log(`[FactureFiche] ${action}`, facture.number);
}

const BACK_BTN: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  gap: 1,
  boxSizing: "border-box",
  minWidth: 44,
  minHeight: 44,
  margin: 0,
  padding: "0 8px 0 4px",
  border: "none",
  background: "transparent",
  color: "#007aff",
  fontSize: 17,
  fontWeight: 400,
  lineHeight: 1.2,
  cursor: "pointer",
  pointerEvents: "auto",
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent",
};

function usePushPageFicheLayer(
  shellRef: import("react").RefObject<HTMLDivElement | null>,
) {
  useLayoutEffect(() => {
    const root = shellRef.current;
    const page = root?.closest<HTMLElement>(".push-page");
    const content = root?.closest<HTMLElement>(".push-page-content");
    const nav = page?.querySelector<HTMLElement>(".push-page-nav");
    if (!content || !nav) return;

    const prevNavDisplay = nav.style.display;
    const prevContentZ = content.style.zIndex;
    const prevContentPos = content.style.position;

    nav.style.display = "none";
    content.style.position = "relative";
    content.style.zIndex = "101";

    return () => {
      nav.style.display = prevNavDisplay;
      content.style.zIndex = prevContentZ;
      content.style.position = prevContentPos;
    };
  }, []);
}

function useFicheBack(onClose: () => void) {
  return useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      onClose();
    },
    [onClose],
  );
}

function statusDotColor(facture: FactureDetail): string {
  return FACTURE_STATUS_COLOR[facture.status];
}

function TopNav({
  clientName,
  scrollProgress,
  facture,
  menuOpen,
  onMenuToggle,
  onMenuClose,
  onClose,
}: {
  clientName: string;
  scrollProgress: number;
  facture: FactureDetail;
  menuOpen: boolean;
  onMenuToggle: () => void;
  onMenuClose: () => void;
  onClose: () => void;
}) {
  const handleBack = useFicheBack(onClose);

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
        style={{
          display: "flex",
          alignItems: "center",
          height: NAV_H,
          padding: "0 8px",
          boxSizing: "border-box",
        }}
      >
        <button
          type="button"
          aria-label="Retour"
          onPointerUp={handleBack}
          onClick={handleBack}
          style={BACK_BTN}
        >
          <ChevronLeft size={17} strokeWidth={2} aria-hidden />
          Factures
        </button>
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
            type="button"
            aria-label="Plus d'options"
            aria-expanded={menuOpen}
            onClick={onMenuToggle}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 44,
              height: 44,
              margin: 0,
              padding: 0,
              border: "none",
              background: "transparent",
              cursor: "pointer",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                borderRadius: "50%",
                background: "rgba(120, 120, 128, 0.16)",
                color: "#3c3c43",
              }}
            >
              <Ellipsis size={16} strokeWidth={2.25} aria-hidden />
            </span>
          </button>
          {menuOpen ? (
            <div
              role="menu"
              style={{
                position: "absolute",
                top: 48,
                right: 0,
                minWidth: 220,
                padding: "6px 0",
                borderRadius: 12,
                background: "rgba(255, 255, 255, 0.98)",
                boxShadow: "0 8px 32px rgba(0, 0, 0, 0.12)",
                pointerEvents: "auto",
              }}
            >
              {(
                [
                  { label: "Créer un avoir", danger: false },
                  { label: "Dupliquer", danger: false },
                  { label: "Supprimer", danger: true },
                ] as const
              ).map(({ label, danger }) => (
                <button
                  key={label}
                  type="button"
                  role="menuitem"
                  style={{
                    display: "block",
                    width: "100%",
                    margin: 0,
                    padding: "12px 16px",
                    border: "none",
                    background: "transparent",
                    color: danger ? "#ff3b30" : "#000",
                    fontSize: 17,
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                  onClick={() => {
                    logAction(label, facture);
                    onMenuClose();
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

function ActionChip({
  icon: Icon,
  label,
  onPress,
}: {
  icon: typeof Send;
  label: string;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);

  return (
    <button
      type="button"
      aria-label={label}
      onClick={onPress}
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

function GroupedRow({
  label,
  value,
  last,
}: {
  label: string;
  value: string;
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
    </div>
  );
}

function LineRow({ line, last }: { line: FactureLine; last?: boolean }) {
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
          {formatFactureAmountTtc(total)}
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
        {line.quantity} × {formatFactureAmountTtc(line.unitPriceHt)}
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
}

function TotalRow({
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
}

function FixedPrimaryAction({ facture }: { facture: FactureDetail }) {
  const isPaid = facture.status === "payee";
  const label = isPaid ? "Télécharger le reçu" : "Marquer comme payée";
  const action = label;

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
          background: "rgba(255, 255, 255, 0.72)",
          WebkitBackdropFilter: "blur(20px) saturate(180%)",
          backdropFilter: "blur(20px) saturate(180%)",
          borderTop: "0.5px solid rgba(60, 60, 67, 0.16)",
          boxSizing: "border-box",
          pointerEvents: "none",
        }}
      >
        <button
          type="button"
          onClick={() => logAction(action, facture)}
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
  onClose: () => void;
};

export function FactureFiche({ factureId, onClose }: FactureFicheProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  usePushPageFicheLayer(shellRef);

  const facture = getFactureDetail(factureId);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const p = Math.min(1, Math.max(0, el.scrollTop / COLLAPSE_PX));
      setScrollProgress(p);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, [factureId]);

  if (!facture) {
    return (
      <div ref={shellRef} style={SHELL}>
        <EmptyStateNav onClose={onClose} />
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
    facture.factureType === "acompte"
      ? facture.typeLabel
      : facture.factureType === "situation"
        ? facture.typeLabel
        : "Solde";

  return (
    <div ref={shellRef} style={SHELL}>
      <TopNav
        clientName={facture.clientName}
        scrollProgress={scrollProgress}
        facture={facture}
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen((v) => !v)}
        onMenuClose={() => setMenuOpen(false)}
        onClose={onClose}
      />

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
            {formatFactureAmountTtc(facture.amountTtc)}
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
            {facture.clientName}
          </p>
          <p
            style={{
              margin: 0,
              fontSize: 15,
              fontWeight: 400,
              lineHeight: 1.2,
            }}
          >
            <span style={{ color: "#8e8e93" }}>{facture.number}</span>
            <span style={{ color: "#8e8e93" }}> · </span>
            <span style={{ color: dotColor }}>● {facture.statusHeader}</span>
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
          <ActionChip
            icon={BellRing}
            label="Relancer"
            onPress={() => logAction("Relancer", facture)}
          />
          <ActionChip
            icon={Send}
            label="Envoyer"
            onPress={() => logAction("Envoyer", facture)}
          />
          <ActionChip
            icon={FileText}
            label="PDF"
            onPress={() => logAction("PDF", facture)}
          />
        </div>

        <p style={SECTION_TITLE}>Informations</p>
        <section style={CARD} aria-label="Informations">
          <GroupedRow label="Type" value={typeDisplay} />
          <GroupedRow label="Devis d'origine" value={facture.devisNumber} />
          <GroupedRow
            label="Chantier lié"
            value={facture.chantierName ?? "Aucun"}
          />
          <GroupedRow label="Émission" value={facture.issuedAt} />
          <GroupedRow label="Échéance" value={facture.dueAt} />
          <GroupedRow label="Mode de paiement" value={facture.paymentMode} last />
        </section>

        <p style={SECTION_TITLE}>Lignes</p>
        <section style={CARD} aria-label="Lignes de la facture">
          {facture.lines.map((line, i) => (
            <LineRow
              key={`${line.designation}-${i}`}
              line={line}
              last={i === facture.lines.length - 1}
            />
          ))}
        </section>

        <p style={SECTION_TITLE}>Totaux</p>
        <section style={CARD} aria-label="Totaux">
          <TotalRow
            label="Total HT"
            value={formatFactureAmountTtc(facture.totalHt)}
          />
          <TotalRow label="TVA" value={formatFactureAmountTtc(facture.tva)} />
          <TotalRow
            label="Total TTC"
            value={formatFactureAmountTtc(facture.amountTtc)}
          />
          <TotalRow
            label="Déjà payé"
            value={formatFactureAmountTtc(facture.alreadyPaid)}
          />
          <TotalRow
            label="Reste à payer"
            value={formatFactureAmountTtc(facture.remainingToPay)}
            strong
            last
          />
        </section>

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

      <FixedPrimaryAction facture={facture} />
    </div>
  );
}

function EmptyStateNav({ onClose }: { onClose: () => void }) {
  const handleBack = useFicheBack(onClose);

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
        style={{
          display: "flex",
          alignItems: "center",
          height: NAV_H,
          padding: "0 8px",
        }}
      >
        <button
          type="button"
          aria-label="Retour"
          onPointerUp={handleBack}
          onClick={handleBack}
          style={BACK_BTN}
        >
          <ChevronLeft size={17} strokeWidth={2} aria-hidden />
          Factures
        </button>
      </div>
    </header>
  );
}

export default FactureFiche;