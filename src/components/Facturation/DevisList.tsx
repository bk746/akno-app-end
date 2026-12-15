import { useEffect, useMemo, useState } from "react";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  formatDevisAmountTtc,
  getDevisCurrency,
  getAllDevis,
  loadDevisFromSupabase,
  subscribeDevisStore,
  type Devis,
} from "../../store/devis";
import { DocList, type DocListItem, type DocListSection } from "./DocList";
import { FacturationSheetEmpty } from "./FacturationSheetEmpty";

function devisRecencyRank(devis: Devis): number {
  const match = devis.number.match(/(\d+)\s*$/);
  return match ? Number.parseInt(match[1]!, 10) : 0;
}

function sortNewestFirst(items: readonly Devis[]): Devis[] {
  return [...items].sort(
    (a, b) => devisRecencyRank(b) - devisRecencyRank(a),
  );
}

function devisToListItem(devis: Devis): DocListItem {
  const statusLabel = DEVIS_STATUS_LABEL[devis.status];
  const amount = formatDevisAmountTtc(devis.amountTtc, getDevisCurrency(devis.id));
  return {
    id: devis.id,
    rowClassName: "facturation-devis-row",
    avatarBackground: DEVIS_STATUS_COLOR[devis.status],
    initials: devis.initials,
    name: devis.clientName,
    amount,
    subtitle: devis.subject,
    rightText: devis.dateShort,
    ariaLabel: `${devis.clientName}, ${amount}, ${statusLabel}`,
  };
}

export type DevisListProps = {
  onOpenDevis: (id: string) => void;
};

export function DevisList({ onOpenDevis }: DevisListProps) {
  const [storeTick, setStoreTick] = useState(0);

  useEffect(() => {
    void loadDevisFromSupabase().then(() => setStoreTick((t) => t + 1));
    return subscribeDevisStore(() => setStoreTick((t) => t + 1));
  }, []);

  const sections = useMemo((): DocListSection[] => {
    void storeTick;
    const all = getAllDevis();
    const aValider = sortNewestFirst(
      all.filter((d) => d.status === "en_attente" || d.status === "brouillon"),
    );
    const autres = sortNewestFirst(
      all.filter(
        (d) => d.status !== "en_attente" && d.status !== "brouillon",
      ),
    );
    const out: DocListSection[] = [];
    if (aValider.length > 0) {
      out.push({
        title: `À valider (${aValider.length})`,
        items: aValider.map(devisToListItem),
      });
    }
    if (autres.length > 0) {
      out.push({
        title: "Récents",
        items: autres.map(devisToListItem),
      });
    }
    return out;
  }, [storeTick]);

  if (sections.length === 0) {
    return <FacturationSheetEmpty segment={0} />;
  }

  return <DocList sections={sections} onOpenItem={onOpenDevis} />;
}