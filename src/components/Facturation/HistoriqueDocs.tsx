import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, Search } from "lucide-react";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  formatDevisAmountTtc,
  getAllDevis,
  getDevisDetail,
  type Devis,
} from "../../store/devis";
import {
  FACTURE_STATUS_COLOR,
  FACTURE_STATUS_LABEL,
  formatFactureAmountTtc,
  getAllFactures,
  getFactureDetail,
  type Facture,
} from "../../store/factures";

const APPLE_SPRING = {
  type: "spring" as const,
  stiffness: 400,
  damping: 35,
  mass: 0.85,
};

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
    .replace(/é/g, "é")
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

function devisSortDate(devis: Devis): Date {
  const detail = getDevisDetail(devis.id);
  const parsed = parseFrenchDocDate(detail?.issuedAt ?? devis.dateShort);
  return parsed ?? new Date(0);
}

function factureSortDate(facture: Facture): Date {
  const detail = getFactureDetail(facture.id);
  const parsed = parseFrenchDocDate(
    detail?.issuedAt ?? facture.dateLine.replace(/^payée le\s+/i, ""),
  );
  return parsed ?? new Date(0);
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
  amountLabel: string;
  statusLabel: string;
  statusColor: string;
  sortDate: Date;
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

.hist-docs__inline-nav {
  position: absolute;
  top: calc(env(safe-area-inset-top, 0px) + 6px);
  right: 60px;
  left: 60px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 44px;
  pointer-events: none;
}

.hist-docs__inline-title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1;
  color: #000;
  text-align: center;
}

.hist-docs__toolbar {
  flex: none;
  padding: calc(env(safe-area-inset-top, 0px) + 6px + 44px + 8px) 16px 0;
  box-sizing: border-box;
}

.hist-docs__segmented {
  position: relative;
  display: flex;
  gap: 0;
  height: 32px;
  margin-bottom: 12px;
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
  top: 2px;
  bottom: 2px;
  border-radius: 7px;
  background: #fff;
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.12),
    0 0.5px 1px rgba(0, 0, 0, 0.08);
  pointer-events: none;
}

.hist-docs__search {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(118, 118, 128, 0.12);
  box-sizing: border-box;
}

.hist-docs__search input {
  flex: 1;
  border: none;
  background: transparent;
  font-size: 17px;
  outline: none;
  min-width: 0;
}

.hist-docs__search input::placeholder {
  color: rgba(60, 60, 67, 0.4);
}

.hist-docs__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding: 0 0 calc(env(safe-area-inset-bottom, 0px) + 24px);
}

.hist-docs__group-title {
  margin: 16px 16px 8px;
  font-size: 13px;
  font-weight: 400;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  color: #6d6d72;
}

.hist-docs__group-title:first-child {
  margin-top: 4px;
}

.hist-docs__card {
  margin: 0 16px 8px;
  border-radius: 10px;
  background: #fff;
  overflow: hidden;
}

.hist-docs__row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 52px;
  margin: 0;
  padding: 10px 12px 10px 16px;
  border: none;
  background: transparent;
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  box-sizing: border-box;
}

.hist-docs__row:active {
  background: rgba(60, 60, 67, 0.08);
}

.hist-docs__row-main {
  flex: 1;
  min-width: 0;
}

.hist-docs__row-name {
  display: block;
  font-size: 17px;
  font-weight: 400;
  line-height: 1.2;
  color: #000;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hist-docs__row-number {
  display: block;
  margin-top: 2px;
  font-size: 13px;
  line-height: 1.2;
  color: rgba(60, 60, 67, 0.6);
}

.hist-docs__row-amount {
  flex: none;
  font-size: 17px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #000;
}

.hist-docs__status {
  flex: none;
  max-width: 88px;
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.15;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #fff;
}

.hist-docs__chevron {
  flex: none;
  color: rgba(60, 60, 67, 0.3);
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

.hist-docs__panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
`;

export type HistoriqueDocsProps = {
  listTick: number;
  onOpenDevis: (id: string) => void;
  onOpenFacture: (id: string) => void;
};

export function HistoriqueDocs({
  listTick,
  onOpenDevis,
  onOpenFacture,
}: HistoriqueDocsProps) {
  const [segment, setSegment] = useState<"devis" | "factures">("devis");
  const [query, setQuery] = useState("");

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
        amountLabel: formatDevisAmountTtc(d.amountTtc),
        statusLabel: DEVIS_STATUS_LABEL[d.status],
        statusColor: DEVIS_STATUS_COLOR[d.status],
        sortDate: devisSortDate(d),
      }));
    return groupByMonth(rows);
  }, [listTick, query]);

  const factureSections = useMemo((): MonthSection[] => {
    void listTick;
    const rows: HistoryRow[] = getAllFactures()
      .filter((f) =>
        matchesQuery(query, f.clientName, f.number, f.amountTtc, formatFactureAmountTtc),
      )
      .map((f) => ({
        id: f.id,
        clientName: f.clientName,
        number: f.number,
        amountLabel: formatFactureAmountTtc(f.amountTtc),
        statusLabel: FACTURE_STATUS_LABEL[f.status],
        statusColor: FACTURE_STATUS_COLOR[f.status],
        sortDate: factureSortDate(f),
      }));
    return groupByMonth(rows);
  }, [listTick, query]);

  const activeSections = segment === "devis" ? devisSections : factureSections;
  const emptyLabel =
    segment === "devis" ? "Aucun devis" : "Aucune facture";

  const openRow = (id: string) => {
    if (segment === "devis") onOpenDevis(id);
    else onOpenFacture(id);
  };

  return (
    <>
      <style>{STYLES}</style>
      <div className="hist-docs">
        <motion.header
          className="hist-docs__inline-nav"
          aria-label="Historique"
          initial={false}
        >
          <h1 className="hist-docs__inline-title">Historique</h1>
        </motion.header>
        <div className="hist-docs__toolbar">
          <div
            className="hist-docs__segmented"
            role="tablist"
            aria-label="Type de documents"
          >
            <motion.div
              className="hist-docs__segmented-thumb"
              initial={false}
              animate={{
                left: segment === "devis" ? 2 : "calc(50% + 1px)",
                width: "calc(50% - 3px)",
              }}
              transition={APPLE_SPRING}
            />
            <button
              type="button"
              role="tab"
              aria-selected={segment === "devis"}
              className="hist-docs__segmented-btn"
              onClick={() => setSegment("devis")}
            >
              Devis
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={segment === "factures"}
              className="hist-docs__segmented-btn"
              onClick={() => setSegment("factures")}
            >
              Factures
            </button>
          </div>
          <div className="hist-docs__search">
            <Search size={18} strokeWidth={2.2} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Client, numéro ou montant"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={segment}
            className="hist-docs__panel"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={APPLE_SPRING}
          >
            <div className="hist-docs__scroll">
              {activeSections.length === 0 ? (
                <p className="hist-docs__empty">{emptyLabel}</p>
              ) : (
                activeSections.map((section) => (
                  <section key={section.key}>
                    <h2 className="hist-docs__group-title">{section.title}</h2>
                    <div className="hist-docs__card">
                      {section.items.map((item, index) => (
                        <div key={item.id}>
                          {index > 0 ? <div className="hist-docs__sep" /> : null}
                          <button
                            type="button"
                            className="hist-docs__row"
                            onClick={() => openRow(item.id)}
                          >
                            <span className="hist-docs__row-main">
                              <span className="hist-docs__row-name">
                                {item.clientName}
                              </span>
                              <span className="hist-docs__row-number">
                                {item.number}
                              </span>
                            </span>
                            <span className="hist-docs__row-amount">
                              {item.amountLabel}
                            </span>
                            <span
                              className="hist-docs__status"
                              style={{ background: item.statusColor }}
                            >
                              {item.statusLabel}
                            </span>
                            <ChevronRight
                              size={20}
                              strokeWidth={2.2}
                              className="hist-docs__chevron"
                              aria-hidden
                            />
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                ))
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </>
  );
}