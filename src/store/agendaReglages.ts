import { getAuthUser, supabase } from "../lib/supabase";
import { createSyncedSaver, withArtisanWriteLock } from "../lib/syncedSave";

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
    // AD-51 · plus de villes de démonstration.
    cities: [],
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

/* AD-97 · Une plage horaire finit toujours après son début (comme le sélecteur d'heures iOS) :
   une fin antérieure ou égale au début est poussée à début + 30 min. Sert aussi à corriger
   les horaires déjà enregistrés de travers (ex. 18:15–18:00), qui sont réécrits proprement
   au prochain enregistrement. */
export const MIN_TIME_RANGE_MINUTES = 30;
const LAST_MINUTE_OF_DAY = 23 * 60 + 45;

export function fixTimeRange(
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number,
): { startHour: number; startMinute: number; endHour: number; endMinute: number } {
  let start = startHour * 60 + startMinute;
  let end = endHour * 60 + endMinute;
  if (end > start) return { startHour, startMinute, endHour, endMinute };
  end = start + MIN_TIME_RANGE_MINUTES;
  if (end > LAST_MINUTE_OF_DAY) {
    end = LAST_MINUTE_OF_DAY;
    start = end - MIN_TIME_RANGE_MINUTES;
  }
  return {
    startHour: Math.floor(start / 60),
    startMinute: start % 60,
    endHour: Math.floor(end / 60),
    endMinute: end % 60,
  };
}

export function normalizeDaySchedule(d: DaySchedule): DaySchedule {
  const day = fixTimeRange(d.startHour, d.startMinute, d.endHour, d.endMinute);
  const lunch = fixTimeRange(
    d.lunchStartHour,
    d.lunchStartMinute,
    d.lunchEndHour,
    d.lunchEndMinute,
  );
  return {
    ...d,
    ...day,
    lunchStartHour: lunch.startHour,
    lunchStartMinute: lunch.startMinute,
    lunchEndHour: lunch.endHour,
    lunchEndMinute: lunch.endMinute,
  };
}

function normalizeAllDays(r: AgendaReglages): void {
  for (const id of WEEKDAY_ORDER) {
    const d = r.horaires.days[id];
    if (d) r.horaires.days[id] = normalizeDaySchedule(d);
  }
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
    normalizeAllDays(base);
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
  normalizeAllDays(cloned);
  if (persist) {
    saveAgendaReglages(cloned);
    scheduleAgendaServerSave(cloned);
  }
  return cloned;
}

/* ── AD-51 · Réglages Agenda ↔ artisans.horaires + reception_config.agenda ──
   horaires et reception_config.agenda sont lus par la réceptionniste et la prise de RDV en ligne :
   on y écrit les valeurs compatibles (agendaFromRaw), et la copie exacte dans reception_config.agenda_reglages. */

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const hhmm = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
function parseHHMM(v: unknown): [number, number] | null {
  const m = typeof v === "string" ? /^(\d{1,2}):(\d{2})$/.exec(v.trim()) : null;
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h >= 0 && h <= 23 && min >= 0 && min <= 59 ? [h, min] : null;
}

export function agendaReglagesPatch(r: AgendaReglages, prevReceptionConfig: unknown): Json {
  const horaires: Json = {};
  for (const id of WEEKDAY_ORDER) {
    const d = r.horaires.days[id];
    horaires[id] = d.open ? [hhmm(d.startHour, d.startMinute), hhmm(d.endHour, d.endMinute)] : null;
  }
  const rc: Json = isObj(prevReceptionConfig) ? { ...prevReceptionConfig } : {};
  const prevAgenda = isObj(rc.agenda) ? rc.agenda : {};
  const rv = r.rendezVous;
  const lunchDay = WEEKDAY_ORDER.map((id) => r.horaires.days[id]).find((d) => d.open && d.lunchBreak);
  rc.agenda = {
    ...prevAgenda,
    duree: rv.defaultDuration === 240 ? 120 : rv.defaultDuration,
    trajet: rv.travelTime === 60 ? 45 : rv.travelTime,
    max_jour: Math.min(24, Math.max(1, Math.round(rv.maxPerDay) || 1)),
    delai: rv.minDelay === "48h" ? "48h" : rv.minDelay === "veille" ? "lendemain" : "2h",
    pause: lunchDay
      ? { on: true, start: hhmm(lunchDay.lunchStartHour, lunchDay.lunchStartMinute), end: hhmm(lunchDay.lunchEndHour, lunchDay.lunchEndMinute) }
      : { on: false, start: "12:00", end: "13:30" },
  };
  rc.agenda_reglages = cloneAgendaReglages(r);
  return { horaires, agenda_sms: r.rappels.smsVeille, reception_config: rc };
}

/** Réglages Agenda reconstruits depuis la ligne artisans (horaires et RDV de la réceptionniste font foi). */
export function agendaReglagesFromArtisanRow(row: Json, base: AgendaReglages): AgendaReglages {
  const rc = isObj(row.reception_config) ? row.reception_config : {};
  const next = (isObj(rc.agenda_reglages) ? migrate(rc.agenda_reglages) : null) ?? cloneAgendaReglages(base);
  const h = isObj(row.horaires) ? row.horaires : null;
  if (h && WEEKDAY_ORDER.some((id) => id in h)) {
    for (const id of WEEKDAY_ORDER) {
      const v = h[id];
      const day = next.horaires.days[id];
      const start = Array.isArray(v) ? parseHHMM(v[0]) : null;
      const end = Array.isArray(v) ? parseHHMM(v[1]) : null;
      if (start && end) {
        Object.assign(day, { open: true, startHour: start[0], startMinute: start[1], endHour: end[0], endMinute: end[1] });
      } else {
        day.open = false;
      }
    }
  }
  const a = isObj(rc.agenda) ? rc.agenda : null;
  if (a) {
    const rv = next.rendezVous;
    const duree = Number(a.duree);
    if ([30, 60, 90, 120].includes(duree) && !(rv.defaultDuration === 240 && duree === 120)) rv.defaultDuration = duree as DefaultDurationMinutes;
    const trajet = Number(a.trajet);
    if ([15, 30, 45].includes(trajet) && !(rv.travelTime === 60 && trajet === 45)) rv.travelTime = trajet as TravelTimeMinutes;
    const max = Number(a.max_jour);
    if (Number.isFinite(max) && max >= 1) rv.maxPerDay = Math.min(10, Math.round(max));
    if (a.delai === "48h") rv.minDelay = "48h";
    else if (a.delai === "lendemain") rv.minDelay = "veille";
    else if (a.delai === "2h" && rv.minDelay !== "none") rv.minDelay = "2h";
  }
  if (typeof row.agenda_sms === "boolean") next.rappels.smsVeille = row.agenda_sms;
  normalizeAllDays(next);
  return next;
}

/* AD-97 · écriture différée fiable (arrière-plan, échec réseau, app fermée : voir lib/syncedSave). */
const agendaSaver = createSyncedSaver<AgendaReglages>({
  id: "agenda-reglages",
  save: (r) => saveAgendaReglagesToArtisans(r),
  errorText: "Réglages de l'agenda pas encore enregistrés. Nouvel essai automatique.",
  delayMs: 500,
});

function scheduleAgendaServerSave(r: AgendaReglages) {
  agendaSaver.schedule(r);
}

/** Enregistre en base (lecture-fusion-écriture de reception_config). Renvoie un message d'erreur ou null. */
export async function saveAgendaReglagesToArtisans(r: AgendaReglages): Promise<string | null> {
  const user = await getAuthUser();
  if (!user) return "Session expirée. Reconnecte-toi.";
  return withArtisanWriteLock(async () => {
    const { data, error: readErr } = await supabase.from("artisans").select("reception_config").eq("id", user.id).maybeSingle();
    if (readErr) return "Réglages non enregistrés, réessaie.";
    const patch = agendaReglagesPatch(r, (data as { reception_config?: unknown } | null)?.reception_config);
    const { error } = await supabase.from("artisans").update(patch).eq("id", user.id);
    if (error) return "Réglages non enregistrés, réessaie.";
    return null;
  });
}

/** Recharge les réglages depuis la base (ouverture de Réglages › Agenda). Aucune écriture. */
export async function loadAgendaReglagesFromArtisans(): Promise<AgendaReglages | null> {
  const user = await getAuthUser();
  if (!user) return null;
  /* AD-97 · modification restée non écrite (app fermée ou hors ligne la dernière fois) : on la renvoie
     au lieu de la remplacer par l'ancienne valeur de la base. */
  if (!agendaSaver.busy()) {
    const backup = agendaSaver.readBackup(user.id);
    const restored = backup ? migrate(backup) : null;
    if (restored) {
      saveAgendaReglages(restored);
      agendaSaver.schedule(restored, { immediate: true });
      return restored;
    }
  }
  if (agendaSaver.busy()) return null;
  const { data, error } = await supabase
    .from("artisans")
    .select("horaires, agenda_sms, reception_config")
    .eq("id", user.id)
    .maybeSingle();
  if (error || !data) return null;
  /* AD-96 · une modification attend encore d'être écrite : la base n'est pas à jour, on garde l'écran tel quel. */
  if (agendaSaver.busy()) return null;
  const next = agendaReglagesFromArtisanRow(data as Json, readAgendaReglages());
  saveAgendaReglages(next);
  return next;
}

export function newClosedPeriodId(): string {
  return `closed-${Date.now().toString(36)}`;
}