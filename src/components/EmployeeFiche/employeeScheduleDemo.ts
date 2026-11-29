/** RDV de démo liés aux salariés — à retirer quand l’API sera branchée. */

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

type DemoSlot = {
  employeeId: string;
  weekDayOffset: number;
  start: string;
  end: string;
  client: string;
  address: string;
  type: ScheduleAppointmentType;
};

const DEMO_SLOTS: DemoSlot[] = [
  {
    employeeId: "demo-lucas-martin",
    weekDayOffset: 0,
    start: "09:00",
    end: "12:00",
    client: "Isabelle Roche",
    address: "12 rue des Lilas, Lyon",
    type: "chantier",
  },
  {
    employeeId: "demo-lucas-martin",
    weekDayOffset: 2,
    start: "14:00",
    end: "16:30",
    client: "Julien Morel",
    address: "8 avenue Jean Jaurès, Villeurbanne",
    type: "chantier",
  },
  {
    employeeId: "demo-sarah-benali",
    weekDayOffset: 1,
    start: "10:00",
    end: "11:30",
    client: "Karim Haddad",
    address: "3 impasse du Moulin, Caluire",
    type: "depannage",
  },
  {
    employeeId: "demo-sarah-benali",
    weekDayOffset: 4,
    start: "08:30",
    end: "12:00",
    client: "Sophie Bernard",
    address: "5 rue Garibaldi, Lyon",
    type: "depannage",
  },
  {
    employeeId: "demo-thomas-garnier",
    weekDayOffset: 3,
    start: "09:00",
    end: "10:30",
    client: "Claire Dubois",
    address: "17 quai Perrache, Lyon",
    type: "devis",
  },
  {
    employeeId: "demo-thomas-garnier",
    weekDayOffset: 5,
    start: "15:00",
    end: "17:00",
    client: "Marc Legrand",
    address: "22 cours Vitton, Lyon",
    type: "devis",
  },
  {
    employeeId: "demo-enzo-petit",
    weekDayOffset: 2,
    start: "14:00",
    end: "17:00",
    client: "Paul Garnier",
    address: "4 place Bellecour, Lyon",
    type: "chantier",
  },
  {
    employeeId: "demo-enzo-petit",
    weekDayOffset: 6,
    start: "09:00",
    end: "11:00",
    client: "Léa Bonnet",
    address: "9 rue Sully, Villeurbanne",
    type: "chantier",
  },
];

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

export function buildDemoAppointments(
  today: Date,
  weekOffset: number,
): ScheduleAppointment[] {
  const weekStart = startOfWeekMonday(today, weekOffset);
  return DEMO_SLOTS.map((slot, index) => {
    const day = addDays(weekStart, slot.weekDayOffset);
    return {
      id: `${slot.employeeId}-w${weekOffset}-${index}`,
      employeeId: slot.employeeId,
      date: dateKey(day),
      start: slot.start,
      end: slot.end,
      client: slot.client,
      address: slot.address,
      type: slot.type,
    };
  });
}

export function weekDayKeys(today: Date, weekOffset: number): string[] {
  const start = startOfWeekMonday(today, weekOffset);
  return Array.from({ length: 7 }, (_, i) => dateKey(addDays(start, i)));
}