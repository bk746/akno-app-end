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

const IOS_SECONDARY_LABEL =
  "light-dark(rgba(60, 60, 67, 0.6), rgba(235, 235, 245, 0.6))";

const IOS_SYSTEM_FILL =
  "light-dark(rgba(120, 120, 128, 0.2), rgba(120, 120, 128, 0.36))";

function progressBarFillColor(status: ReturnType<typeof getStatus>): string {
  if (status === "En retard") return "light-dark(#FF3B30, #FF453A)";
  if (status === "En cours") return "light-dark(#FF9500, #FF9F0A)";
  if (status === "À venir") return "light-dark(#8E8E93, #8E8E93)";
  if (status === "Terminé") return "light-dark(#34C759, #30D158)";
  return "light-dark(#8E8E93, #8E8E93)";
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

function ChantierRowTeamAvatars({
  memberIds,
  members,
}: {
  memberIds: string[];
  members: ReturnType<typeof useTeam>["members"];
}) {
  const team = useMemo(
    () =>
      memberIds
        .map((id) => members.find((m) => m.id === id))
        .filter((m): m is NonNullable<typeof m> => Boolean(m)),
    [memberIds, members],
  );
  if (team.length === 0) return null;

  const shown = team.slice(0, 3);
  const extra = team.length - shown.length;
  const voiceLabel = `Équipe : ${team.map((m) => m.firstName.trim()).join(", ")}`;

  return (
    <span
      className="chantier-sheet-line__team"
      aria-label={voiceLabel}
    >
      {shown.map((m, i) => (
        <span
          key={m.id}
          className="chantier-sheet-line__avatar"
          style={{ zIndex: shown.length - i }}
          aria-hidden
        >
          {memberInitials(m)}
        </span>
      ))}
      {extra > 0 ? (
        <span
          className="chantier-sheet-line__avatar chantier-sheet-line__avatar--more"
          style={{ zIndex: 0 }}
          aria-hidden
        >
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

function ChantierRecallRow({
  chantier,
  distanceLabel,
  onClick,
  rowRef,
}: {
  chantier: Chantier;
  distanceLabel: string | null;
  onClick: () => void;
  rowRef?: Ref<HTMLButtonElement>;
}) {
  const { members } = useTeam();
  const [barPct, setBarPct] = useState(0);
  const status = getStatus(chantier);
  const barFill = progressBarFillColor(status);
  const clientLine = distanceLabel
    ? `${chantier.client} · ${distanceLabel}`
    : chantier.client;
  const dateLine = formatCardDates(chantier.startDate, chantier.endDate);
  const memberIds = chantier.equipe.length ? chantier.equipe : chantier.employeeIds;

  useEffect(() => {
    const id = requestAnimationFrame(() => setBarPct(chantier.progress));
    return () => cancelAnimationFrame(id);
  }, [chantier.progress]);

  return (
    <li className="chantier-sheet-line">
      <button
        ref={rowRef}
        type="button"
        className="chantier-sheet-line__hit"
        onClick={onClick}
      >
        <span className="chantier-sheet-line__content">
          <span className="chantier-sheet-line__row1">
            <span className="chantier-sheet-line__name">{chantier.title}</span>
            <span
              className="chantier-sheet-line__status"
              style={{ color: IOS_SECONDARY_LABEL }}
            >
              {chantier.status}
            </span>
          </span>
          <span className="chantier-sheet-line__meta-row">
            <span className="chantier-sheet-line__meta">
              {clientLine} · {dateLine}
            </span>
            <ChantierRowTeamAvatars memberIds={memberIds} members={members} />
          </span>
          <span className="chantier-sheet-line__progress">
            <span
              className="chantier-sheet-line__track"
              style={{ background: IOS_SYSTEM_FILL }}
              aria-hidden
            >
              {chantier.progress >= 3 ? (
                <span
                  className="chantier-sheet-line__fill"
                  style={{ width: `${barPct}%`, background: barFill }}
                />
              ) : null}
            </span>
            <span className="chantier-sheet-line__pct">{chantier.progress} %</span>
          </span>
        </span>
        <ChevronRight
          className="chantier-sheet-line__chevron"
          size={14}
          strokeWidth={2.5}
          aria-hidden
        />
      </button>
    </li>
  );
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
    return (
      <ChantierRecallRow
        chantier={chantier}
        distanceLabel={distanceLabel}
        onClick={onClick}
        rowRef={rowRef}
      />
    );
  }

  const { members } = useTeam();
  const [barPct, setBarPct] = useState(0);

  const barColor = progressBarFillColor(getStatus(chantier));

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
            background: IOS_SYSTEM_FILL,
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