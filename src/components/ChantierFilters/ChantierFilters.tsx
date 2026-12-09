import { useState, type CSSProperties } from "react";
import { useChantierReglages } from "../../store/chantierReglages";

export type ChantierFilterId = "all" | "late" | (string & {});

export const LATE_FILTER_ID = "late";

const HIDE_SCROLLBAR_CSS =
  ".chantier-filters::-webkit-scrollbar{display:none}";

type ChantierFiltersProps = {
  value: ChantierFilterId;
  onChange: (id: ChantierFilterId) => void;
  counts: Record<ChantierFilterId, number>;
};

function Pill({
  label,
  dot,
  count,
  active,
  disabled,
  onClick,
}: {
  label: string;
  dot?: string;
  count: number;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const release = () => setPressed(false);
  const style: CSSProperties = {
    flex: "none",
    display: "flex",
    alignItems: "center",
    gap: 6,
    height: 34,
    margin: 0,
    padding: "0 14px",
    border: "none",
    borderRadius: 17,
    background: active ? "#1C1C1E" : "#FFFFFF",
    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.15)",
    color: active ? "#FFFFFF" : "#000000",
    fontFamily: "inherit",
    fontSize: 15,
    fontWeight: 600,
    lineHeight: 1,
    whiteSpace: "nowrap",
    opacity: disabled ? 0.4 : 1,
    transform: pressed && !disabled ? "scale(0.96)" : "scale(1)",
    transition: "transform 0.12s ease, background 0.2s ease, color 0.2s ease",
    cursor: disabled ? "default" : "pointer",
    WebkitTapHighlightColor: "transparent",
  };
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      onPointerDown={() => setPressed(true)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      style={style}
    >
      {dot ? (
        <span
          aria-hidden
          style={{
            flex: "none",
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: dot,
          }}
        />
      ) : null}
      {label}
      <span style={{ opacity: active ? 0.75 : 0.5, fontWeight: 600 }}>
        {count}
      </span>
    </button>
  );
}

export function ChantierFilters({
  value,
  onChange,
  counts,
}: ChantierFiltersProps) {
  const { reglages } = useChantierReglages();
  const filters: { id: string; label: string; dot?: string }[] = [
    { id: "all", label: "Tous" },
    ...reglages.suivi.statuts.map((statut) => ({
      id: statut.id,
      label: statut.name,
      dot: statut.color,
    })),
    { id: LATE_FILTER_ID, label: "En retard", dot: "#FF3B30" },
  ];
  return (
    <>
      <style>{HIDE_SCROLLBAR_CSS}</style>
      <div
        className="chantier-filters"
        role="toolbar"
        aria-label="Filtrer les chantiers"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          paddingInline: 16,
          paddingBlock: 4,
          overflowX: "auto",
          overflowY: "hidden",
          scrollbarWidth: "none",
          msOverflowStyle: "none",
          WebkitOverflowScrolling: "touch",
          boxSizing: "border-box",
        }}
      >
        {filters.map((f) => {
          const count = counts[f.id] ?? 0;
          const active = value === f.id;
          return (
            <Pill
              key={f.id}
              label={f.label}
              dot={f.dot}
              count={count}
              active={active}
              disabled={count === 0 && !active}
              onClick={() => onChange(f.id)}
            />
          );
        })}
      </div>
    </>
  );
}

export default ChantierFilters;
