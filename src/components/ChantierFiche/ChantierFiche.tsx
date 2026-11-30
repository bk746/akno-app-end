import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  Camera,
  ChevronRight,
  MapPin,
  Navigation,
  Phone,
  Receipt,
  Share,
  X,
} from "lucide-react";
import { PushPage } from "../PushPage/PushPage";
import { EmployeeFiche } from "../EmployeeFiche/EmployeeFiche";
import {
  CHANTIER_STATUS_COLOR,
  useChantiers,
  type Chantier,
} from "../../store/chantiers";
import {
  memberFullName,
  memberInitials,
  useTeam,
  type TeamMember,
} from "../../store/team";

function formatRange(start: string, end: string) {
  const fmt = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  return `${fmt(start)} → ${fmt(end)}`;
}

function openMaps(address: string) {
  const q = encodeURIComponent(address.trim());
  if (!q) return;
  window.open(`https://maps.apple.com/?q=${q}`, "_blank", "noopener,noreferrer");
}

function callPhone(phone: string) {
  const tel = phone.replace(/\s/g, "");
  if (!tel) return;
  window.location.href = `tel:${tel}`;
}

function shareChantier(c: Chantier) {
  const text = [c.title, c.client, c.address].filter(Boolean).join("\n");
  if (navigator.share) {
    navigator.share({ title: c.title, text }).catch(() => {});
    return;
  }
  navigator.clipboard?.writeText(text).catch(() => {});
}

const STATUS_BG: Record<Chantier["status"], string> = {
  "En cours": "rgba(255, 149, 0, 0.12)",
  "À venir": "rgba(0, 122, 255, 0.12)",
  Terminé: "rgba(52, 199, 89, 0.12)",
};

const roundBtn: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 32,
  height: 32,
  padding: 0,
  border: "none",
  borderRadius: "50%",
  background: "rgba(120, 120, 128, 0.12)",
  color: "#3C3C43",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

const groupStyle: CSSProperties = {
  margin: "0 16px 20px",
  borderRadius: 12,
  background: "#FFFFFF",
  overflow: "hidden",
};

const groupLabel: CSSProperties = {
  margin: "0 32px 6px",
  fontSize: 13,
  color: "#6E6E73",
  textTransform: "uppercase",
  letterSpacing: 0.2,
};

export type ChantierFicheProps = {
  chantier: Chantier;
  onOpenEmployee: (member: TeamMember) => void;
  onClose: () => void;
  onHeaderPointerDown?: (e: ReactPointerEvent<HTMLDivElement>) => void;
};

export function ChantierFiche({
  chantier: c,
  onOpenEmployee,
  onClose,
  onHeaderPointerDown,
}: ChantierFicheProps) {
  const { members } = useTeam();
  const color = CHANTIER_STATUS_COLOR[c.status];
  const addr = c.address.trim();
  const notes = c.notes.trim();
  const rawPhone = c.phone.replace(/\s/g, "");
  const pct = Math.min(100, Math.max(0, c.progress));
  const team = c.employeeIds
    .map((id) => members.find((m) => m.id === id))
    .filter((m): m is TeamMember => !!m);

  const [barPct, setBarPct] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setBarPct(pct));
    return () => cancelAnimationFrame(id);
  }, [pct]);

  const noop = () => {};

  const actions: {
    I: typeof Navigation;
    l: string;
    tint: string;
    on?: () => void;
  }[] = [
    {
      I: Navigation,
      l: "Itinéraire",
      tint: "#007AFF",
      on: addr ? () => openMaps(addr) : undefined,
    },
    {
      I: Phone,
      l: "Appeler",
      tint: "#34C759",
      on: rawPhone ? () => callPhone(c.phone) : undefined,
    },
    { I: Receipt, l: "Devis", tint: "#FF9500", on: noop },
    { I: Camera, l: "Photos", tint: "#AF52DE", on: noop },
  ];

  return (
    <div style={{ background: "#FFFFFF", minHeight: "100%" }}>
      <div style={{ padding: "0 16px 16px" }}>
        <div
          onPointerDown={onHeaderPointerDown}
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 10,
            touchAction: onHeaderPointerDown ? "none" : undefined,
          }}
        >
          <h2
            style={{
              flex: 1,
              minWidth: 0,
              margin: 0,
              fontSize: 22,
              fontWeight: 700,
              lineHeight: 1.2,
              color: "#000",
            }}
          >
            {c.title}
          </h2>
          <button
            type="button"
            style={roundBtn}
            aria-label="Partager"
            onClick={() => shareChantier(c)}
          >
            <Share size={16} strokeWidth={2.2} aria-hidden />
          </button>
          <button
            type="button"
            style={roundBtn}
            aria-label="Fermer"
            onClick={onClose}
          >
            <X size={17} strokeWidth={2.5} aria-hidden />
          </button>
        </div>

        {addr ? (
          <p
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              margin: "6px 0 0",
              fontSize: 15,
              lineHeight: 1.3,
              color: "#6E6E73",
            }}
          >
            <MapPin size={14} strokeWidth={2.2} aria-hidden style={{ flex: "none" }} />
            {addr}
          </p>
        ) : null}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginTop: 14,
          }}
        >
          <span
            style={{
              flex: "none",
              padding: "4px 8px",
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 600,
              color,
              background: STATUS_BG[c.status],
            }}
          >
            {c.status}
          </span>
          <div
            aria-hidden
            style={{
              flex: 1,
              height: 6,
              borderRadius: 3,
              background: "rgba(120, 120, 128, 0.16)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${barPct}%`,
                borderRadius: 3,
                background: color,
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
            {c.progress} %
          </span>
        </div>

        {team.length > 0 ? (
          <div
            style={{ display: "flex", alignItems: "center", marginTop: 16 }}
            aria-label="Équipe"
          >
            {team.map((m, i) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onOpenEmployee(m)}
                aria-label={memberFullName(m)}
                style={{
                  position: "relative",
                  zIndex: team.length - i,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 28,
                  height: 28,
                  marginLeft: i === 0 ? 0 : -8,
                  padding: 0,
                  border: "2px solid #FFFFFF",
                  borderRadius: "50%",
                  background: m.color,
                  color: "#FFFFFF",
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: "pointer",
                  boxSizing: "border-box",
                }}
              >
                {memberInitials(m)}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div style={{ background: "#F2F2F7", padding: "20px 0 140px" }}>
        <div style={groupStyle}>
          {actions.map(({ I, l, tint, on }, i) => (
            <ActionRow
              key={l}
              icon={<I size={17} strokeWidth={2.3} color="#FFFFFF" aria-hidden />}
              label={l}
              tint={tint}
              onClick={on}
              last={i === actions.length - 1}
            />
          ))}
        </div>

        <p style={groupLabel}>Détails</p>
        <div style={groupStyle}>
          <Row label="Client" value={c.client} />
          {addr ? (
            <Row label="Adresse" value={addr} onClick={() => openMaps(addr)} />
          ) : null}
          <Row label="Dates" value={formatRange(c.startDate, c.endDate)} />
          {rawPhone ? (
            <Row
              label="Téléphone"
              value={c.phone}
              onClick={() => callPhone(c.phone)}
            />
          ) : null}
        </div>

        <p style={groupLabel}>Équipe</p>
        <div style={groupStyle}>
          {team.length === 0 ? (
            <Row value="Aucun salarié attribué." muted />
          ) : (
            team.map((m) => (
              <Row
                key={m.id}
                value={memberFullName(m)}
                label={m.role}
                onClick={() => onOpenEmployee(m)}
                leading={
                  <span
                    aria-hidden
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      background: m.color,
                      color: "#FFFFFF",
                      fontSize: 11,
                      fontWeight: 600,
                      flex: "none",
                    }}
                  >
                    {memberInitials(m)}
                  </span>
                }
              />
            ))
          )}
        </div>

        <p style={groupLabel}>Notes</p>
        <div style={groupStyle}>
          <Row value={notes || "Aucune note."} muted={!notes} multiline />
        </div>

        <p style={groupLabel}>Historique</p>
        <div style={groupStyle}>
          <Row value="Aucun historique pour l'instant." muted />
        </div>
      </div>
    </div>
  );
}

const ACTION_ICON_PX = 29;
const ACTION_ROW_INSET_PX = 16;
const ACTION_ICON_GAP_PX = 12;

function ActionRow({
  icon,
  label,
  tint,
  onClick,
  last,
}: {
  icon: ReactNode;
  label: string;
  tint: string;
  onClick?: () => void;
  last: boolean;
}) {
  const [pressed, setPressed] = useState(false);
  const release = () => setPressed(false);
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      onPointerDown={() => onClick && setPressed(true)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      style={{
        display: "flex",
        alignItems: "center",
        gap: ACTION_ICON_GAP_PX,
        width: "100%",
        minHeight: 44,
        margin: 0,
        padding: `0 0 0 ${ACTION_ROW_INSET_PX}px`,
        border: "none",
        background: pressed ? "#E5E5EA" : "transparent",
        textAlign: "left",
        boxSizing: "border-box",
        fontFamily: "inherit",
        opacity: onClick ? 1 : 0.4,
        cursor: onClick ? "pointer" : "default",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span
        aria-hidden
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flex: "none",
          width: ACTION_ICON_PX,
          height: ACTION_ICON_PX,
          borderRadius: 7,
          background: tint,
        }}
      >
        {icon}
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          alignSelf: "stretch",
          display: "flex",
          alignItems: "center",
          gap: 8,
          minHeight: 44,
          paddingRight: ACTION_ROW_INSET_PX,
          borderBottom: last ? "none" : "0.5px solid #C6C6C8",
          boxSizing: "border-box",
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 17,
            lineHeight: 1.3,
            color: "#000",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {label}
        </span>
        <ChevronRight size={18} strokeWidth={2} color="#C7C7CC" aria-hidden />
      </span>
    </button>
  );
}

function Row({
  label,
  value,
  onClick,
  muted,
  multiline,
  leading,
}: {
  label?: string;
  value: string;
  onClick?: () => void;
  muted?: boolean;
  multiline?: boolean;
  leading?: ReactNode;
}) {
  const content = (
    <>
      {leading}
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        {label ? (
          <span style={{ fontSize: 13, color: "#6E6E73" }}>{label}</span>
        ) : null}
        <span
          style={{
            fontSize: 17,
            lineHeight: 1.3,
            color: muted ? "#8E8E93" : onClick ? "#007AFF" : "#000",
            whiteSpace: multiline ? "pre-wrap" : undefined,
          }}
        >
          {value}
        </span>
      </span>
      {onClick ? (
        <ChevronRight size={18} strokeWidth={2} color="#C7C7CC" aria-hidden />
      ) : null}
    </>
  );
  const style: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: "100%",
    minHeight: 44,
    margin: 0,
    padding: "10px 16px",
    border: "none",
    borderBottom: "0.5px solid rgba(60, 60, 67, 0.16)",
    background: "transparent",
    textAlign: "left",
    boxSizing: "border-box",
    fontFamily: "inherit",
  };
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      style={{ ...style, cursor: "pointer", WebkitTapHighlightColor: "transparent" }}
    >
      {content}
    </button>
  ) : (
    <div style={style}>{content}</div>
  );
}

type ChantierFicheState = {
  open: (id: string) => void;
  close: () => void;
  chantier: Chantier | null;
  openEmployee: (member: TeamMember) => void;
};

const ChantierFicheContext = createContext<ChantierFicheState>({
  open: () => {},
  close: () => {},
  chantier: null,
  openEmployee: () => {},
});

export function useOpenChantierFiche() {
  return useContext(ChantierFicheContext).open;
}

export function useChantierFiche() {
  return useContext(ChantierFicheContext);
}

export function ChantierFicheProvider({ children }: { children: ReactNode }) {
  const { chantiers } = useChantiers();
  const { members } = useTeam();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [employee, setEmployee] = useState<TeamMember | null>(null);

  const chantier = useMemo(
    () =>
      selectedId ? chantiers.find((c) => c.id === selectedId) ?? null : null,
    [chantiers, selectedId],
  );

  const open = useCallback(
    (id: string) => {
      if (chantiers.some((c) => c.id === id)) setSelectedId(id);
    },
    [chantiers],
  );

  const close = useCallback(() => setSelectedId(null), []);

  const value = useMemo(
    () => ({ open, close, chantier, openEmployee: setEmployee }),
    [open, close, chantier],
  );

  const employeeMember = employee
    ? members.find((m) => m.id === employee.id) ?? employee
    : null;

  return (
    <ChantierFicheContext.Provider value={value}>
      {children}
      <PushPage
        open={!!employeeMember}
        onClose={() => setEmployee(null)}
        title=""
        transparentHeader
      >
        {employeeMember ? (
          <EmployeeFiche
            member={employeeMember}
            onClose={() => setEmployee(null)}
          />
        ) : null}
      </PushPage>
    </ChantierFicheContext.Provider>
  );
}
