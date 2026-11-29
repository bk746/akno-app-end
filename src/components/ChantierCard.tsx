import { MapPin } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  CHANTIER_STATUS_COLOR,
  type Chantier,
  type ChantierStatus,
} from "../store/chantiers";
import { memberInitials, useTeam } from "../store/team";

const STATUS_BG: Record<ChantierStatus, string> = {
  "En cours": "rgba(255, 149, 0, 0.12)",
  "À venir": "rgba(0, 122, 255, 0.12)",
  Terminé: "rgba(52, 199, 89, 0.12)",
};

type ChantierCardProps = {
  chantier: Chantier;
  onClick: () => void;
};

export function ChantierCard({ chantier, onClick }: ChantierCardProps) {
  const { members } = useTeam();
  const [barPct, setBarPct] = useState(0);

  const statusColor = CHANTIER_STATUS_COLOR[chantier.status];

  const teamMembers = useMemo(
    () =>
      chantier.equipe
        .map((id) => members.find((m) => m.id === id))
        .filter((m): m is NonNullable<typeof m> => Boolean(m)),
    [chantier.equipe, members],
  );

  useEffect(() => {
    const id = requestAnimationFrame(() => setBarPct(chantier.progress));
    return () => cancelAnimationFrame(id);
  }, [chantier.progress]);

  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        gap: 12,
        width: "100%",
        margin: 0,
        padding: 16,
        border: "none",
        borderRadius: 20,
        background: "#FFFFFF",
        boxShadow: "0 2px 20px rgba(0, 0, 0, 0.08), 0 0 0 0.5px rgba(0, 0, 0, 0.04)",
        textAlign: "left",
        cursor: "pointer",
        boxSizing: "border-box",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 17,
            fontWeight: 600,
            lineHeight: 1.25,
            color: "#000",
          }}
        >
          {chantier.title}
        </span>
        <span
          style={{
            flex: "none",
            padding: "4px 8px",
            borderRadius: 6,
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1.2,
            color: statusColor,
            background: STATUS_BG[chantier.status],
          }}
        >
          {chantier.status}
        </span>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          minWidth: 0,
          fontSize: 15,
          lineHeight: 1.3,
          color: "#6E6E73",
        }}
      >
        <MapPin size={14} strokeWidth={2.2} aria-hidden style={{ flex: "none" }} />
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {chantier.adresse}
        </span>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div
          style={{
            flex: 1,
            height: 6,
            borderRadius: 3,
            background: "rgba(120, 120, 128, 0.16)",
            overflow: "hidden",
          }}
          aria-hidden
        >
          <div
            style={{
              height: "100%",
              borderRadius: 3,
              background: statusColor,
              width: `${barPct}%`,
              transition: "width 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        </div>
        <span
          style={{
            flex: "none",
            fontSize: 15,
            fontWeight: 600,
            fontVariantNumeric: "tabular-nums",
            color: "#000",
          }}
        >
          {chantier.progress} %
        </span>
      </div>

      {teamMembers.length > 0 ? (
        <div
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            paddingLeft: 0,
          }}
          aria-label="Équipe"
        >
          {teamMembers.map((m, i) => (
            <span
              key={m.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 28,
                height: 28,
                marginLeft: i === 0 ? 0 : -8,
                borderRadius: "50%",
                border: "2px solid #FFFFFF",
                background: m.color,
                color: "#FFFFFF",
                fontSize: 11,
                fontWeight: 600,
                lineHeight: 1,
                position: "relative",
                zIndex: teamMembers.length - i,
              }}
            >
              {memberInitials(m)}
            </span>
          ))}
        </div>
      ) : null}
    </button>
  );
}