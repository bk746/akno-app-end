import { useEffect, useMemo, useState } from "react";
import {
  RELANCE_BUCKET_COLOR,
  fetchRelancesForArtisan,
  peekRelancesCache,
  formatRelanceAmount,
  relanceCurrency,
  relanceSubtitle,
  isRelanceUnread,
  type Relance,
} from "../../store/relances";
import { type DocListItem } from "./DocList";
import { FacturationSheetEmpty } from "./FacturationSheetEmpty";
import {
  FacturationSheetSegmented,
  useFacturationSegment,
} from "./FacturationSheetSegmented";
import { FacturationSegmentEmpty } from "./FacturationSegmentEmpty";
import { FacturationNouveauPill } from "./FacturationNouveauPill";
import { peekSessionUserId } from "../../lib/sessionUser";
import "./FacturationSheetList.css";

type RelanceSegmentId = "actives" | "envoyees";

type RelanceSegment = {
  id: RelanceSegmentId;
  label: string;
  items: DocListItem[];
};

const RELANCE_SEGMENT_ORDER: RelanceSegmentId[] = ["actives", "envoyees"];

function sheetSegmentsFrom<T extends string>(
  segments: readonly { id: T; label: string; items: readonly DocListItem[] }[],
) {
  return segments.map((s) => ({
    id: s.id,
    label: s.label,
    count: s.items.length,
    newCount: s.items.filter((i) => i.showNouveau).length,
  }));
}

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
    showNouveau: isRelanceUnread(relance.id),
  };
}

function RelanceListRow({
  item,
  onOpen,
}: {
  item: DocListItem;
  onOpen: (id: string) => void;
}) {
  return (
    <li style={{ margin: 0, padding: 0, listStyle: "none" }}>
      <button
        type="button"
        data-ctx-id={item.id}
        className={item.rowClassName}
        aria-label={item.ariaLabel}
        onClick={() => onOpen(item.id)}
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          gap: 12,
          boxSizing: "border-box",
          width: "100%",
          minHeight: 68,
          margin: 0,
          padding: "12px 20px",
          border: "none",
          background: "#fff",
          textAlign: "left",
          font: "inherit",
          color: "inherit",
          cursor: "pointer",
        }}
      >
        <span
          style={{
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
            background: item.avatarBackground,
          }}
          aria-hidden
        >
          {item.initials}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              justifyContent: "space-between",
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                minWidth: 0,
                flex: 1,
              }}
            >
              <span
                style={{
                  fontSize: 17,
                  fontWeight: 600,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {item.name}
              </span>
              <FacturationNouveauPill visible={!!item.showNouveau} />
            </span>
            <span style={{ fontSize: 17, fontWeight: 600, flexShrink: 0 }}>
              {item.amount}
            </span>
          </span>
          <span
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
              color: "#8e8e93",
              fontSize: 15,
            }}
          >
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {item.subtitle}
            </span>
            <span style={{ color: item.rightAccentColor ?? "#8e8e93" }}>
              {item.rightText}
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

export type RelancesListProps = {
  onOpenRelance: (id: string) => void;
  listTick?: number;
};

export function RelancesList({ onOpenRelance, listTick = 0 }: RelancesListProps) {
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

  const segments = useMemo((): RelanceSegment[] => {
    const actives = relances.filter(
      (r) => r.bucket === "aujourdhui" || r.bucket === "programmee",
    );
    const envoyees = relances.filter((r) => r.bucket === "envoyee");
    const byId: Record<RelanceSegmentId, DocListItem[]> = {
      actives: actives.map(relanceToListItem),
      envoyees: envoyees.map(relanceToListItem),
    };
    return RELANCE_SEGMENT_ORDER.map((id) => ({
      id,
      label: id === "actives" ? "Actives" : "Envoyées",
      items: byId[id],
    }));
  }, [relances]);

  const sheetSegments = sheetSegmentsFrom(segments);
  const [active, setActive] = useFacturationSegment(sheetSegments);
  const activeItems = segments.find((s) => s.id === active)?.items ?? [];
  const activeLabel = segments.find((s) => s.id === active)?.label ?? "élément";

  if (!loading && relances.length === 0) {
    return <FacturationSheetEmpty segment={2} />;
  }

  if (loading && relances.length === 0) {
    return null;
  }

  return (
    <div className="doc-list-root facturation-doc-list facturation-sheet-tab-list">
      <FacturationSheetSegmented
        segments={sheetSegments}
        value={active}
        onChange={setActive}
        ariaLabel="Filtrer les relances"
      />
      {activeItems.length === 0 ? (
        <FacturationSegmentEmpty
          label={`Aucune relance ${activeLabel.toLowerCase()}.`}
        />
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
          {activeItems.map((item) => (
            <RelanceListRow key={item.id} item={item} onOpen={onOpenRelance} />
          ))}
        </ul>
      )}
    </div>
  );
}