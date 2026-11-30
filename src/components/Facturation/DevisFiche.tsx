import { useState, type CSSProperties } from "react";
import { Ellipsis } from "lucide-react";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  formatDevisAmountTtc,
  getDevisDetail,
  type DevisDetail,
  type DevisLine,
} from "../../store/devis";

const SHELL: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flex: 1,
  width: "100%",
  minHeight: "100%",
  height: "100%",
  background: "#f2f2f7",
  position: "relative",
  isolation: "isolate",
  boxSizing: "border-box",
};

const PAGE: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  WebkitOverflowScrolling: "touch",
  overscrollBehavior: "contain",
  background: "#f2f2f7",
  padding: "calc(env(safe-area-inset-top, 0px) + 52px) 16px calc(env(safe-area-inset-bottom, 0px) + 24px)",
  boxSizing: "border-box",
};

const CARD: CSSProperties = {
  marginBottom: 12,
  padding: 16,
  borderRadius: 12,
  background: "#fff",
};

const ROW_BTN: CSSProperties = {
  display: "block",
  width: "100%",
  margin: 0,
  padding: "14px 16px",
  border: "none",
  borderRadius: 12,
  background: "#fff",
  color: "#007aff",
  fontSize: 17,
  fontWeight: 400,
  textAlign: "center",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

function logAction(action: string, devis: DevisDetail) {
  console.log(`[DevisFiche] ${action}`, devis.number);
}

function MenuButton({
  devis,
}: {
  devis: DevisDetail;
}) {
  const [open, setOpen] = useState(false);

  return (
  <div
    style={{
      position: "fixed",
      top: "calc(env(safe-area-inset-top, 0px) + 6px)",
      right: 16,
      zIndex: 110,
    }}
  >
    <button
      type="button"
      aria-label="Plus d'options"
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 44,
        height: 44,
        margin: 0,
        padding: 0,
        border: "0.5px solid rgba(60, 60, 67, 0.12)",
        borderRadius: "50%",
        background: "rgba(255, 255, 255, 0.92)",
        color: "#000",
        cursor: "pointer",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <Ellipsis size={20} strokeWidth={2.2} aria-hidden />
    </button>
    {open ? (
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
        }}
      >
        {(
          [
            { label: "Dupliquer", danger: false },
            { label: "Télécharger le PDF", danger: false },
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
              logAction(label, devis);
              setOpen(false);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    ) : null}
  </div>
  );
}

function LineRow({ line }: { line: DevisLine }) {
  const total = line.quantity * line.unitPriceHt;
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "1fr auto",
        gap: "4px 12px",
        padding: "10px 0",
        borderBottom: "0.5px solid rgba(60, 60, 67, 0.12)",
        fontSize: 15,
        lineHeight: 1.3,
      }}
    >
      <div style={{ color: "#000" }}>{line.designation}</div>
      <div
        style={{
          color: "#8e8e93",
          fontSize: 13,
          textAlign: "right",
        }}
      >
        {line.quantity} × {formatDevisAmountTtc(line.unitPriceHt)}
      </div>
      <div />
      <div
        style={{
          color: "#000",
          fontVariantNumeric: "tabular-nums",
          fontWeight: 500,
          textAlign: "right",
        }}
      >
        {formatDevisAmountTtc(total)}
      </div>
    </div>
  );
}

type DevisFicheProps = {
  devisId: string;
};

export function DevisFiche({ devisId }: DevisFicheProps) {
  const devis = getDevisDetail(devisId);
  if (!devis) {
    return (
      <div style={SHELL}>
        <div style={PAGE}>
          <p style={{ padding: 24, color: "#8e8e93", textAlign: "center" }}>
            Devis introuvable
          </p>
        </div>
      </div>
    );
  }

  const statusColor = DEVIS_STATUS_COLOR[devis.status];
  const statusLabel = DEVIS_STATUS_LABEL[devis.status];

  return (
    <div style={SHELL}>
      <MenuButton devis={devis} />
      <div style={PAGE}>
        <section style={{ ...CARD, marginBottom: 12 }}>
          <p
            style={{
              margin: "0 0 4px",
              color: "#8e8e93",
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            {devis.number}
          </p>
          <h1
            style={{
              margin: "0 0 8px",
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: -0.02,
              lineHeight: 1.15,
            }}
          >
            {devis.clientName}
          </h1>
          <p
            style={{
              margin: "0 0 12px",
              fontSize: 34,
              fontWeight: 700,
              fontVariantNumeric: "tabular-nums",
              letterSpacing: -0.02,
            }}
          >
            {formatDevisAmountTtc(devis.amountTtc)}
          </p>
          <span
            style={{
              display: "inline-block",
              padding: "4px 10px",
              borderRadius: 999,
              background: `${statusColor}22`,
              color: statusColor,
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {statusLabel}
          </span>
        </section>

        <section style={CARD}>
          <h2
            style={{
              margin: "0 0 12px",
              fontSize: 13,
              fontWeight: 600,
              color: "#8e8e93",
              textTransform: "uppercase",
              letterSpacing: 0.04,
            }}
          >
            Informations
          </h2>
          <InfoRow label="Objet" value={devis.subject} />
          <InfoRow
            label="Chantier lié"
            value={devis.chantierName ?? "Aucun"}
          />
          <InfoRow label="Date d'émission" value={devis.issuedAt} />
          <InfoRow label="Validité" value={devis.validUntil} />
        </section>

        <section style={CARD}>
          <h2
            style={{
              margin: "0 0 8px",
              fontSize: 13,
              fontWeight: 600,
              color: "#8e8e93",
              textTransform: "uppercase",
              letterSpacing: 0.04,
            }}
          >
            Lignes
          </h2>
          {devis.lines.map((line, i) => (
            <LineRow key={`${line.designation}-${i}`} line={line} />
          ))}
          <TotalsRow
            label="Total HT"
            value={formatDevisAmountTtc(devis.totalHt)}
          />
          <TotalsRow
            label="TVA"
            value={formatDevisAmountTtc(devis.tva)}
          />
          <TotalsRow
            label="Total TTC"
            value={formatDevisAmountTtc(devis.amountTtc)}
            strong
          />
        </section>

        {devis.status === "en_attente" ? (
          <section style={{ marginBottom: 12 }}>
            <button
              type="button"
              style={{
                ...ROW_BTN,
                marginBottom: 8,
                background: "#007aff",
                color: "#fff",
                fontWeight: 600,
              }}
              onClick={() => logAction("Faire signer sur place", devis)}
            >
              Faire signer sur place
            </button>
            <button
              type="button"
              style={{ ...ROW_BTN, marginBottom: 8 }}
              onClick={() => logAction("Renvoyer", devis)}
            >
              Renvoyer
            </button>
            <button
              type="button"
              style={ROW_BTN}
              onClick={() => logAction("Modifier", devis)}
            >
              Modifier
            </button>
          </section>
        ) : null}

        {devis.status === "signe" ? (
          <section style={{ marginBottom: 12 }}>
            <button
              type="button"
              style={{
                ...ROW_BTN,
                marginBottom: 8,
                background: "#007aff",
                color: "#fff",
                fontWeight: 600,
              }}
              onClick={() => logAction("Créer la facture", devis)}
            >
              Créer la facture
            </button>
            <button
              type="button"
              style={ROW_BTN}
              onClick={() => logAction("Facture d'acompte", devis)}
            >
              Facture d&apos;acompte
            </button>
          </section>
        ) : null}

        <section style={CARD}>
          <h2
            style={{
              margin: "0 0 12px",
              fontSize: 13,
              fontWeight: 600,
              color: "#8e8e93",
              textTransform: "uppercase",
              letterSpacing: 0.04,
            }}
          >
            Historique
          </h2>
          {devis.history.map((h) => (
            <div
              key={`${h.kind}-${h.date}`}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                padding: "8px 0",
                borderBottom: "0.5px solid rgba(60, 60, 67, 0.08)",
                fontSize: 15,
              }}
            >
              <span style={{ color: "#000" }}>{h.label}</span>
              <span style={{ color: "#8e8e93", textAlign: "right" }}>
                {h.date}
              </span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        gap: 12,
        padding: "10px 0",
        borderBottom: "0.5px solid rgba(60, 60, 67, 0.08)",
        fontSize: 15,
      }}
    >
      <span style={{ color: "#8e8e93", flexShrink: 0 }}>{label}</span>
      <span style={{ color: "#000", textAlign: "right" }}>{value}</span>
    </div>
  );
}

function TotalsRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        padding: strong ? "12px 0 4px" : "8px 0",
        fontSize: strong ? 17 : 15,
        fontWeight: strong ? 700 : 500,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <span style={{ color: strong ? "#000" : "#8e8e93" }}>{label}</span>
      <span style={{ color: "#000" }}>{value}</span>
    </div>
  );
}

export default DevisFiche;