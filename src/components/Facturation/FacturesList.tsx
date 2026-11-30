import { useMemo, useRef, type CSSProperties, type PointerEvent } from "react";
import {
  DEMO_FACTURES,
  FACTURE_STATUS_COLOR,
  formatFactureAmountTtc,
  type Facture,
  type FactureStatus,
} from "../../store/factures";

function factureRecencyRank(facture: Facture): number {
  const match = facture.number.match(/(\d+)\s*$/);
  return match ? Number.parseInt(match[1]!, 10) : 0;
}

function sortNewestFirst(items: readonly Facture[]): Facture[] {
  return [...items].sort(
    (a, b) => factureRecencyRank(b) - factureRecencyRank(a),
  );
}

const LIST_ROOT: CSSProperties = {
  paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 120px)",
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

const TAP_SLOP_PX = 8;
const TAP_MAX_MS = 300;

const ROW: CSSProperties = {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: 12,
  boxSizing: "border-box",
  width: "100%",
  height: 68,
  margin: 0,
  padding: "12px 20px",
  border: "none",
  background: "#fff",
  textAlign: "left",
  font: "inherit",
  color: "inherit",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
  WebkitAppearance: "none",
  appearance: "none",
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

const SECTION_COLOR: Record<FactureStatus, string> = {
  en_retard: "#FF3B30",
  a_encaisser: "#FF9500",
  payee: "#34C759",
};

const OVERDUE_RED = "#FF3B30";

/** Même encombrement vertical que `.recall-title` vide (onglet Devis, titre feuille ""). */
const FACTURES_LIST_SHEET_CSS = `
.facturation-page-root:has(.facturation-factures-list) .recall-title {
  align-self: stretch;
  flex: none;
  margin: 0;
  padding: 16px 20px 8px;
  font-size: 22px;
  font-weight: 700;
  line-height: 1.2;
  color: transparent;
  -webkit-text-fill-color: transparent;
  overflow: hidden;
  white-space: nowrap;
  text-indent: 100%;
  box-sizing: border-box;
}
`;

const MONTH_INDEX: Record<string, number> = {
  janv: 0,
  jan: 0,
  "févr": 1,
  fev: 1,
  fév: 1,
  mars: 2,
  mar: 2,
  avr: 3,
  mai: 4,
  juin: 5,
  juil: 6,
  août: 7,
  aout: 7,
  sept: 8,
  oct: 9,
  nov: 10,
  déc: 11,
  dec: 11,
};

function parseFrenchShortDate(line: string): Date | null {
  const m = line
    .trim()
    .replace(/\.$/, "")
    .match(/^(\d{1,2})\s+([a-zàâéèêëîïôùûüç]+)$/i);
  if (!m) return null;
  const day = Number.parseInt(m[1]!, 10);
  const monthKey = m[2]!.toLowerCase().replace(/\./g, "");
  const month = MONTH_INDEX[monthKey];
  if (month === undefined) return null;
  const year = new Date().getFullYear();
  return new Date(year, month, day);
}

function overdueDaysFromDueLine(dueLine: string): number {
  const due = parseFrenchShortDate(dueLine);
  if (!due) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  const diffMs = today.getTime() - due.getTime();
  return Math.max(0, Math.round(diffMs / 86_400_000));
}

function rightColumnForFacture(
  facture: Facture,
): { text: string; style: CSSProperties } {
  if (facture.status === "payee") {
    const text = facture.dateLine.replace(/^payée le\s+/i, "").trim();
    return { text, style: DATE };
  }
  if (facture.status === "en_retard") {
    const days = overdueDaysFromDueLine(facture.dateLine);
    return {
      text: `+${days} j`,
      style: { ...DATE, color: OVERDUE_RED },
    };
  }
  return { text: facture.dateLine, style: DATE };
}

function FactureRow({
  facture,
  onOpen,
}: {
  facture: Facture;
  onOpen: (id: string) => void;
}) {
  const statusColor = FACTURE_STATUS_COLOR[facture.status];
  const amount = formatFactureAmountTtc(facture.amountTtc);
  const subtitle = `${facture.typeLabel} · ${facture.devisNumber}`;
  const rightCol = rightColumnForFacture(facture);
  const tapRef = useRef<{
    x: number;
    y: number;
    t: number;
    pointerId: number;
    cancelled: boolean;
  } | null>(null);

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    tapRef.current = {
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
      pointerId: e.pointerId,
      cancelled: false,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const start = tapRef.current;
    if (!start || start.cancelled || e.pointerId !== start.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) >= TAP_SLOP_PX) {
      start.cancelled = true;
    }
  };

  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const start = tapRef.current;
    tapRef.current = null;
    if (!start || e.pointerId !== start.pointerId) return;
    if (start.cancelled) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const dt = performance.now() - start.t;
    if (Math.hypot(dx, dy) < TAP_SLOP_PX && dt < TAP_MAX_MS) {
      e.stopPropagation();
      onOpen(facture.id);
    }
  };

  return (
    <li style={{ margin: 0, padding: 0, listStyle: "none" }}>
      <button
        type="button"
        className="facturation-facture-row"
        style={ROW}
        aria-label={`${facture.clientName}, ${amount}, ${subtitle}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          tapRef.current = null;
        }}
      >
        <span style={{ ...AVATAR, background: statusColor }} aria-hidden>
          {facture.initials}
        </span>
        <span style={COL}>
          <span style={LINE}>
            <span style={NAME}>{facture.clientName}</span>
            <span style={AMOUNT}>{amount}</span>
          </span>
          <span style={LINE}>
            <span style={SUBJECT}>{subtitle}</span>
            <span style={rightCol.style}>{rightCol.text}</span>
          </span>
        </span>
        <span style={SEPARATOR} aria-hidden />
      </button>
    </li>
  );
}

function FacturesSection({
  title,
  titleColor,
  items,
  first,
  onOpen,
}: {
  title: string;
  titleColor: string;
  items: Facture[];
  first?: boolean;
  onOpen: (id: string) => void;
}) {
  if (items.length === 0) return null;
  const titleStyle: CSSProperties = {
    ...(first ? SECTION_TITLE_FIRST : SECTION_TITLE_NEXT),
    color: titleColor,
  };
  return (
    <>
      <h3 style={titleStyle}>{title}</h3>
      <ul style={LIST}>
        {items.map((facture) => (
          <FactureRow key={facture.id} facture={facture} onOpen={onOpen} />
        ))}
      </ul>
    </>
  );
}

export type FacturesListProps = {
  onOpenFacture: (id: string) => void;
};

export function FacturesList({ onOpenFacture }: FacturesListProps) {
  const enRetard = useMemo(
    () =>
      sortNewestFirst(
        DEMO_FACTURES.filter((f) => f.status === "en_retard"),
      ),
    [],
  );
  const aEncaisser = useMemo(
    () =>
      sortNewestFirst(
        DEMO_FACTURES.filter((f) => f.status === "a_encaisser"),
      ),
    [],
  );
  const payees = useMemo(
    () =>
      sortNewestFirst(DEMO_FACTURES.filter((f) => f.status === "payee")),
    [],
  );

  const showRetard = enRetard.length > 0;
  const showEncaisser = aEncaisser.length > 0;
  const showPayees = payees.length > 0;
  let sectionIndex = 0;

  return (
    <div className="facturation-factures-list" style={LIST_ROOT}>
      <style>{FACTURES_LIST_SHEET_CSS}</style>
      {showRetard ? (
        <FacturesSection
          title={`En retard (${enRetard.length})`}
          titleColor={SECTION_COLOR.en_retard}
          items={enRetard}
          first={sectionIndex++ === 0}
          onOpen={onOpenFacture}
        />
      ) : null}
      {showEncaisser ? (
        <FacturesSection
          title="À encaisser"
          titleColor={SECTION_COLOR.a_encaisser}
          items={aEncaisser}
          first={sectionIndex++ === 0}
          onOpen={onOpenFacture}
        />
      ) : null}
      {showPayees ? (
        <FacturesSection
          title="Payées"
          titleColor={SECTION_COLOR.payee}
          items={payees}
          first={sectionIndex++ === 0}
          onOpen={onOpenFacture}
        />
      ) : null}
    </div>
  );
}