import { type CSSProperties } from "react";
import { motion } from "motion/react";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  devisBySection,
  formatDevisAmountTtc,
  type Devis,
} from "../../store/devis";

const LIST_ROOT: CSSProperties = {
  paddingBottom: 120,
};

const SECTION_TITLE: CSSProperties = {
  margin: 0,
  padding: "0 20px 10px",
  color: "#000",
  fontSize: 20,
  fontWeight: 700,
  lineHeight: 1.2,
  letterSpacing: -0.02,
};

const SECTION_TITLE_FIRST: CSSProperties = {
  ...SECTION_TITLE,
  marginTop: 20,
  paddingTop: 4,
};

const SECTION_TITLE_NEXT: CSSProperties = {
  ...SECTION_TITLE,
  marginTop: 36,
};

const LIST: CSSProperties = {
  margin: 0,
  padding: 0,
  listStyle: "none",
};

const ROW: CSSProperties = {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: 12,
  boxSizing: "border-box",
  height: 68,
  padding: "12px 20px",
  listStyle: "none",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

const SEPARATOR: CSSProperties = {
  position: "absolute",
  right: 20,
  bottom: 0,
  left: 72,
  height: 0.5,
  background: "#e5e5ea",
};

const AVATAR: CSSProperties = {
  display: "flex",
  flexShrink: 0,
  alignItems: "center",
  justifyContent: "center",
  width: 40,
  height: 40,
  borderRadius: "50%",
  color: "#fff",
  fontSize: 15,
  fontWeight: 600,
};

const COL: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: 2,
};

const LINE: CSSProperties = {
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: 12,
  minWidth: 0,
};

const NAME: CSSProperties = {
  margin: 0,
  overflow: "hidden",
  color: "#000",
  fontSize: 17,
  fontWeight: 600,
  lineHeight: 1.2,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const AMOUNT: CSSProperties = {
  flexShrink: 0,
  color: "#000",
  fontSize: 17,
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  lineHeight: 1.2,
};

const SUBJECT: CSSProperties = {
  margin: 0,
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  color: "#8e8e93",
  fontSize: 15,
  fontWeight: 400,
  lineHeight: 1.2,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const DATE: CSSProperties = {
  flexShrink: 0,
  color: "#8e8e93",
  fontSize: 15,
  fontWeight: 400,
  lineHeight: 1.2,
};

function DevisRow({ devis }: { devis: Devis }) {
  const statusColor = DEVIS_STATUS_COLOR[devis.status];
  const statusLabel = DEVIS_STATUS_LABEL[devis.status];
  const amount = formatDevisAmountTtc(devis.amountTtc);

  return (
    <motion.li
      style={ROW}
      whileTap={{ scale: 0.98 }}
      transition={{ type: "spring", stiffness: 500, damping: 35 }}
      role="button"
      tabIndex={0}
      aria-label={`${devis.clientName}, ${amount}, ${statusLabel}`}
    >
      <div style={{ ...AVATAR, background: statusColor }} aria-hidden>
        {devis.initials}
      </div>
      <div style={COL}>
        <div style={LINE}>
          <p style={NAME}>{devis.clientName}</p>
          <span style={AMOUNT}>{amount}</span>
        </div>
        <div style={LINE}>
          <p style={SUBJECT}>{devis.subject}</p>
          <span style={DATE}>{devis.dateShort}</span>
        </div>
      </div>
      <div style={SEPARATOR} aria-hidden />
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
      <h3 style={first ? SECTION_TITLE_FIRST : SECTION_TITLE_NEXT}>{title}</h3>
      <ul style={LIST}>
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
    <div style={LIST_ROOT}>
      <DevisSection title="Récents" items={recents} first />
      <DevisSection title="Plus anciens" items={older} />
    </div>
  );
}