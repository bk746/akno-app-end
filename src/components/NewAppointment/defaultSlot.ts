import { hmToMinutes, parisDateKey, parisTimeHm } from "../../store/appointments";
import { readAgendaReglages, WEEKDAY_ORDER } from "../../store/agendaReglages";

/* AD-99 · Créneau proposé à l'ouverture de « Nouveau rendez-vous » :
   prochain quart d'heure + durée par défaut des réglages Agenda (1 h sans réglage).
   Si la fin dépasse minuit, on propose le lendemain à l'ouverture de l'agenda (08:00 sans horaires). */

const QUARTER = 15;
/** Dernière heure sélectionnable dans la roue (23:45). */
export const LAST_SLOT_MINUTE = 23 * 60 + 45;
const FALLBACK_OPENING = 8 * 60;

export function minutesToHm(total: number): string {
  const t = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10);
}

function defaultDurationMinutes(): number {
  const d = readAgendaReglages().rendezVous.defaultDuration;
  return typeof d === "number" && d >= QUARTER ? d : 60;
}

/** Fin = début + durée, jamais au-delà de 23:45 (la roue ne propose pas minuit). */
export function endAfterStart(start: string, minutes: number = 60): string {
  const s = hmToMinutes(start);
  if (!Number.isFinite(s)) return "10:00";
  return minutesToHm(Math.min(s + minutes, LAST_SLOT_MINUTE));
}

/** Premier créneau d'un jour : heure d'ouverture des réglages Agenda, sinon 08:00. */
export function slotOnDayAtOpening(date: string): { date: string; start: string; end: string } {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
  const id = WEEKDAY_ORDER[(dow + 6) % 7]!;
  const sched = readAgendaReglages().horaires.days[id];
  let start = FALLBACK_OPENING;
  if (sched?.open) {
    const opening = sched.startHour * 60 + sched.startMinute;
    start = Math.ceil(opening / QUARTER) * QUARTER;
  }
  if (start > LAST_SLOT_MINUTE - QUARTER) start = FALLBACK_OPENING;
  const startHm = minutesToHm(start);
  return { date, start: startHm, end: endAfterStart(startHm, defaultDurationMinutes()) };
}

export function defaultAppointmentSlot(now: Date = new Date()): {
  date: string;
  start: string;
  end: string;
} {
  const iso = now.toISOString();
  const date = parisDateKey(iso);
  const nowMin = hmToMinutes(parisTimeHm(iso));
  const start = Math.ceil((nowMin + now.getSeconds() / 60) / QUARTER) * QUARTER;
  const duration = defaultDurationMinutes();
  if (start + duration <= LAST_SLOT_MINUTE) {
    return { date, start: minutesToHm(start), end: minutesToHm(start + duration) };
  }
  return slotOnDayAtOpening(addDaysIso(date, 1));
}
