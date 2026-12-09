import { MapPin } from "lucide-react";
import { memberInitials, useTeam } from "../../store/team";
import { appointmentCardTypeLabel } from "../../store/appointments";

export type WeekAppointmentType = "devis" | "chantier" | "depannage";

export type WeekAppointment = {
  id: string;
  date: string;
  start: string;
  end: string;
  client: string;
  address: string;
  type: WeekAppointmentType;
  employeeId?: string | null;
  bookingSource?: string | null;
};

export const WEEK_TYPE_COLOR: Record<WeekAppointmentType, string> = {
  devis: "#007AFF",
  chantier: "#FF9500",
  depannage: "#FF3B30",
};

export const WEEK_TYPE_LABEL: Record<WeekAppointmentType, string> = {
  devis: "Devis",
  chantier: "Chantier",
  depannage: "Dépannage",
};

type WeekAppointmentCardProps = {
  rdv: WeekAppointment;
  inProgress?: boolean;
  onOpen?: () => void;
};

export function WeekAppointmentCard({
  rdv,
  inProgress = false,
  onOpen,
}: WeekAppointmentCardProps) {
  const color = WEEK_TYPE_COLOR[rdv.type];
  const { members } = useTeam();
  const assignee = rdv.employeeId
    ? members.find((m) => m.id === rdv.employeeId)
    : undefined;

  return (
    <li
      className={`agenda-day__card${inProgress ? " agenda-day__card--live" : ""}`}
      style={
        inProgress ? ({ "--rdv-accent": color } as React.CSSProperties) : undefined
      }
      onClick={onOpen}
    >
      <span
        className="agenda-day__card-bar"
        style={{ background: color }}
        aria-hidden
      />
      <div className="agenda-day__card-body">
        {assignee && (
          <span
            className="agenda-day__card-assignee"
            style={{ background: assignee.color }}
            aria-hidden
          >
            {memberInitials(assignee)}
          </span>
        )}
        <div className="agenda-day__card-top">
          <p className="agenda-day__card-time">
            {rdv.start} – {rdv.end}
          </p>
          {inProgress && (
            <span
              className="agenda-day__live-badge"
              style={{ color, borderColor: color }}
            >
              En cours
            </span>
          )}
        </div>
        <p className="agenda-day__card-client">{rdv.client}</p>
        <p className="agenda-day__card-address">
          <MapPin
            className="agenda-day__card-pin"
            size={14}
            strokeWidth={2}
            aria-hidden
          />
          {rdv.address}
        </p>
        <span
          className="agenda-day__type-pill"
          style={{
            color,
            background: `color-mix(in srgb, ${color} 14%, transparent)`,
          }}
        >
          {appointmentCardTypeLabel(rdv.type, rdv.bookingSource)}
        </span>
      </div>
    </li>
  );
}