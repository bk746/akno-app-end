export const SETUP_DAY_IDS = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"] as const;
export type SetupDayId = (typeof SETUP_DAY_IDS)[number];

export const SETUP_DAY_LABELS: Record<SetupDayId, string> = {
  lun: "Lundi",
  mar: "Mardi",
  mer: "Mercredi",
  jeu: "Jeudi",
  ven: "Vendredi",
  sam: "Samedi",
  dim: "Dimanche",
};

export const SETUP_DAY_PILL_LABELS: Record<SetupDayId, string> = {
  lun: "L",
  mar: "M",
  mer: "M",
  jeu: "J",
  ven: "V",
  sam: "S",
  dim: "D",
};

export type SetupDayHours = { id: SetupDayId; open: boolean; start: string; end: string };

export function defaultSetupHours(): SetupDayHours[] {
  return SETUP_DAY_IDS.map((id) => ({
    id,
    open: id !== "sam" && id !== "dim",
    start: "08:00",
    end: "18:00",
  }));
}

export function parseSetupHours(raw: Record<string, unknown> | null): SetupDayHours[] | null {
  if (!raw || SETUP_DAY_IDS.every((id) => !(id in raw))) return null;
  return SETUP_DAY_IDS.map((id) => {
    const value = raw[id];
    if (Array.isArray(value) && value.length >= 2) {
      const start = String(value[0] ?? "08:00");
      const end = String(value[1] ?? "18:00");
      return { id, open: true, start, end };
    }
    return { id, open: false, start: "08:00", end: "18:00" };
  });
}

export function serializeSetupHours(
  days: SetupDayHours[],
): Record<SetupDayId, [string, string] | null> {
  const out = {} as Record<SetupDayId, [string, string] | null>;
  for (const day of days) {
    out[day.id] = day.open ? [day.start || "08:00", day.end || "18:00"] : null;
  }
  return out;
}

export function pickCommonHours(days: SetupDayHours[]): { start: string; end: string } {
  const open = days.filter((day) => day.open);
  const ref = open[0];
  return {
    start: ref?.start || "08:00",
    end: ref?.end || "18:00",
  };
}

/** Horaires de début/fin différents entre jours ouverts. */
export function hoursVaryByDay(days: SetupDayHours[]): boolean {
  const open = days.filter((day) => day.open);
  if (open.length <= 1) return false;
  const { start, end } = open[0]!;
  return open.some((day) => day.start !== start || day.end !== end);
}

export function describeSetupHours(days: SetupDayHours[]): string {
  return days
    .map((day) =>
      day.open
        ? `${SETUP_DAY_LABELS[day.id]} ${day.start.replace(":", " h ")}-${day.end.replace(":", " h ")}`
        : `${SETUP_DAY_LABELS[day.id]} fermé`,
    )
    .join(", ");
}