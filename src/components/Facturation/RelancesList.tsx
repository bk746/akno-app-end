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
import { type DocListItem } from "./DocList";
import { useHoistedSheetTitle } from "./sheetTitle";
import { FacturationSheetEmpty } from "./FacturationSheetEmpty";
import {
  FacturationSheetSegmented,
  useFacturationSegment,
} from "./FacturationSheetSegmented";
import { peekSessionUserId } from "../../lib/sessionUser";

type RelanceSegmentId = RelanceBucket;

type RelanceSegment = {
  id: RelanceSegmentId;
  label: string;
  items: DocListItem[];
};

const LIST_BOTTOM_PAD =
  "calc(env(safe-area-inset-bottom, 0px) + 120px)";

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

  const segments = useMemo((): RelanceSegment[] => {
    const aujourdhui = relances.filter((r) => r.bucket === "aujourdhui");
    const programmees = relances.filter((r) => r.bucket === "programmee");
    const envoyees = relances.filter((r) => r.bucket === "envoyee");
    const out: RelanceSegment[] = [];

    if (aujourdhui.length > 0) {
      out.push({
        id: "aujourdhui",
        label: "Aujourd'hui",
        items: aujourdhui.map(relanceToListItem),
      });
    }
    if (programmees.length > 0) {
      out.push({
        id: "programmee",
        label: "Programmées",
        items: programmees.map(relanceToListItem),
      });
    }
    if (envoyees.length > 0) {
      out.push({
        id: "envoyee",
        label: "Envoyées",
        items: envoyees.map(relanceToListItem),
      });
    }
    return out;
  }, [relances]);

  const visible = segments.filter((s) => s.items.length > 0);
  const sheetSegments = visible.map((s) => ({
    id: s.id,
    label: s.label,
    count: s.items.length,
  }));
  const [active, setActive] = useFacturationSegment(sheetSegments);
  const activeItems =
    visible.find((s) => s.id === active)?.items ??
    visible[0]?.items ??
    [];

  useHoistedSheetTitle(loading && segments.length === 0 ? null : "Relances");

  if (!loading && segments.length === 0) {
    return <FacturationSheetEmpty segment={2} />;
  }

  if (loading && segments.length === 0) {
    return null;
  }

  return (
    <div
      className="doc-list-root facturation-doc-list"
      style={{
        margin: 0,
        paddingBottom: LIST_BOTTOM_PAD,
        background: "#fff",
      }}
    >
      <FacturationSheetSegmented
        segments={sheetSegments}
        value={active}
        onChange={setActive}
        ariaLabel="Filtrer les relances"
      />
      <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
        {activeItems.map((item) => (
          <li key={item.id} style={{ margin: 0, padding: 0, listStyle: "none" }}>
            <button
              type="button"
              data-ctx-id={item.id}
              className={item.rowClassName}
              aria-label={item.ariaLabel}
              onClick={() => onOpenRelance(item.id)}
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
                    justifyContent: "space-between",
                    gap: 12,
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
                  <span style={{ fontSize: 17, fontWeight: 600 }}>{item.amount}</span>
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
        ))}
      </ul>
    </div>
  );
}