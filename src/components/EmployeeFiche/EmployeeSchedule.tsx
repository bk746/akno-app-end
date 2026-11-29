import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MapPin } from "lucide-react";
import {
  TYPE_COLOR,
  TYPE_LABEL,
  appointmentDurationHours,
  buildDemoAppointments,
  dateKey,
  parseMinutes,
  weekDayKeys,
  type ScheduleAppointment,
} from "./employeeScheduleDemo";
import { useAgenda } from "../../store/agenda";
import { useOpenAppointmentFiche } from "../AppointmentFiche/AppointmentFiche";

const DOW_LETTERS = ["L", "M", "M", "J", "V", "S", "D"] as const;
const WEEKS_AROUND = 4;
const WEEK_OFFSETS = Array.from(
  { length: WEEKS_AROUND * 2 + 1 },
  (_, i) => i - WEEKS_AROUND,
);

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

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatWeekHours(total: number): string {
  if (total <= 0) return "0 h";
  const rounded = Math.round(total * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.05) {
    return `${Math.round(rounded)} h`;
  }
  return `${rounded.toFixed(1).replace(".", ",")} h`;
}

type EmployeeScheduleProps = {
  employeeId: string;
};

export function EmployeeSchedule({ employeeId }: EmployeeScheduleProps) {
  const stripRef = useRef<HTMLDivElement>(null);
  const scrollSyncRef = useRef(false);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const [weekOffset, setWeekOffset] = useState(0);
  const [selected, setSelected] = useState(() => new Date(today));
  const { appointments: storedAppointments, tasks: storedTasks } = useAgenda();
  const openAppointmentFiche = useOpenAppointmentFiche();

  const weekAppointments = useMemo(() => {
    const weekKeys = new Set(weekDayKeys(today, weekOffset));
    const demo = buildDemoAppointments(today, weekOffset).filter(
      (a) => a.employeeId === employeeId,
    );
    const fromStore: ScheduleAppointment[] = storedAppointments
      .filter((a) => a.employeeId === employeeId && weekKeys.has(a.date))
      .map((a) => ({
        id: a.id,
        employeeId: a.employeeId!,
        date: a.date,
        start: a.start,
        end: a.end,
        client: a.client,
        address: a.address,
        type: a.type,
      }));
    return [...demo, ...fromStore];
  }, [today, weekOffset, employeeId, storedAppointments]);

  const dayAppointments = useMemo(
    () =>
      weekAppointments
        .filter((a) => a.date === dateKey(selected))
        .sort((a, b) => parseMinutes(a.start) - parseMinutes(b.start)),
    [weekAppointments, selected],
  );

  const dayTasks = useMemo(
    () =>
      storedTasks.filter(
        (t) => t.employeeId === employeeId && t.dueDate === dateKey(selected),
      ),
    [storedTasks, employeeId, selected],
  );

  const weekHours = useMemo(
    () =>
      weekAppointments.reduce(
        (sum, a) => sum + appointmentDurationHours(a.start, a.end),
        0,
      ),
    [weekAppointments],
  );

  const scrollStripToOffset = useCallback((offset: number) => {
    const el = stripRef.current;
    if (!el || el.clientWidth === 0) return;
    scrollSyncRef.current = true;
    el.scrollLeft = (offset + WEEKS_AROUND) * el.clientWidth;
    window.setTimeout(() => {
      scrollSyncRef.current = false;
    }, 0);
  }, []);

  useLayoutEffect(() => {
    if (scrollSyncRef.current) return;
    scrollStripToOffset(weekOffset);
  }, [weekOffset, scrollStripToOffset]);

  const syncWeekFromScroll = useCallback(() => {
    if (scrollSyncRef.current) return;
    const el = stripRef.current;
    if (!el || el.clientWidth === 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    const next = idx - WEEKS_AROUND;
    if (next !== weekOffset) setWeekOffset(next);
  }, [weekOffset]);

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const onSettled = () => syncWeekFromScroll();
    const onScroll = () => {
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(onSettled, 100);
    };
    el.addEventListener("scrollend", onSettled);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (settleTimer) clearTimeout(settleTimer);
      el.removeEventListener("scrollend", onSettled);
      el.removeEventListener("scroll", onScroll);
    };
  }, [syncWeekFromScroll]);

  return (
    <section className="employee-fiche__schedule" aria-labelledby="ef-schedule">
      <h2 id="ef-schedule" className="employee-fiche__schedule-title">
        Emploi du temps
      </h2>

      <div className="employee-fiche__schedule-panel">
        <div ref={stripRef} className="employee-fiche__day-strip">
          {WEEK_OFFSETS.map((offset) => {
            const weekStart = startOfWeekMonday(today, offset);
            const days = Array.from({ length: 7 }, (_, i) =>
              addDays(weekStart, i),
            );
            return (
              <div key={offset} className="employee-fiche__day-week">
                {days.map((date, index) => {
                  const isToday = isSameDay(date, today);
                  const isSelected = isSameDay(date, selected);
                  const isWeekend = index >= 5;
                  return (
                    <button
                      key={date.toISOString()}
                      type="button"
                      className="employee-fiche__day-btn"
                      onClick={() => setSelected(date)}
                    >
                      <span
                        className={`employee-fiche__day-letter${isWeekend ? " employee-fiche__day-letter--weekend" : ""}`}
                      >
                        {DOW_LETTERS[index]}
                      </span>
                      <span
                        className={[
                          "employee-fiche__day-num",
                          isWeekend && !isSelected && !isToday
                            ? "employee-fiche__day-num--weekend"
                            : "",
                          isSelected ? "employee-fiche__day-num--selected" : "",
                          isToday && !isSelected
                            ? "employee-fiche__day-num--today"
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        {date.getDate()}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        {dayAppointments.length === 0 ? (
          <p className="employee-fiche__schedule-empty">Rien de prévu</p>
        ) : (
          <ul className="employee-fiche__rdv-cards">
            {dayAppointments.map((rdv) => (
              <ScheduleCard
                key={rdv.id}
                rdv={rdv}
                onOpen={() => openAppointmentFiche(rdv.id)}
              />
            ))}
          </ul>
        )}
        {dayTasks.length > 0 ? (
          <ul className="employee-fiche__task-list" aria-label="Tâches du jour">
            {dayTasks.map((task) => (
              <li
                key={task.id}
                className={`employee-fiche__task-item${task.done ? " employee-fiche__task-item--done" : ""}${task.urgent ? " employee-fiche__task-item--urgent" : ""}`}
              >
                {task.title}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <p className="employee-fiche__schedule-summary">
        {formatWeekHours(weekHours)} prévues cette semaine
      </p>
    </section>
  );
}

function ScheduleCard({
  rdv,
  onOpen,
}: {
  rdv: ScheduleAppointment;
  onOpen?: () => void;
}) {
  const color = TYPE_COLOR[rdv.type];
  return (
    <li className="employee-fiche__rdv-card" onClick={onOpen}>
      <span
        className="employee-fiche__rdv-bar"
        style={{ background: color }}
        aria-hidden
      />
      <div className="employee-fiche__rdv-body">
        <p className="employee-fiche__rdv-time">
          {rdv.start} – {rdv.end}
        </p>
        <p className="employee-fiche__rdv-client">{rdv.client}</p>
        <p className="employee-fiche__rdv-address">
          <MapPin size={14} strokeWidth={2} aria-hidden />
          {rdv.address}
        </p>
        <span
          className="employee-fiche__rdv-pill"
          style={{
            color,
            background: `color-mix(in srgb, ${color} 14%, transparent)`,
          }}
        >
          {TYPE_LABEL[rdv.type]}
        </span>
      </div>
    </li>
  );
}