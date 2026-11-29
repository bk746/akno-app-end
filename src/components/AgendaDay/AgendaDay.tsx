import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import "./AgendaDay.css";

const DOW_LETTERS = ["L", "M", "M", "J", "V", "S", "D"] as const;
const DAY_NAMES = [
  "Dimanche",
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
] as const;
const MONTHS_FULL = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
] as const;

const WEEKS_AROUND = 4;
const WEEK_OFFSETS = Array.from(
  { length: WEEKS_AROUND * 2 + 1 },
  (_, i) => i - WEEKS_AROUND,
);

/** Données de démo — à retirer quand l’API sera branchée. */
type AppointmentType = "devis" | "chantier" | "depannage";

type DemoAppointment = {
  id: string;
  date: string;
  start: string;
  end: string;
  client: string;
  address: string;
  type: AppointmentType;
};

type DemoTask = {
  id: string;
  date: string;
  text: string;
};

const DEMO_APPOINTMENTS: DemoAppointment[] = [
  {
    id: "rdv-1",
    date: "2026-11-29",
    start: "09:00",
    end: "10:30",
    client: "Isabelle Roche",
    address: "12 rue des Lilas, Lyon",
    type: "devis",
  },
  {
    id: "rdv-2",
    date: "2026-11-29",
    start: "14:00",
    end: "16:00",
    client: "Julien Morel",
    address: "8 avenue Jean Jaurès, Villeurbanne",
    type: "chantier",
  },
  {
    id: "rdv-3",
    date: "2026-11-29",
    start: "17:00",
    end: "18:00",
    client: "Karim Haddad",
    address: "3 impasse du Moulin, Caluire",
    type: "depannage",
  },
];

const DEMO_TASKS: DemoTask[] = [
  {
    id: "task-1",
    date: "2026-11-29",
    text: "Rappeler Mme Fontaine pour confirmer le créneau",
  },
  {
    id: "task-2",
    date: "2026-11-29",
    text: "Préparer le devis salle de bain — Morel",
  },
  {
    id: "task-3",
    date: "2026-11-29",
    text: "Commander pièces chauffe-eau Haddad",
  },
];

const TYPE_COLOR: Record<AppointmentType, string> = {
  devis: "#007AFF",
  chantier: "#FF9500",
  depannage: "#FF3B30",
};

const TYPE_LABEL: Record<AppointmentType, string> = {
  devis: "Devis",
  chantier: "Chantier",
  depannage: "Dépannage",
};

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

function dateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatTitleDate(date: Date): string {
  const name = DAY_NAMES[date.getDay()];
  const day = date.getDate();
  const month = MONTHS_FULL[date.getMonth()];
  return `${name} ${day} ${month}`;
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function isAppointmentInProgress(
  start: string,
  end: string,
  selected: Date,
  today: Date,
  now: Date,
): boolean {
  if (!isSameDay(selected, today)) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  return cur >= parseMinutes(start) && cur < parseMinutes(end);
}

export type AgendaDayProps = {
  selected: Date;
  onSelectedChange: (date: Date) => void;
  weekOffset: number;
  onWeekOffsetChange: (offset: number) => void;
};

export function AgendaDay({
  selected,
  onSelectedChange,
  weekOffset,
  onWeekOffsetChange,
}: AgendaDayProps) {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const [now, setNow] = useState(() => new Date());
  const [doneTasks, setDoneTasks] = useState<Set<string>>(() => new Set());
  const stripRef = useRef<HTMLDivElement>(null);
  const scrollSyncRef = useRef(false);

  const key = dateKey(selected);
  const appointments = DEMO_APPOINTMENTS.filter((a) => a.date === key);
  const tasks = DEMO_TASKS.filter((t) => t.date === key);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const scrollStripToOffset = useCallback(
    (offset: number, behavior: ScrollBehavior = "auto") => {
      const el = stripRef.current;
      if (!el || el.clientWidth === 0) return;
      scrollSyncRef.current = true;
      el.scrollTo({
        left: (offset + WEEKS_AROUND) * el.clientWidth,
        behavior,
      });
      window.setTimeout(() => {
        scrollSyncRef.current = false;
      }, behavior === "smooth" ? 320 : 0);
    },
    [],
  );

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
    if (next !== weekOffset) onWeekOffsetChange(next);
  }, [onWeekOffsetChange, weekOffset]);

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

  const onDaySelect = (date: Date) => {
    onSelectedChange(date);
  };

  const toggleTask = (id: string) => {
    setDoneTasks((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="agenda-day">
      <div className="agenda-day__header">
        <div ref={stripRef} className="agenda-day__strip">
          {WEEK_OFFSETS.map((offset) => {
            const weekStart = startOfWeekMonday(today, offset);
            const days = Array.from({ length: 7 }, (_, i) =>
              addDays(weekStart, i),
            );
            return (
              <div
                key={offset}
                className="agenda-day__week"
                aria-hidden={offset !== weekOffset}
              >
                {days.map((date, index) => {
                  const isToday = isSameDay(date, today);
                  const isSelected = isSameDay(date, selected);
                  const isWeekend = index >= 5;
                  return (
                    <button
                      key={date.toISOString()}
                      type="button"
                      className="agenda-day__day"
                      onClick={() => onDaySelect(date)}
                    >
                      <span
                        className={`agenda-day__letter${isWeekend ? " agenda-day__letter--weekend" : ""}`}
                      >
                        {DOW_LETTERS[index]}
                      </span>
                      <span
                        className={[
                          "agenda-day__num",
                          isWeekend && !isSelected && !isToday
                            ? "agenda-day__num--weekend"
                            : "",
                          isSelected ? "agenda-day__num--selected" : "",
                          isToday && !isSelected
                            ? "agenda-day__num--today"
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
      </div>

      <h2 className="agenda-day__title">{formatTitleDate(selected)}</h2>

      <section className="agenda-day__section" aria-labelledby="agenda-rdv-title">
        <h3 id="agenda-rdv-title" className="agenda-day__section-title">
          Rendez-vous
        </h3>
        {appointments.length === 0 ? (
          <p className="agenda-day__empty">Aucun rendez-vous</p>
        ) : (
          <ul className="agenda-day__cards">
            {appointments.map((rdv) => {
              const color = TYPE_COLOR[rdv.type];
              const inProgress = isAppointmentInProgress(
                rdv.start,
                rdv.end,
                selected,
                today,
                now,
              );
              return (
                <li
                  key={rdv.id}
                  className={`agenda-day__card${inProgress ? " agenda-day__card--live" : ""}`}
                  style={
                    inProgress
                      ? ({ "--rdv-accent": color } as React.CSSProperties)
                      : undefined
                  }
                >
                  <span
                    className="agenda-day__card-bar"
                    style={{ background: color }}
                    aria-hidden
                  />
                  <div className="agenda-day__card-body">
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
                      {TYPE_LABEL[rdv.type]}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="agenda-day__section" aria-labelledby="agenda-tasks-title">
        <h3 id="agenda-tasks-title" className="agenda-day__section-title">
          Tâches
        </h3>
        {tasks.length === 0 ? (
          <p className="agenda-day__empty">Aucune tâche</p>
        ) : (
          <ul className="agenda-day__tasks">
            {tasks.map((task) => {
              const done = doneTasks.has(task.id);
              return (
                <li key={task.id} className="agenda-day__task">
                  <button
                    type="button"
                    className={`agenda-day__task-check${done ? " agenda-day__task-check--done" : ""}`}
                    aria-label={
                      done ? "Marquer comme non faite" : "Marquer comme faite"
                    }
                    aria-pressed={done}
                    onClick={() => toggleTask(task.id)}
                  />
                  <span
                    className={`agenda-day__task-text${done ? " agenda-day__task-text--done" : ""}`}
                  >
                    {task.text}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}