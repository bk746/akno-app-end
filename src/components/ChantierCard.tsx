import { ChevronRight, Navigation } from "lucide-react";
import {
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type Ref,
} from "react";
import {
  CHANTIER_STATUS_COLOR_EXTENDED,
  getStatus,
  type Chantier,
} from "../store/chantiers";
import { memberInitials, useTeam } from "../store/team";

export const CHANTIER_CARD_MIN_HEIGHT_PX = 140;

function progressBarColor(status: ReturnType<typeof getStatus>): string {
  if (status === "En retard") return "#FF3B30";
  if (status === "Terminé") return "#34C759";
  return "#007AFF";
}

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
  /** `list` : ligne dans la carte blanche groupée de la page Chantier. */
  variant?: "carousel" | "list";
  distanceLabel?: string | null;
  rowRef?: Ref<HTMLButtonElement>;
};

export function ChantierCard({
  chantier,
  onClick,
  variant = "carousel",
  distanceLabel = null,
  rowRef,
}: ChantierCardProps) {
  const statusColor =
    CHANTIER_STATUS_COLOR_EXTENDED[chantier.status] ??
    CHANTIER_STATUS_COLOR_EXTENDED["En cours"];

  if (variant === "list") {
    const clientLine = distanceLabel
      ? `${chantier.client} · ${distanceLabel}`
      : chantier.client;
    const dateLine = formatCardDates(chantier.startDate, chantier.endDate);
    return (
      <button
        ref={rowRef}
        type="button"
        className="chantier-ios-list__row"
        onClick={onClick}
      >
        <span
          className="chantier-ios-list__dot"
          style={{ background: statusColor }}
          aria-hidden
        />
        <span className="chantier-ios-list__body">
          <span className="chantier-ios-list__title">{chantier.title}</span>
          <span className="chantier-ios-list__client">
            {clientLine} · {dateLine}
          </span>
        </span>
        <span
          className="chantier-ios-list__status"
          style={{ color: statusColor }}
        >
          {chantier.status}
        </span>
        <ChevronRight
          size={16}
          strokeWidth={2.2}
          className="chantier-ios-list__chevron"
          aria-hidden
        />
      </button>
    );
  }

  const { members } = useTeam();
  const [barPct, setBarPct] = useState(0);

  const barColor = progressBarColor(getStatus(chantier));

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
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        justifyContent: "flex-start",
        gap: 8,
        width: "100%",
        height: "100%",
        minHeight: CHANTIER_CARD_MIN_HEIGHT_PX,
        alignSelf: "stretch",
        margin: 0,
        padding: 16,
        paddingRight: 64,
        borderRadius: 22,
        background: "#FFFFFF",
        border: "none",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.18)",
        textAlign: "left",
        cursor: "pointer",
        boxSizing: "border-box",
        WebkitTapHighlightColor: "transparent",
        overflow: "visible",
      }}
    >
      <button
        type="button"
        aria-label="Itinéraire"
        onClick={onNavClick}
        style={{
          position: "absolute",
          top: 16,
          right: 16,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 40,
          height: 40,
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
        <Navigation size={18} strokeWidth={2.4} fill="#FFFFFF" aria-hidden />
      </button>

      <span
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          minWidth: 0,
          flex: "none",
          fontSize: 12,
          fontWeight: 600,
          lineHeight: 1.2,
          color: statusColor,
        }}
      >
        <span
          aria-hidden
          style={{
            flex: "none",
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: statusColor,
          }}
        />
        {chantier.status}
      </span>

      <h3
        style={{
          margin: 0,
          flex: "none",
          fontSize: 17,
          fontWeight: 600,
          lineHeight: 1.15,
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
          fontSize: 13,
          lineHeight: 1.2,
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
          gap: 8,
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
              background: barColor,
              transition: "width 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        </div>
        <span
          style={{
            flex: "none",
            fontSize: 13,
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
            alignItems: "center",
            gap: 8,
            minWidth: 0,
            flex: "none",
          }}
        >
          <TeamAvatars members={teamMembers} />
          <span
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 12,
              lineHeight: 1.2,
              color: "#6E6E73",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {onSiteText}
          </span>
        </div>
      ) : null}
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
            width: 22,
            height: 22,
            marginLeft: i === 0 ? 0 : -6,
            borderRadius: "50%",
            border: "1.5px solid rgba(255, 255, 255, 0.95)",
            background: m.color,
            color: "#FFFFFF",
            fontSize: 9,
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