import { useMemo, type CSSProperties } from "react";
import { ChevronRight } from "lucide-react";
import { CHANTIER_STATUS_COLOR, type Chantier } from "../../store/chantiers";

type ChantierHistoryProps = {
  chantiers: Chantier[];
  onSelect: (chantier: Chantier) => void;
};

type MonthGroup = { key: string; label: string; items: Chantier[] };

function monthKey(iso: string) {
  return iso.slice(0, 7);
}

function monthLabel(key: string) {
  const d = new Date(`${key}-01T12:00:00`);
  if (Number.isNaN(d.getTime())) return "Sans date";
  const label = d.toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatDates(start: string, end: string) {
  const fmt = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "short",
    });
  return `${fmt(start)} → ${fmt(end)}`;
}

const sectionLabel: CSSProperties = {
  margin: "0 32px 6px",
  fontSize: 13,
  color: "#6E6E73",
  textTransform: "uppercase",
  letterSpacing: 0.2,
};

const groupStyle: CSSProperties = {
  margin: "0 16px 20px",
  borderRadius: 12,
  background: "#FFFFFF",
  overflow: "hidden",
};

export function ChantierHistory({ chantiers, onSelect }: ChantierHistoryProps) {
  const groups = useMemo<MonthGroup[]>(() => {
    const sorted = [...chantiers].sort((a, b) =>
      b.startDate.localeCompare(a.startDate),
    );
    const out: MonthGroup[] = [];
    for (const c of sorted) {
      const key = monthKey(c.startDate);
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(c);
      else out.push({ key, label: monthLabel(key), items: [c] });
    }
    return out;
  }, [chantiers]);

  return (
    <div
      style={{
        background: "#F2F2F7",
        minHeight: "100%",
        padding: "8px 0 calc(40px + env(safe-area-inset-bottom, 0px))",
        boxSizing: "border-box",
      }}
    >
      {groups.length === 0 ? (
        <p
          style={{
            margin: "24px 32px",
            fontSize: 17,
            color: "#8E8E93",
            textAlign: "center",
          }}
        >
          Aucun chantier
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.key}>
            <p style={sectionLabel}>{g.label}</p>
            <div style={groupStyle}>
              {g.items.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelect(c)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    width: "100%",
                    minHeight: 64,
                    margin: 0,
                    padding: "10px 12px 10px 16px",
                    border: "none",
                    borderTop:
                      i === 0 ? "none" : "0.5px solid rgba(60, 60, 67, 0.16)",
                    background: "transparent",
                    textAlign: "left",
                    fontFamily: "inherit",
                    boxSizing: "border-box",
                    cursor: "pointer",
                    WebkitTapHighlightColor: "transparent",
                  }}
                >
                  <span
                    aria-hidden
                    style={{
                      flex: "none",
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      background: CHANTIER_STATUS_COLOR[c.status],
                    }}
                  />
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: "flex",
                      flexDirection: "column",
                      gap: 2,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 17,
                        lineHeight: 1.25,
                        color: "#000",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {c.title}
                    </span>
                    <span
                      style={{
                        fontSize: 15,
                        lineHeight: 1.3,
                        color: "#6E6E73",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {c.client} · {formatDates(c.startDate, c.endDate)}
                    </span>
                  </span>
                  <span
                    style={{
                      flex: "none",
                      fontSize: 17,
                      color: "#8E8E93",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {c.progress} %
                  </span>
                  <ChevronRight
                    size={18}
                    strokeWidth={2}
                    color="#C7C7CC"
                    aria-hidden
                  />
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

export default ChantierHistory;
