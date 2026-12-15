import { useEffect, useMemo, useState } from "react";
import {
  ensureFacturesLoaded,
  FACTURE_STATUS_COLOR,
  formatFactureAmountTtc,
  getFactureCurrency,
  formatFactureDisplayNumber,
  getAllFactures,
  subscribeFacturePersistErrors,
  subscribeUserFactures,
  type Facture,
  type FactureStatus,
} from "../../store/factures";
import { DocList, type DocListItem, type DocListSection } from "./DocList";
import { FacturationSheetEmpty } from "./FacturationSheetEmpty";

function factureRecencyRank(facture: Facture): number {
  const match = String(facture.number ?? "").match(/(\d+)\s*$/);
  return match ? Number.parseInt(match[1]!, 10) : 0;
}

function sortNewestFirst(items: readonly Facture[]): Facture[] {
  return [...items].sort(
    (a, b) => factureRecencyRank(b) - factureRecencyRank(a),
  );
}

const SECTION_COLOR: Record<FactureStatus, string> = {
  en_retard: "#FF3B30",
  a_encaisser: "#FF9500",
  payee: "#34C759",
};

const OVERDUE_RED = "#FF3B30";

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

function rightTextForFacture(facture: Facture): {
  text: string;
  accentColor?: string;
} {
  const dateLine = String(facture.dateLine ?? "—");
  if (facture.status === "payee") {
    return {
      text: dateLine.replace(/^payée le\s+/i, "").trim() || "—",
    };
  }
  if (facture.status === "en_retard") {
    const days = overdueDaysFromDueLine(dateLine);
    return { text: `+${days} j`, accentColor: OVERDUE_RED };
  }
  return { text: dateLine };
}

function factureToListItem(facture: Facture): DocListItem {
  const amount = formatFactureAmountTtc(facture.amountTtc, getFactureCurrency(facture.id));
  const subtitle = `${formatFactureDisplayNumber(facture.number)} · ${facture.typeLabel} · ${facture.devisNumber}`;
  const right = rightTextForFacture(facture);
  return {
    id: facture.id,
    rowClassName: "facturation-facture-row",
    avatarBackground: FACTURE_STATUS_COLOR[facture.status],
    initials: facture.initials,
    name: facture.clientName,
    amount,
    subtitle,
    rightText: right.text,
    rightAccentColor: right.accentColor,
    ariaLabel: `${facture.clientName}, ${amount}, ${subtitle}`,
  };
}

export type FacturesListProps = {
  onOpenFacture: (id: string) => void;
};

export function FacturesList({ onOpenFacture }: FacturesListProps) {
  const [tick, setTick] = useState(0);
  const [persistError, setPersistError] = useState<string | null>(null);

  useEffect(() => {
    void ensureFacturesLoaded().then(() => setTick((n) => n + 1));
    return subscribeUserFactures(() => setTick((n) => n + 1));
  }, []);

  useEffect(
    () => subscribeFacturePersistErrors((message) => setPersistError(message)),
    [],
  );

  const sections = useMemo((): DocListSection[] => {
    const source = getAllFactures();
    const enRetard = sortNewestFirst(
      source.filter((f) => f.status === "en_retard"),
    );
    const aEncaisser = sortNewestFirst(
      source.filter((f) => f.status === "a_encaisser"),
    );
    const payees = sortNewestFirst(
      source.filter((f) => f.status === "payee"),
    );
    const out: DocListSection[] = [];
    if (enRetard.length > 0) {
      out.push({
        title: `En retard (${enRetard.length})`,
        titleColor: SECTION_COLOR.en_retard,
        items: enRetard.map(factureToListItem),
      });
    }
    if (aEncaisser.length > 0) {
      out.push({
        title: "À encaisser",
        titleColor: SECTION_COLOR.a_encaisser,
        items: aEncaisser.map(factureToListItem),
      });
    }
    if (payees.length > 0) {
      out.push({
        title: "Payées",
        titleColor: SECTION_COLOR.payee,
        items: payees.map(factureToListItem),
      });
    }
    return out;
  }, [tick]);

  const isEmpty = sections.every((section) => section.items.length === 0);

  if (isEmpty) {
    return (
      <>
        {persistError ? (
          <p
            role="alert"
            style={{
              margin: "0 16px 10px",
              padding: "10px 12px",
              borderRadius: 10,
              background: "#ffebee",
              color: "#c62828",
              fontSize: 14,
              lineHeight: 1.35,
            }}
          >
            {persistError}
          </p>
        ) : null}
        <FacturationSheetEmpty segment={1} />
      </>
    );
  }

  return (
    <>
      {persistError ? (
        <p
          role="alert"
          style={{
            margin: "0 16px 10px",
            padding: "10px 12px",
            borderRadius: 10,
            background: "#ffebee",
            color: "#c62828",
            fontSize: 14,
            lineHeight: 1.35,
          }}
        >
          {persistError}
        </p>
      ) : null}
      <DocList sections={sections} onOpenItem={onOpenFacture} />
    </>
  );
}