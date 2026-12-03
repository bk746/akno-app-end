import { useMemo, useState } from "react";
import { getStatus, useChantiers, type Chantier } from "../store/chantiers";
import "./ChantierList.css";

const LIST_STATUS_COLOR = {
  "En cours": "#007AFF",
  "En retard": "#FF9500",
  "À venir": "#8E8E93",
} as const;

type ListStatus = keyof typeof LIST_STATUS_COLOR;

const STATUS_SORT: Record<ListStatus, number> = {
  "En retard": 0,
  "En cours": 1,
  "À venir": 2,
};

function cityFromAdresse(adresse: string) {
  const parts = adresse.split(",").map((s) => s.trim());
  if (parts.length < 2) return adresse.trim();
  const last = parts[parts.length - 1] ?? "";
  const city = last.replace(/^\d{5}\s*/, "").trim();
  return city || last;
}

function clientCityLine(chantier: Chantier) {
  const city = cityFromAdresse(chantier.adresse || chantier.address);
  return `${chantier.client} · ${city}`;
}

function sortChantiers(a: Chantier, b: Chantier) {
  const sa = getStatus(a) as ListStatus;
  const sb = getStatus(b) as ListStatus;
  const ra = STATUS_SORT[sa] ?? 9;
  const rb = STATUS_SORT[sb] ?? 9;
  if (ra !== rb) return ra - rb;
  return a.startDate.localeCompare(b.startDate);
}

function ChantierListRow({
  chantier,
  onSelect,
}: {
  chantier: Chantier;
  onSelect: (chantier: Chantier) => void;
}) {
  const status = getStatus(chantier);
  const color =
    status in LIST_STATUS_COLOR
      ? LIST_STATUS_COLOR[status as ListStatus]
      : LIST_STATUS_COLOR["À venir"];
  const pct = Math.min(100, Math.max(0, chantier.progress));
  const showBadge = status === "En retard" || status === "À venir";
  const [pressed, setPressed] = useState(false);

  return (
    <li className="chantier-list__row">
      <button
        type="button"
        className="chantier-list__row-hit"
        style={{
          display: "block",
          width: "100%",
          margin: 0,
          padding: 0,
          border: "none",
          background: pressed ? "rgba(120, 120, 128, 0.12)" : "transparent",
          textAlign: "left",
          cursor: "pointer",
          WebkitTapHighlightColor: "transparent",
        }}
        onPointerDown={() => setPressed(true)}
        onPointerUp={() => setPressed(false)}
        onPointerLeave={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onClick={() => onSelect(chantier)}
      >
        <div className="chantier-list__row-body">
        <span
          className="chantier-list__dot"
          style={{ backgroundColor: color }}
          aria-hidden
        />
        <div className="chantier-list__main">
          <div className="chantier-list__line-title">
            <p className="chantier-list__title">{chantier.title}</p>
            <span className="chantier-list__pct">{pct} %</span>
          </div>
          <div className="chantier-list__line-meta">
            <span className="chantier-list__meta">{clientCityLine(chantier)}</span>
            {showBadge ? (
              <span
                className="chantier-list__badge"
                style={{ color }}
              >
                {status}
              </span>
            ) : null}
          </div>
          <div className="chantier-list__track" aria-hidden>
            <span
              className="chantier-list__fill"
              style={{ width: `${pct}%`, backgroundColor: color }}
            />
          </div>
        </div>
        </div>
      </button>
    </li>
  );
}

export type ChantierListProps = {
  onSelect?: (chantier: Chantier) => void;
};

export function ChantierList({ onSelect }: ChantierListProps) {
  const { chantiers } = useChantiers();

  const rows = useMemo(
    () =>
      chantiers
        .filter((c) => {
          const status = getStatus(c);
          return status !== "Terminé" && status in LIST_STATUS_COLOR;
        })
        .sort(sortChantiers),
    [chantiers],
  );

  if (rows.length === 0) {
    return (
      <p className="chantier-list__empty">Aucun chantier en cours</p>
    );
  }

  return (
    <ul className="chantier-list">
      {rows.map((c) => (
        <ChantierListRow
          key={c.id}
          chantier={c}
          onSelect={onSelect ?? (() => {})}
        />
      ))}
    </ul>
  );
}