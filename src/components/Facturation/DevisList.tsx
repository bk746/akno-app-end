import {
  useMemo,
  useRef,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";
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
  pointerEvents: "auto",
  touchAction: "manipulation",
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
  const tapRef = useRef<{
    x: number;
    y: number;
    t: number;
    pointerId: number;
    cancelled: boolean;
  } | null>(null);
  const openedFromPointerRef = useRef(false);

  const stopForSheet = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
  };

  const onPointerDownCapture = (e: PointerEvent<HTMLButtonElement>) => {
    stopForSheet(e);
    tapRef.current = {
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
      pointerId: e.pointerId,
      cancelled: false,
    };
  };

  const onPointerMoveCapture = (e: PointerEvent<HTMLButtonElement>) => {
    stopForSheet(e);
  };

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    stopForSheet(e);
    const start = tapRef.current;
    if (!start || start.cancelled || e.pointerId !== start.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) >= TAP_SLOP_PX) {
      start.cancelled = true;
    }
  };

  const tryOpenFromPointer = (e: PointerEvent<HTMLButtonElement>) => {
    const start = tapRef.current;
    tapRef.current = null;
    if (!start || e.pointerId !== start.pointerId) return;
    if (start.cancelled) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const dt = performance.now() - start.t;
    if (Math.hypot(dx, dy) < TAP_SLOP_PX && dt < TAP_MAX_MS) {
      e.preventDefault();
      openedFromPointerRef.current = true;
      onOpen(devis.id);
    }
  };

  const onPointerUpCapture = (e: PointerEvent<HTMLButtonElement>) => {
    stopForSheet(e);
    tryOpenFromPointer(e);
  };

  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    stopForSheet(e);
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    stopForSheet(e);
  };

  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    stopForSheet(e);
    e.preventDefault();
    if (openedFromPointerRef.current) {
      openedFromPointerRef.current = false;
      return;
    }
    onOpen(devis.id);
  };

  return (
    <li style={{ margin: 0, padding: 0, listStyle: "none" }}>
      <button
        type="button"
        className="facturation-devis-row"
        style={ROW}
        aria-label={`${devis.clientName}, ${amount}, ${statusLabel}`}
        onPointerDownCapture={onPointerDownCapture}
        onPointerDown={onPointerDown}
        onPointerMoveCapture={onPointerMoveCapture}
        onPointerMove={onPointerMove}
        onPointerUpCapture={onPointerUpCapture}
        onPointerUp={onPointerUp}
        onClickCapture={stopForSheet}
        onClick={onClick}
        onPointerCancel={() => {
          tapRef.current = null;
          openedFromPointerRef.current = false;
        }}
      >
        <span style={{ ...AVATAR, background: statusColor }} aria-hidden>
          {devis.initials}
        </span>
        <span style={COL}>
          <span style={LINE}>
            <span style={NAME}>{devis.clientName}</span>
            <span style={AMOUNT}>{amount}</span>
          </span>
          <span style={LINE}>
            <span style={SUBJECT}>{devis.subject}</span>
            <span style={DATE}>{devis.dateShort}</span>
          </span>
        </span>
        <span style={SEPARATOR} aria-hidden />
      </button>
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

export type DevisListProps = {
  onOpenDevis: (id: string) => void;
};

export function DevisList({ onOpenDevis }: DevisListProps) {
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
    <div className="facturation-devis-list" style={LIST_ROOT}>
      {showAValider ? (
        <DevisSection
          title={`À valider (${aValider.length})`}
          items={aValider}
          first
          onOpen={onOpenDevis}
        />
      ) : null}
      {showRecents ? (
        <DevisSection
          title="Récents"
          items={autres}
          first={!showAValider}
          onOpen={onOpenDevis}
        />
      ) : null}
    </div>
  );
}