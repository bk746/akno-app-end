import { useMemo, useState, type CSSProperties } from "react";
import { PushPage } from "../PushPage/PushPage";
import { DevisFiche } from "./DevisFiche";
import {
  DEMO_DEVIS,
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  formatDevisAmountTtc,
  type Devis,
} from "../../store/devis";

function devisRecencyRank(devis: Devis): number {
  const match = devis.number.match(/(\d+)\s*$/);
  return match ? Number.parseInt(match[1]!, 10) : 0;
}

function sortNewestFirst(items: readonly Devis[]): Devis[] {
  return [...items].sort(
    (a, b) => devisRecencyRank(b) - devisRecencyRank(a),
  );
}

const LIST_ROOT: CSSProperties = {
  paddingBottom: 120,
  background: "#fff",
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

function DevisRow({
  devis,
  onOpen,
}: {
  devis: Devis;
  onOpen: (id: string) => void;
}) {
  const statusColor = DEVIS_STATUS_COLOR[devis.status];
  const statusLabel = DEVIS_STATUS_LABEL[devis.status];
  const amount = formatDevisAmountTtc(devis.amountTtc);

  return (
    <li
      className="facturation-devis-row"
      style={ROW}
      role="button"
      tabIndex={0}
      aria-label={`${devis.clientName}, ${amount}, ${statusLabel}`}
      onClick={() => onOpen(devis.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(devis.id);
        }
      }}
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
    </li>
  );
}

function DevisSection({
  title,
  items,
  first,
  onOpen,
}: {
  title: string;
  items: Devis[];
  first?: boolean;
  onOpen: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <>
      <h3 style={first ? SECTION_TITLE_FIRST : SECTION_TITLE_NEXT}>{title}</h3>
      <ul style={LIST}>
        {items.map((devis) => (
          <DevisRow key={devis.id} devis={devis} onOpen={onOpen} />
        ))}
      </ul>
    </>
  );
}

export function DevisList() {
  const [ficheOpen, setFicheOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const openFiche = (id: string) => {
    setSelectedId(id);
    setFicheOpen(true);
  };

  const closeFiche = () => {
    setFicheOpen(false);
    setSelectedId(null);
  };

  const aValider = useMemo(
    () =>
      sortNewestFirst(
        DEMO_DEVIS.filter((d) => d.status === "en_attente"),
      ),
    [],
  );
  const autres = useMemo(
    () =>
      sortNewestFirst(
        DEMO_DEVIS.filter((d) => d.status !== "en_attente"),
      ),
    [],
  );

  const showAValider = aValider.length > 0;
  const showRecents = autres.length > 0;

  return (
    <>
      <div className="facturation-devis-list" style={LIST_ROOT}>
        {showAValider ? (
          <DevisSection
            title={`À valider (${aValider.length})`}
            items={aValider}
            first
            onOpen={openFiche}
          />
        ) : null}
        {showRecents ? (
          <DevisSection
            title="Récents"
            items={autres}
            first={!showAValider}
            onOpen={openFiche}
          />
        ) : null}
      </div>
      <PushPage
        open={ficheOpen}
        onClose={closeFiche}
        title=""
        transparentHeader
      >
        {selectedId ? <DevisFiche devisId={selectedId} /> : null}
      </PushPage>
    </>
  );
}