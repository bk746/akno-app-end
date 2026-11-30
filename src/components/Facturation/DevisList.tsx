import { type CSSProperties } from "react";
import { motion } from "motion/react";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  devisBySection,
  formatDevisAmountTtc,
  type Devis,
} from "../../store/devis";

const ROW_STYLE: CSSProperties = {
  listStyle: "none",
  cursor: "pointer",
  alignItems: "flex-start",
  height: "auto",
  minHeight: 72,
  paddingTop: 11,
  paddingBottom: 11,
  WebkitTapHighlightColor: "transparent",
};

const AMOUNT_STYLE: CSSProperties = {
  color: "#000",
  fontSize: 17,
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  lineHeight: 1.2,
};

const BADGE_STYLE: CSSProperties = {
  fontSize: 12,
  fontWeight: 500,
  lineHeight: 1.2,
};

const SIDE_COL: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: 2,
};

function DevisRow({ devis }: { devis: Devis }) {
  const statusColor = DEVIS_STATUS_COLOR[devis.status];
  const statusLabel = DEVIS_STATUS_LABEL[devis.status];
  const amount = formatDevisAmountTtc(devis.amountTtc);
  const subtitle = `${devis.number} · ${devis.subject}`;

  return (
    <motion.li
      className="recall-row"
      style={ROW_STYLE}
      whileTap={{ scale: 0.98 }}
      transition={{ type: "spring", stiffness: 500, damping: 35 }}
      role="button"
      tabIndex={0}
      aria-label={`${devis.clientName}, ${amount}, ${statusLabel}`}
    >
      <div className="recall-avatar" aria-hidden>
        {devis.initials}
      </div>
      <div className="recall-body">
        <p className="recall-name recall-name--treated">{devis.clientName}</p>
        <p className="recall-motif">{subtitle}</p>
      </div>
      <div className="recall-side" style={SIDE_COL}>
        <span style={AMOUNT_STYLE}>{amount}</span>
        <span style={{ ...BADGE_STYLE, color: statusColor }}>{statusLabel}</span>
        <span className="recall-time">{devis.dateShort}</span>
      </div>
    </motion.li>
  );
}

function DevisSection({
  title,
  items,
  first,
}: {
  title: string;
  items: Devis[];
  first?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <>
      <h3
        className="recall-section-title"
        style={first ? { marginTop: 0 } : undefined}
      >
        {title}
      </h3>
      <ul className="recall-list">
        {items.map((devis) => (
          <DevisRow key={devis.id} devis={devis} />
        ))}
      </ul>
    </>
  );
}

export function DevisList() {
  const recents = devisBySection("recent");
  const older = devisBySection("older");

  return (
    <>
      <DevisSection title="Récents" items={recents} first />
      <DevisSection title="Plus anciens" items={older} />
    </>
  );
}