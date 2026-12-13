import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  TYPE_COLOR,
  appointmentDurationHours,
  dateKey,
  parseMinutes,
  weekDayKeys,
  type ScheduleAppointment,
} from "./employeeScheduleDemo";
import { useAgenda } from "../../store/agenda";
import { useOpenAppointmentFiche } from "../AppointmentFiche/AppointmentFiche";
import { fmtDate } from "../../lib/intlCache";

/* AD-96 · Vraie vue semaine lisible : 7 jours empilés avec leurs RDV (heure + objet), navigation
   semaine précédente / suivante, jour courant mis en évidence et total d'heures dans l'en-tête.
   Remplace la petite bande L–D blanche où il fallait toucher chaque jour pour voir son planning. */

const DOW_SHORT = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"] as const;

function keyToDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function formatWeekHours(total: number): string {
  if (total <= 0) return "0 h";
  const rounded = Math.round(total * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.05) {
    return `${Math.round(rounded)} h`;
  }
  return `${rounded.toFixed(1).replace(".", ",")} h`;
}

function formatWeekRange(keys: string[]): string {
  const first = keyToDate(keys[0]!);
  const last = keyToDate(keys[keys.length - 1]!);
  const sameMonth = first.getMonth() === last.getMonth();
  const a = sameMonth
    ? String(first.getDate())
    : fmtDate(first, "fr-FR", { day: "numeric", month: "short" });
  const b = fmtDate(last, "fr-FR", { day: "numeric", month: "short" });
  return `${a} – ${b}`;
}

function weekTitle(offset: number): string {
  if (offset === 0) return "Cette semaine";
  if (offset === 1) return "Semaine prochaine";
  if (offset === -1) return "Semaine dernière";
  return offset > 0 ? `Dans ${offset} semaines` : `Il y a ${-offset} semaines`;
}

type EmployeeScheduleProps = {
  employeeId: string;
};

export function EmployeeSchedule({ employeeId }: EmployeeScheduleProps) {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayKey = dateKey(today);

  const [weekOffset, setWeekOffset] = useState(0);
  const { appointments: storedAppointments, tasks: storedTasks } = useAgenda();
  const openAppointmentFiche = useOpenAppointmentFiche();

  const keys = useMemo(() => weekDayKeys(today, weekOffset), [today, weekOffset]);

  const weekAppointments = useMemo(() => {
    const weekKeys = new Set(keys);
    return storedAppointments
      .filter((a) => a.employeeId === employeeId && weekKeys.has(a.date))
      .map<ScheduleAppointment>((a) => ({
        id: a.id,
        employeeId: a.employeeId!,
        date: a.date,
        start: a.start,
        end: a.end,
        client: a.client,
        address: a.address,
        type: a.type,
        subject: a.subject,
      }))
      .sort((a, b) => parseMinutes(a.start) - parseMinutes(b.start));
  }, [keys, employeeId, storedAppointments]);

  const weekHours = useMemo(
    () =>
      weekAppointments.reduce(
        (sum, a) => sum + appointmentDurationHours(a.start, a.end),
        0,
      ),
    [weekAppointments],
  );

  const days = useMemo(
    () =>
      keys.map((key, index) => ({
        key,
        index,
        date: keyToDate(key),
        rdvs: weekAppointments.filter((a) => a.date === key),
        tasks: storedTasks.filter(
          (t) => t.employeeId === employeeId && t.dueDate === key,
        ),
      })),
    [keys, weekAppointments, storedTasks, employeeId],
  );

  return (
    <section className="employee-fiche__schedule" aria-labelledby="ef-schedule">
      <h2 id="ef-schedule" className="employee-fiche__schedule-title">
        Emploi du temps
      </h2>

      <div className="employee-fiche__week">
        <div className="employee-fiche__week-nav">
          <button
            type="button"
            className="employee-fiche__week-arrow"
            aria-label="Semaine précédente"
            onClick={() => setWeekOffset((w) => w - 1)}
          >
            <ChevronLeft size={22} strokeWidth={2.2} aria-hidden />
          </button>
          <button
            type="button"
            className="employee-fiche__week-heading"
            onClick={() => setWeekOffset(0)}
            aria-label={weekOffset === 0 ? undefined : "Revenir à cette semaine"}
          >
            <span className="employee-fiche__week-title">{weekTitle(weekOffset)}</span>
            <span className="employee-fiche__week-sub">
              {formatWeekRange(keys)} · {formatWeekHours(weekHours)} prévue
              {weekHours > 1 ? "s" : ""}
            </span>
          </button>
          <button
            type="button"
            className="employee-fiche__week-arrow"
            aria-label="Semaine suivante"
            onClick={() => setWeekOffset((w) => w + 1)}
          >
            <ChevronRight size={22} strokeWidth={2.2} aria-hidden />
          </button>
        </div>

        <ul className="employee-fiche__week-days">
          {days.map(({ key, index, date, rdvs, tasks }) => {
            const isToday = key === todayKey;
            const isWeekend = index >= 5;
            const empty = rdvs.length === 0 && tasks.length === 0;
            return (
              <li
                key={key}
                className={`employee-fiche__wday${isToday ? " employee-fiche__wday--today" : ""}${isWeekend ? " employee-fiche__wday--weekend" : ""}`}
              >
                <div className="employee-fiche__wday-date" aria-label={fmtDate(date, "fr-FR", { weekday: "long", day: "numeric", month: "long" })}>
                  <span className="employee-fiche__wday-dow">{DOW_SHORT[index]}</span>
                  <span className="employee-fiche__wday-num">{date.getDate()}</span>
                </div>
                <div className="employee-fiche__wday-body">
                  {empty ? (
                    <p className="employee-fiche__wday-empty">Rien de prévu</p>
                  ) : null}
                  {rdvs.map((rdv) => (
                    <button
                      key={rdv.id}
                      type="button"
                      className="employee-fiche__wrdv"
                      onClick={() => openAppointmentFiche(rdv.id)}
                    >
                      <span
                        className="employee-fiche__wrdv-bar"
                        style={{ background: TYPE_COLOR[rdv.type] }}
                        aria-hidden
                      />
                      <span className="employee-fiche__wrdv-text">
                        <span className="employee-fiche__wrdv-time">
                          {rdv.start} – {rdv.end}
                        </span>
                        <span className="employee-fiche__wrdv-title">
                          {rdv.subject?.trim() || rdv.client}
                        </span>
                        {rdv.subject?.trim() && rdv.client ? (
                          <span className="employee-fiche__wrdv-client">{rdv.client}</span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                  {tasks.map((task) => (
                    <p
                      key={task.id}
                      className={`employee-fiche__wtask${task.done ? " employee-fiche__wtask--done" : ""}${task.urgent ? " employee-fiche__wtask--urgent" : ""}`}
                    >
                      {task.title}
                    </p>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
