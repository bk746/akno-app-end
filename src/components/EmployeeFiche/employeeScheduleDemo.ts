/** Utilitaires planning employé (données RDV via Supabase / agenda). */

export type ScheduleAppointmentType = "devis" | "chantier" | "depannage";

export type ScheduleAppointment = {
  id: string;
  employeeId: string;
  date: string;
  start: string;
  end: string;
  client: string;
  address: string;
  type: ScheduleAppointmentType;
  /** Objet du RDV (affiché en premier dans l'emploi du temps). */
  subject?: string;
};

const TYPE_COLOR: Record<ScheduleAppointmentType, string> = {
  devis: "#007AFF",
  chantier: "#FF9500",
  depannage: "#FF3B30",
};

const TYPE_LABEL: Record<ScheduleAppointmentType, string> = {
  devis: "Devis",
  chantier: "Chantier",
  depannage: "Dépannage",
};

export { TYPE_COLOR, TYPE_LABEL };

function startOfWeekMonday(anchor: Date, weekOffset: number): Date {
  const d = new Date(anchor);
  d.setDate(d.getDate() + weekOffset * 7);
  const w = d.getDay();
  const delta = w === 0 ? -6 : 1 - w;
  d.setDate(d.getDate() + delta);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function dateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function appointmentDurationHours(start: string, end: string): number {
  return Math.max(0, (parseMinutes(end) - parseMinutes(start)) / 60);
}

export function weekDayKeys(today: Date, weekOffset: number): string[] {
  const weekStart = startOfWeekMonday(today, weekOffset);
  return Array.from({ length: 7 }, (_, i) => dateKey(addDays(weekStart, i)));
}