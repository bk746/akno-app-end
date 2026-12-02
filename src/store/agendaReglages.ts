export type WeekdayId =
  | "lun"
  | "mar"
  | "mer"
  | "jeu"
  | "ven"
  | "sam"
  | "dim";

export type DaySchedule = {
  open: boolean;
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  lunchBreak: boolean;
  lunchStartHour: number;
  lunchStartMinute: number;
  lunchEndHour: number;
  lunchEndMinute: number;
};

export type ClosedPeriod = {
  id: string;
  from: string;
  to: string;
};

export type DefaultDurationMinutes = 30 | 60 | 90 | 120 | 240;

export type TravelTimeMinutes = 15 | 30 | 45 | 60;

export type MinBookingDelay = "none" | "2h" | "veille" | "48h";

export type ZoneMode = "radius" | "cities";

export type NotifyBeforeMinutes = "none" | 30 | 60 | 120;

export type AgendaReglages = {
  horaires: {
    days: Record<WeekdayId, DaySchedule>;
    closedPeriods: ClosedPeriod[];
  };
  rendezVous: {
    defaultDuration: DefaultDurationMinutes;
    travelTime: TravelTimeMinutes;
    minDelay: MinBookingDelay;
    maxPerDay: number;
  };
  zone: {
    mode: ZoneMode;
    radiusKm: number;
    cities: string[];
  };
  rappels: {
    smsVeille: boolean;
    notifyBefore: NotifyBeforeMinutes;
  };
  calendrier: {
    syncIphone: boolean;
  };
};

export const AGENDA_REGLAGES_STORAGE_KEY = "akno.agenda.reglages.v1";

export const WEEKDAY_ORDER: WeekdayId[] = [
  "lun",
  "mar",
  "mer",
  "jeu",
  "ven",
  "sam",
  "dim",
];

export const WEEKDAY_LABEL: Record<WeekdayId, string> = {
  lun: "Lundi",
  mar: "Mardi",
  mer: "Mercredi",
  jeu: "Jeudi",
  ven: "Vendredi",
  sam: "Samedi",
  dim: "Dimanche",
};

export const WEEKDAY_SHORT: Record<WeekdayId, string> = {
  lun: "Lun",
  mar: "Mar",
  mer: "Mer",
  jeu: "Jeu",
  ven: "Ven",
  sam: "Sam",
  dim: "Dim",
};

export const DURATION_LABEL: Record<DefaultDurationMinutes, string> = {
  30: "30 min",
  60: "1 h",
  90: "1 h 30",
  120: "2 h",
  240: "Demi-journée",
};

export const TRAVEL_TIME_LABEL: Record<TravelTimeMinutes, string> = {
  15: "15 min",
  30: "30 min",
  45: "45 min",
  60: "1 h",
};

export const MIN_DELAY_LABEL: Record<MinBookingDelay, string> = {
  none: "Aucun",
  "2h": "2 h",
  veille: "La veille",
  "48h": "48 h",
};

export const NOTIFY_BEFORE_LABEL: Record<NotifyBeforeMinutes, string> = {
  none: "Non",
  30: "30 min",
  60: "1 h",
  120: "2 h",
};

function defaultDay(
  open: boolean,
  startHour: number,
  endHour: number,
): DaySchedule {
  return {
    open,
    startHour,
    startMinute: 0,
    endHour,
    endMinute: 0,
    lunchBreak: false,
    lunchStartHour: 12,
    lunchStartMinute: 0,
    lunchEndHour: 14,
    lunchEndMinute: 0,
  };
}

export const DEFAULT_AGENDA_REGLAGES: AgendaReglages = {
  horaires: {
    days: {
      lun: defaultDay(true, 8, 18),
      mar: defaultDay(true, 8, 18),
      mer: defaultDay(true, 8, 18),
      jeu: defaultDay(true, 8, 18),
      ven: defaultDay(true, 8, 18),
      sam: defaultDay(false, 8, 12),
      dim: defaultDay(false, 8, 12),
    },
    closedPeriods: [],
  },
  rendezVous: {
    defaultDuration: 60,
    travelTime: 30,
    minDelay: "veille",
    maxPerDay: 6,
  },
  zone: {
    mode: "radius",
    radiusKm: 30,
    cities: ["Annecy", "La Roche-sur-Foron", "Cluses", "Sallanches", "Passy"],
  },
  rappels: {
    smsVeille: true,
    notifyBefore: 30,
  },
  calendrier: {
    syncIphone: false,
  },
};

export function formatHourMinute(h: number, m: number): string {
  if (m === 0) return `${h} h`;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

export function formatHorairesSummary(
  days: Record<WeekdayId, DaySchedule>,
): string {
  const openDays = WEEKDAY_ORDER.filter((d) => days[d].open);
  if (openDays.length === 0) return "Fermé";
  const ref = days[openDays[0]!]!;
  const uniform = openDays.every(
    (d) =>
      days[d].startHour === ref.startHour &&
      days[d].startMinute === ref.startMinute &&
      days[d].endHour === ref.endHour &&
      days[d].endMinute === ref.endMinute,
  );
  if (!uniform) return `${openDays.length} jours`;
  let range: string;
  if (
    openDays.length === 5 &&
    openDays[0] === "lun" &&
    openDays[4] === "ven"
  ) {
    range = "Lun–Ven";
  } else if (openDays.length === 1) {
    range = WEEKDAY_SHORT[openDays[0]!]!;
  } else {
    range = `${WEEKDAY_SHORT[openDays[0]!]!}–${WEEKDAY_SHORT[openDays[openDays.length - 1]!]!}`;
  }
  return `${range} ${formatHourMinute(ref.startHour, ref.startMinute)}–${formatHourMinute(ref.endHour, ref.endMinute)}`;
}

export function formatZoneSummary(zone: AgendaReglages["zone"]): string {
  if (zone.mode === "radius") return `${zone.radiusKm} km`;
  const n = zone.cities.filter((c) => c.trim()).length;
  return `${n} ville${n > 1 ? "s" : ""}`;
}

function migrate(raw: unknown): AgendaReglages | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const base = cloneAgendaReglages(DEFAULT_AGENDA_REGLAGES);
  try {
    if (o.horaires && typeof o.horaires === "object") {
      const h = o.horaires as Record<string, unknown>;
      if (h.days && typeof h.days === "object") {
        for (const id of WEEKDAY_ORDER) {
          const d = (h.days as Record<string, unknown>)[id];
          if (d && typeof d === "object") Object.assign(base.horaires.days[id], d);
        }
      }
      if (Array.isArray(h.closedPeriods)) {
        base.horaires.closedPeriods = h.closedPeriods.filter(
          (p) => p && typeof p === "object",
        ) as ClosedPeriod[];
      }
    }
    if (o.rendezVous && typeof o.rendezVous === "object") {
      Object.assign(base.rendezVous, o.rendezVous);
      base.rendezVous.maxPerDay = Math.min(
        10,
        Math.max(1, Number(base.rendezVous.maxPerDay) || 6),
      );
    }
    if (o.zone && typeof o.zone === "object") {
      const z = o.zone as AgendaReglages["zone"];
      base.zone = {
        ...base.zone,
        ...z,
        cities: Array.isArray(z.cities) ? [...z.cities] : base.zone.cities,
        radiusKm: Math.max(1, Number(z.radiusKm) || 30),
      };
    }
    if (o.rappels && typeof o.rappels === "object") {
      Object.assign(base.rappels, o.rappels);
    }
    if (o.calendrier && typeof o.calendrier === "object") {
      Object.assign(base.calendrier, o.calendrier);
    }
    return base;
  } catch {
    return null;
  }
}

export function readAgendaReglages(): AgendaReglages {
  try {
    const raw = localStorage.getItem(AGENDA_REGLAGES_STORAGE_KEY);
    if (!raw) return cloneAgendaReglages(DEFAULT_AGENDA_REGLAGES);
    return (
      migrate(JSON.parse(raw)) ??
      cloneAgendaReglages(DEFAULT_AGENDA_REGLAGES)
    );
  } catch {
    return cloneAgendaReglages(DEFAULT_AGENDA_REGLAGES);
  }
}

export function saveAgendaReglages(settings: AgendaReglages): void {
  try {
    localStorage.setItem(AGENDA_REGLAGES_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* quota */
  }
}

export function cloneAgendaReglages(
  base: AgendaReglages = readAgendaReglages(),
): AgendaReglages {
  const days = {} as Record<WeekdayId, DaySchedule>;
  for (const id of WEEKDAY_ORDER) {
    days[id] = { ...base.horaires.days[id] };
  }
  return {
    horaires: {
      days,
      closedPeriods: base.horaires.closedPeriods.map((p) => ({ ...p })),
    },
    rendezVous: { ...base.rendezVous },
    zone: {
      ...base.zone,
      cities: [...base.zone.cities],
    },
    rappels: { ...base.rappels },
    calendrier: { ...base.calendrier },
  };
}

export function applyAgendaReglages(
  next: AgendaReglages,
  persist = true,
): AgendaReglages {
  const cloned = cloneAgendaReglages(next);
  if (persist) saveAgendaReglages(cloned);
  return cloned;
}

export function newClosedPeriodId(): string {
  return `closed-${Date.now().toString(36)}`;
}