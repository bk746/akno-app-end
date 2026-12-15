import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  MOTION_FADE,
  MOTION_SPRING_STANDARD,
  motionTransitionStandard,
} from "../../lib/motion";
import { ChevronRight, Search } from "lucide-react";
import { hapticTap } from "../ClientFiche/haptics";
import { FacturationSheetEmpty } from "./FacturationSheetEmpty";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  formatDevisAmountTtc,
  getDevisCurrency,
  getAllDevis,
  isDevisUnread,
  type Devis,
} from "../../store/devis";
import {
  FACTURE_AVOIR_STATUS_COLOR,
  FACTURE_AVOIR_STATUS_LABEL,
  FACTURE_STATUS_COLOR,
  FACTURE_STATUS_LABEL,
  formatFactureAmountTtc,
  getFactureCurrency,
  getAllFactures,
  type Facture,
} from "../../store/factures";

const COLLAPSE_PX = 96;
const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
const NAV_H = 44;
const PUSH_BACK_GUTTER = 60;

const MONTH_INDEX: Record<string, number> = {
  janv: 0,
  jan: 0,
  janvier: 0,
  "févr": 1,
  fev: 1,
  fév: 1,
  février: 1,
  mars: 2,
  mar: 2,
  avr: 3,
  avril: 3,
  mai: 4,
  juin: 5,
  juil: 6,
  juillet: 6,
  août: 7,
  aout: 7,
  sept: 8,
  septembre: 8,
  oct: 9,
  octobre: 9,
  nov: 10,
  novembre: 10,
  déc: 11,
  dec: 11,
  décembre: 11,
  decembre: 11,
};

const MONTH_LABELS_FR = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
] as const;

function normalizeMonthToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\./g, "")
    .trim();
}

function parseFrenchDocDate(source: string): Date | null {
  const cleaned = source
    .trim()
    .replace(/^payée le\s+/i, "")
    .replace(/\.$/, "");
  const m = cleaned.match(
    /^(\d{1,2})\s+([a-zàâéèêëîïôùûüç.]+)\s*(\d{4})?$/i,
  );
  if (!m) return null;
  const day = Number.parseInt(m[1]!, 10);
  const monthKey = normalizeMonthToken(m[2]!);
  const month = MONTH_INDEX[monthKey];
  if (month === undefined) return null;
  const year = m[3] ? Number.parseInt(m[3], 10) : new Date().getFullYear();
  const date = new Date(year, month, day);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function monthGroupKey(date: Date): { key: string; title: string; sort: number } {
  const y = date.getFullYear();
  const m = date.getMonth();
  return {
    key: `${y}-${m}`,
    title: `${MONTH_LABELS_FR[m]} ${y}`,
    sort: y * 12 + m,
  };
}

function emissionDateFromLabel(dateLabel: string): Date {
  return parseFrenchDocDate(dateLabel) ?? new Date(0);
}

function factureDateLabel(facture: Facture): string {
  return facture.dateLine.replace(/^payée le\s+/i, "").trim();
}

function matchesQuery(
  query: string,
  clientName: string,
  number: string,
  amount: number,
  formatter: (n: number) => string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const amountStr = formatter(amount).toLowerCase();
  const compactAmount = amountStr.replace(/\s/g, "");
  const compactQ = q.replace(/\s/g, "");
  return (
    clientName.toLowerCase().includes(q) ||
    number.toLowerCase().includes(q) ||
    amountStr.includes(q) ||
    compactAmount.includes(compactQ) ||
    String(amount).includes(q)
  );
}

type HistoryRow = {
  id: string;
  clientName: string;
  number: string;
  dateLabel: string;
  amountLabel: string;
  statusLabel: string;
  statusColor: string;
  sortDate: Date;
  showUnreadDot: boolean;
};

type MonthSection = {
  key: string;
  title: string;
  sort: number;
  items: HistoryRow[];
};

function groupByMonth(rows: HistoryRow[]): MonthSection[] {
  const map = new Map<string, MonthSection>();
  for (const row of rows) {
    const { key, title, sort } = monthGroupKey(row.sortDate);
    let section = map.get(key);
    if (!section) {
      section = { key, title, sort, items: [] };
      map.set(key, section);
    }
    section.items.push(row);
  }
  for (const section of map.values()) {
    section.items.sort((a, b) => b.sortDate.getTime() - a.sortDate.getTime());
  }
  return [...map.values()].sort((a, b) => b.sort - a.sort);
}

const STYLES = `
.hist-docs {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  background: #f2f2f7;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  -webkit-tap-highlight-color: transparent;
}

.hist-docs__compact-nav {
  position: absolute;
  inset-inline: 0;
  top: 0;
  z-index: 4;
  padding-top: ${NAV_TOP};
  pointer-events: none;
}

.hist-docs__compact-nav-inner {
  display: flex;
  align-items: center;
  height: ${NAV_H}px;
  padding: 0 8px;
  box-sizing: border-box;
}

.hist-docs__compact-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: ${NAV_H}px;
  color: #000;
}

.hist-docs__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding: calc(${NAV_TOP} + ${NAV_H}px + 2px) 0
    calc(env(safe-area-inset-bottom, 0px) + 24px);
}

.hist-docs__large-title {
  margin: 2px 20px 8px;
  padding: 0;
  font-size: 34px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.1;
  color: #000;
  transform-origin: left top;
}

.hist-docs__search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  margin: 0 16px 12px;
  padding: 0 10px;
  border-radius: 10px;
  background: rgba(118, 118, 128, 0.12);
  box-sizing: border-box;
}

.hist-docs__search-icon {
  flex: none;
  color: #8e8e93;
}

.hist-docs__search input {
  flex: 1;
  border: none;
  background: transparent;
  font-size: 17px;
  outline: none;
  min-width: 0;
  color: #000;
}

.hist-docs__search input::placeholder {
  color: rgba(60, 60, 67, 0.4);
}

.hist-docs__segmented {
  position: relative;
  display: flex;
  gap: 0;
  height: 32px;
  margin: 0 16px 24px;
  padding: 2px;
  box-sizing: border-box;
  border-radius: 9px;
  background: rgba(118, 118, 128, 0.12);
}

.hist-docs__segmented-btn {
  position: relative;
  z-index: 1;
  flex: 1;
  margin: 0;
  padding: 0 8px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: #000;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.hist-docs__segmented-thumb {
  position: absolute;
  z-index: 0;
  left: 2px;
  top: 2px;
  bottom: 2px;
  width: calc(50% - 3px);
  border-radius: 7px;
  background: #fff;
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.12),
    0 0.5px 1px rgba(0, 0, 0, 0.08);
  pointer-events: none;
}

.hist-docs__group-title {
  margin: 8px 16px 6px;
  padding: 0;
  font-size: 13px;
  font-weight: 400;
  text-transform: uppercase;
  letter-spacing: 0.01em;
  line-height: 1.2;
  color: #6d6d72;
}

.hist-docs__card {
  margin: 0 16px 8px;
  border-radius: 10px;
  background: #fff;
  overflow: hidden;
}

.hist-docs__list-layer .hist-docs__group-title:first-child {
  margin-top: 0;
}

.hist-docs__list-layer[hidden] {
  display: none !important;
}

.hist-docs__unread-dot {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #007aff;
}

.hist-docs__row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 60px;
  margin: 0;
  padding: 12px 12px 12px 16px;
  border: none;
  background: transparent;
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  box-sizing: border-box;
}

.hist-docs__row:active {
  background: #d1d1d6;
}

.hist-docs__row-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.hist-docs__row-line1,
.hist-docs__row-line2 {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.hist-docs__row-name {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 17px;
  font-weight: 400;
  line-height: 1.2;
  color: #000;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hist-docs__row-amount {
  flex: none;
  font-size: 17px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  color: #000;
  white-space: nowrap;
}

.hist-docs__row-meta {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 400;
  line-height: 1.2;
  color: #8e8e93;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hist-docs__row-status {
  flex: none;
  font-size: 15px;
  font-weight: 400;
  line-height: 1.2;
  white-space: nowrap;
}

.hist-docs__chevron {
  flex: none;
  width: 13px;
  height: 13px;
  color: #c4c4c6;
}

.hist-docs__sep {
  height: 0.5px;
  margin-left: 16px;
  background: rgba(60, 60, 67, 0.29);
}

.hist-docs__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 40vh;
  margin: 0;
  padding: 24px;
  font-size: 17px;
  font-weight: 400;
  color: #8e8e93;
  text-align: center;
}

`;

const HistoriqueDocRow = memo(function HistoriqueDocRow({
  item,
  onOpen,
}: {
  item: HistoryRow;
  onOpen: (id: string) => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const handleOpen = useCallback(() => {
    onOpen(item.id);
  }, [item.id, onOpen]);

  return (
    <button type="button" className="hist-docs__row" onClick={handleOpen}>
      <motion.span
        className="hist-docs__unread-dot"
        aria-label="Nouveau"
        initial={false}
        animate={{
          opacity: item.showUnreadDot ? 1 : 0,
          width: item.showUnreadDot ? 10 : 0,
        }}
        transition={reduceMotion ? MOTION_FADE : { duration: 0.22 }}
        style={{
          flexShrink: 0,
          overflow: "hidden",
          display: "block",
          pointerEvents: "none",
        }}
      />
      <span className="hist-docs__row-body">
        <span className="hist-docs__row-line1">
          <span className="hist-docs__row-name">{item.clientName}</span>
          <span className="hist-docs__row-amount">{item.amountLabel}</span>
        </span>
        <span className="hist-docs__row-line2">
          <span className="hist-docs__row-meta">
            {item.number} · {item.dateLabel}
          </span>
          <span
            className="hist-docs__row-status"
            style={{ color: item.statusColor }}
          >
            {item.statusLabel}
          </span>
        </span>
      </span>
      <ChevronRight
        size={13}
        strokeWidth={2.4}
        className="hist-docs__chevron"
        aria-hidden
      />
    </button>
  );
});

const MonthList = memo(function MonthList({
  sections,
  emptyLabel,
  onOpen,
}: {
  sections: MonthSection[];
  emptyLabel: string;
  onOpen: (id: string) => void;
}) {
  if (sections.length === 0) {
  const help =
    emptyLabel.toLowerCase().includes("devis")
      ? "Tes devis archivés s'afficheront ici une fois créés."
      : "Tes factures archivées s'afficheront ici une fois émises.";
    return (
      <FacturationSheetEmpty
        title={emptyLabel}
        help={help}
        compact
      />
    );
  }
  return (
    <>
      {sections.map((section) => (
        <section key={section.key}>
          <h2 className="hist-docs__group-title">{section.title}</h2>
          <div className="hist-docs__card">
            {section.items.map((item, index) => (
              <div key={item.id}>
                {index > 0 ? <div className="hist-docs__sep" /> : null}
                <HistoriqueDocRow item={item} onOpen={onOpen} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
});

export type HistoriqueDocsProps = {
  listTick: number;
  segment: "devis" | "factures";
  onSegmentChange: (segment: "devis" | "factures") => void;
  onOpenDevis: (id: string) => void;
  onOpenFacture: (id: string) => void;
};

export function HistoriqueDocs({
  listTick,
  segment,
  onSegmentChange,
  onOpenDevis,
  onOpenFacture,
}: HistoriqueDocsProps) {
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(queryInput), 150);
    return () => window.clearTimeout(t);
  }, [queryInput]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [showCompactTitle, setShowCompactTitle] = useState(false);
  const reduceMotion = useReducedMotion() ?? false;
  const navTitleTransition = motionTransitionStandard(reduceMotion);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const top = el.scrollTop;
      const p = Math.min(1, Math.max(0, top / COLLAPSE_PX));
      setScrollProgress(p);
      setShowCompactTitle(top >= COLLAPSE_PX);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    setScrollProgress(0);
    setShowCompactTitle(false);
  }, [segment]);

  const devisSections = useMemo((): MonthSection[] => {
    void listTick;
    const rows: HistoryRow[] = getAllDevis()
      .filter((d) =>
        matchesQuery(query, d.clientName, d.number, d.amountTtc, formatDevisAmountTtc),
      )
      .map((d) => ({
        id: d.id,
        clientName: d.clientName,
        number: d.number,
        dateLabel: d.dateShort,
        amountLabel: formatDevisAmountTtc(d.amountTtc, getDevisCurrency(d.id)),
        statusLabel: DEVIS_STATUS_LABEL[d.status],
        statusColor: DEVIS_STATUS_COLOR[d.status],
        sortDate: emissionDateFromLabel(d.dateShort),
        showUnreadDot: isDevisUnread(d.id),
      }));
    return groupByMonth(rows);
  }, [listTick, query]);

  const factureSections = useMemo((): MonthSection[] => {
    void listTick;
    const rows: HistoryRow[] = getAllFactures()
      .filter((f) =>
        matchesQuery(query, f.clientName, f.number, f.amountTtc, formatFactureAmountTtc),
      )
      .map((f) => {
        const isAvoir = f.factureType === "avoir";
        return {
          id: f.id,
          clientName: f.clientName,
          number: f.number,
          dateLabel: factureDateLabel(f),
          amountLabel: formatFactureAmountTtc(f.amountTtc, getFactureCurrency(f.id)),
          statusLabel: isAvoir
            ? FACTURE_AVOIR_STATUS_LABEL
            : FACTURE_STATUS_LABEL[f.status],
          statusColor: isAvoir
            ? FACTURE_AVOIR_STATUS_COLOR
            : FACTURE_STATUS_COLOR[f.status],
          sortDate: emissionDateFromLabel(factureDateLabel(f)),
          showUnreadDot: false,
        };
      });
    return groupByMonth(rows);
  }, [listTick, query]);

  const openDevisRow = useCallback(
    (id: string) => {
      void hapticTap("light");
      onOpenDevis(id);
    },
    [onOpenDevis],
  );

  const openFactureRow = useCallback(
    (id: string) => {
      void hapticTap("light");
      onOpenFacture(id);
    },
    [onOpenFacture],
  );

  return (
    <>
      <style>{STYLES}</style>
      <div className="hist-docs">
        <header
          className="hist-docs__compact-nav"
          aria-hidden={!showCompactTitle}
        >
          <div className="hist-docs__compact-nav-inner">
            <span style={{ width: PUSH_BACK_GUTTER, flexShrink: 0 }} aria-hidden />
            <motion.h1
              className="hist-docs__compact-title"
              initial={false}
              animate={{ opacity: showCompactTitle ? 1 : 0 }}
              transition={
                showCompactTitle
                  ? navTitleTransition
                  : { duration: 0, opacity: { duration: 0 } }
              }
            >
              Historique
            </motion.h1>
            <span style={{ width: PUSH_BACK_GUTTER, flexShrink: 0 }} aria-hidden />
          </div>
        </header>

        <div ref={scrollRef} className="hist-docs__scroll">
          <h1
            className="hist-docs__large-title"
            style={{
              opacity: 1 - scrollProgress,
              transform: `scale(${1 - scrollProgress * 0.06})`,
            }}
          >
            Historique
          </h1>

          <div className="hist-docs__search">
            <Search
              size={17}
              strokeWidth={2.2}
              className="hist-docs__search-icon"
              aria-hidden
            />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Client, numéro ou montant"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div
            className="hist-docs__segmented"
            role="tablist"
            aria-label="Type de documents"
          >
            <motion.div
              className="hist-docs__segmented-thumb"
              initial={false}
              animate={{
                x: segment === "devis" ? 0 : "calc(100% + 1px)",
              }}
              transition={
                reduceMotion ? MOTION_FADE : MOTION_SPRING_STANDARD
              }
            />
            <button
              type="button"
              role="tab"
              aria-selected={segment === "devis"}
              className="hist-docs__segmented-btn"
              onClick={() => onSegmentChange("devis")}
            >
              Devis
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={segment === "factures"}
              className="hist-docs__segmented-btn"
              onClick={() => onSegmentChange("factures")}
            >
              Factures
            </button>
          </div>

          <div
            className="hist-docs__list-layer"
            hidden={segment !== "devis"}
            aria-hidden={segment !== "devis"}
          >
            <MonthList
              sections={devisSections}
              emptyLabel="Aucun devis"
              onOpen={openDevisRow}
            />
          </div>
          <div
            className="hist-docs__list-layer"
            hidden={segment !== "factures"}
            aria-hidden={segment !== "factures"}
          >
            <MonthList
              sections={factureSections}
              emptyLabel="Aucune facture"
              onOpen={openFactureRow}
            />
          </div>
        </div>
      </div>
    </>
  );
}