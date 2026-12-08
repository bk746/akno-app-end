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

export function describeSetupHours(days: SetupDayHours[]): string {
  return days
    .map((day) =>
      day.open
        ? `${SETUP_DAY_LABELS[day.id]} ${day.start.replace(":", " h ")}-${day.end.replace(":", " h ")}`
        : `${SETUP_DAY_LABELS[day.id]} fermé`,
    )
    .join(", ");
}