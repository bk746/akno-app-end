import { useEffect, useMemo, useState } from "react";
import {
  RELANCE_BUCKET_COLOR,
  fetchRelancesForArtisan,
  peekRelancesCache,
  formatRelanceAmount,
  relanceCurrency,
  relanceSubtitle,
  type Relance,
  type RelanceBucket,
} from "../../store/relances";
import { DocList, type DocListItem, type DocListSection } from "./DocList";
import { useHoistedSheetTitle } from "./sheetTitle";
import { FacturationSheetEmpty } from "./FacturationSheetEmpty";
import { peekSessionUserId } from "../../lib/sessionUser";

const SECTION_COLOR: Record<RelanceBucket, string> = {
  aujourdhui: "#007AFF",
  programmee: "#8E8E93",
  envoyee: "#34C759",
};

function relanceToListItem(relance: Relance): DocListItem {
  const amount = formatRelanceAmount(relance.amountTtc, relanceCurrency(relance));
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
  listTick?: number;
};

export function RelancesList({ onOpenRelance, listTick = 0 }: RelancesListProps) {
  // AD-56 · relances déjà chargées affichées tout de suite, revalidées en fond (pas d'écran vide).
  const [relances, setRelances] = useState<Relance[]>(
    () => peekRelancesCache(peekSessionUserId()) ?? [],
  );
  const [loading, setLoading] = useState(
    () => peekRelancesCache(peekSessionUserId()) === null,
  );

  useEffect(() => {
    let active = true;
    void fetchRelancesForArtisan()
      .then((rows) => {
        if (active) setRelances(rows);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [listTick]);

  const sections = useMemo((): DocListSection[] => {
    const aujourdhui = relances.filter((r) => r.bucket === "aujourdhui");
    const programmees = relances.filter((r) => r.bucket === "programmee");
    const envoyees = relances.filter((r) => r.bucket === "envoyee");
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
  }, [relances]);

  useHoistedSheetTitle(!loading && sections.length === 0 ? "Relances" : null);

  if (!loading && sections.length === 0) {
    return <FacturationSheetEmpty segment={2} />;
  }

  if (loading && sections.length === 0) {
    return null;
  }

  return <DocList sections={sections} onOpenItem={onOpenRelance} />;
}