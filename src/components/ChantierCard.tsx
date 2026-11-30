import { Navigation } from "lucide-react";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import {
  CHANTIER_STATUS_COLOR_EXTENDED,
  type Chantier,
} from "../store/chantiers";
import { memberInitials, useTeam } from "../store/team";

const CARD_HEIGHT_PX = 232;

function formatCardDates(start: string, end: string) {
  const fmt = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "short",
    });
  return `${fmt(start)} → ${fmt(end)}`;
}

function teamOnSiteLabel(firstNames: string[]) {
  if (firstNames.length === 0) return "";
  if (firstNames.length === 1) return `${firstNames[0]} sur place`;
  if (firstNames.length === 2) {
    return `${firstNames[0]} et ${firstNames[1]} sur place`;
  }
  const head = firstNames.slice(0, -1).join(", ");
  return `${head} et ${firstNames[firstNames.length - 1]} sur place`;
}

function openMaps(address: string) {
  const q = encodeURIComponent(address.trim());
  if (!q) return;
  window.open(`https://maps.apple.com/?q=${q}`, "_blank", "noopener,noreferrer");
}

type ChantierCardProps = {
  chantier: Chantier;
  onClick: () => void;
};

export function ChantierCard({ chantier, onClick }: ChantierCardProps) {
  const { members } = useTeam();
  const [barPct, setBarPct] = useState(0);

  const statusColor =
    CHANTIER_STATUS_COLOR_EXTENDED[chantier.status] ??
    CHANTIER_STATUS_COLOR_EXTENDED["En cours"];

  const teamMembers = useMemo(
    () =>
      chantier.equipe
        .map((id) => members.find((m) => m.id === id))
        .filter((m): m is NonNullable<typeof m> => Boolean(m)),
    [chantier.equipe, members],
  );

  const onSiteText = useMemo(
    () => teamOnSiteLabel(teamMembers.map((m) => m.firstName)),
    [teamMembers],
  );

  const metaLine = `${chantier.client} · ${formatCardDates(
    chantier.startDate,
    chantier.endDate,
  )}`;

  useEffect(() => {
    const id = requestAnimationFrame(() => setBarPct(chantier.progress));
    return () => cancelAnimationFrame(id);
  }, [chantier.progress]);

  const onNavClick = (e: MouseEvent) => {
    e.stopPropagation();
    openMaps(chantier.adresse || chantier.address);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        justifyContent: "flex-start",
        gap: 12,
        width: "100%",
        height: CARD_HEIGHT_PX,
        margin: 0,
        padding: 20,
        borderRadius: 24,
        background: "rgba(255, 255, 255, 0.82)",
        WebkitBackdropFilter: "blur(24px) saturate(180%)",
        backdropFilter: "blur(24px) saturate(180%)",
        border: "0.5px solid rgba(255, 255, 255, 0.9)",
        boxShadow: "0 8px 30px rgba(0, 0, 0, 0.18)",
        textAlign: "left",
        cursor: "pointer",
        boxSizing: "border-box",
        WebkitTapHighlightColor: "transparent",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flex: "none",
        }}
      >
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            minWidth: 0,
            fontSize: 15,
            fontWeight: 600,
            lineHeight: 1.2,
            color: statusColor,
          }}
        >
          <span
            aria-hidden
            style={{
              flex: "none",
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: statusColor,
            }}
          />
          {chantier.status}
        </span>
        <button
          type="button"
          aria-label="Itinéraire"
          onClick={onNavClick}
          style={{
            flex: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 52,
            height: 52,
            margin: 0,
            padding: 0,
            border: "none",
            borderRadius: "50%",
            background: "#007AFF",
            color: "#FFFFFF",
            cursor: "pointer",
            WebkitTapHighlightColor: "transparent",
          }}
        >
          <Navigation size={22} strokeWidth={2.4} fill="#FFFFFF" aria-hidden />
        </button>
      </div>

      <h3
        style={{
          margin: 0,
          flex: "none",
          fontSize: 20,
          fontWeight: 700,
          lineHeight: 1.2,
          color: "#000",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {chantier.title}
      </h3>

      <p
        style={{
          margin: 0,
          flex: "none",
          fontSize: 15,
          lineHeight: 1.35,
          color: "#6E6E73",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {metaLine}
      </p>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          flex: "none",
        }}
      >
        <div
          aria-hidden
          style={{
            flex: 1,
            height: 4,
            borderRadius: 2,
            background: "rgba(120, 120, 128, 0.2)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${barPct}%`,
              borderRadius: 2,
              background: statusColor,
              transition: "width 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        </div>
        <span
          style={{
            flex: "none",
            fontSize: 17,
            fontWeight: 700,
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
            alignItems: "center",
            gap: 10,
            minWidth: 0,
            flex: "none",
            marginTop: "auto",
          }}
        >
          <TeamAvatars members={teamMembers} />
          <span
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 15,
              lineHeight: 1.3,
              color: "#6E6E73",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {onSiteText}
          </span>
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0 }} aria-hidden />
      )}
    </div>
  );
}

function TeamAvatars({
  members,
}: {
  members: { id: string; color: string; firstName: string; lastName: string }[];
}) {
  return (
    <span style={{ display: "flex", flex: "none", alignItems: "center" }}>
      {members.map((m, i) => (
        <span
          key={m.id}
          aria-hidden
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 28,
            height: 28,
            marginLeft: i === 0 ? 0 : -8,
            borderRadius: "50%",
            border: "2px solid rgba(255, 255, 255, 0.95)",
            background: m.color,
            color: "#FFFFFF",
            fontSize: 11,
            fontWeight: 600,
            position: "relative",
            zIndex: members.length - i,
          }}
        >
          {memberInitials(m)}
        </span>
      ))}
    </span>
  );
}