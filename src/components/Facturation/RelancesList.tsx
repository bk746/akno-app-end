import { useMemo } from "react";
import {
  DEMO_RELANCES,
  RELANCE_BUCKET_COLOR,
  formatRelanceAmount,
  relanceSubtitle,
  type Relance,
  type RelanceBucket,
} from "../../store/relances";
import { DocList, type DocListItem, type DocListSection } from "./DocList";

const SECTION_COLOR: Record<RelanceBucket, string> = {
  aujourdhui: "#007AFF",
  programmee: "#8E8E93",
  envoyee: "#34C759",
};

function relanceToListItem(relance: Relance): DocListItem {
  const amount = formatRelanceAmount(relance.amountTtc);
  const subtitle = relanceSubtitle(relance);
  return {
    id: relance.id,
    rowClassName: "facturation-relance-row",
    avatarBackground: RELANCE_BUCKET_COLOR[relance.bucket],
    initials: relance.initials,
    name: relance.clientName,
    amount,
    subtitle,
    rightText: relance.rightLine,
    rightAccentColor: relance.rightAccentBlue ? "#007AFF" : undefined,
    ariaLabel: `${relance.clientName}, ${amount}, ${subtitle}`,
  };
}

export type RelancesListProps = {
  onOpenRelance: (id: string) => void;
};

export function RelancesList({ onOpenRelance }: RelancesListProps) {
  const sections = useMemo((): DocListSection[] => {
    const aujourdhui = DEMO_RELANCES.filter((r) => r.bucket === "aujourdhui");
    const programmees = DEMO_RELANCES.filter((r) => r.bucket === "programmee");
    const envoyees = DEMO_RELANCES.filter((r) => r.bucket === "envoyee");
    const out: DocListSection[] = [];

    if (aujourdhui.length > 0) {
      out.push({
        title: `Aujourd'hui (${aujourdhui.length})`,
        titleColor: SECTION_COLOR.aujourdhui,
        items: aujourdhui.map(relanceToListItem),
      });
    }
    if (programmees.length > 0) {
      out.push({
        title: "Programmées",
        titleColor: SECTION_COLOR.programmee,
        items: programmees.map(relanceToListItem),
      });
    }
    if (envoyees.length > 0) {
      out.push({
        title: "Envoyées",
        titleColor: SECTION_COLOR.envoyee,
        items: envoyees.map(relanceToListItem),
      });
    }
    return out;
  }, []);

  return <DocList sections={sections} onOpenItem={onOpenRelance} />;
}