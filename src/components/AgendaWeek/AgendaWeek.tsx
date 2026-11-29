import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  WeekAppointmentCard,
  type WeekAppointment,
} from "./WeekAppointmentCard";
import "./AgendaWeek.css";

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
const MONTHS_SHORT = [
  "janv.",
  "févr.",
  "mars",
  "avr.",
  "mai",
  "juin",
  "juil.",
  "août",
  "sept.",
  "oct.",
  "nov.",
  "déc.",
] as const;

const SWIPE_WEEK_PX = 48;
const SWIPE_SLOP_PX = 10;

/** Données de démo — une entrée par index de jour (0 = lundi … 6 = dimanche). */
const DEMO_WEEK_APPOINTMENTS: Omit<WeekAppointment, "date">[] = [
  {
    id: "wk-1",
    start: "08:30",
    end: "10:00",
    client: "Sophie Bernard",
    address: "5 rue Garibaldi, Lyon",
    type: "depannage",
  },
  {
    id: "wk-2",
    start: "11:00",
    end: "12:00",
    client: "Marc Legrand",
    address: "22 cours Vitton, Lyon",
    type: "devis",
  },
  {
    id: "wk-3",
    start: "14:30",
    end: "16:00",
    client: "Claire Dubois",
    address: "17 quai Perrache, Lyon",
    type: "chantier",
  },
  {
    id: "wk-4",
    start: "09:00",
    end: "10:30",
    client: "Isabelle Roche",
    address: "12 rue des Lilas, Lyon",
    type: "devis",
  },
  {
    id: "wk-5",
    start: "14:00",
    end: "16:00",
    client: "Julien Morel",
    address: "8 avenue Jean Jaurès, Villeurbanne",
    type: "chantier",
  },
  {
    id: "wk-6",
    start: "10:00",
    end: "11:00",
    client: "Paul Garnier",
    address: "4 place Bellecour, Lyon",
    type: "devis",
  },
  {
    id: "wk-7",
    start: "16:00",
    end: "17:30",
    client: "Léa Bonnet",
    address: "9 rue Sully, Villeurbanne",
    type: "depannage",
  },
  {
    id: "wk-8",
    start: "17:00",
    end: "18:00",
    client: "Karim Haddad",
    address: "3 impasse du Moulin, Caluire",
    type: "depannage",
  },
];

/** Index du jour dans la semaine (lundi = 0) pour chaque entrée démo. */
const DEMO_DAY_INDEX = [0, 0, 1, 3, 3, 4, 5, 6] as const;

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

function formatDayHeader(date: Date): string {
  return `${DAY_NAMES[date.getDay()]} ${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function isInProgress(
  start: string,
  end: string,
  day: Date,
  today: Date,
  now: Date,
): boolean {
  if (!isSameDay(day, today)) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  return cur >= parseMinutes(start) && cur < parseMinutes(end);
}

export type AgendaWeekProps = {
  weekOffset: number;
  onWeekOffsetChange: (offset: number) => void;
};

export function AgendaWeek({ weekOffset, onWeekOffsetChange }: AgendaWeekProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const blockRefs = useRef(new Map<string, HTMLElement>());

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const [now, setNow] = useState(() => new Date());

  const weekStart = useMemo(
    () => startOfWeekMonday(today, weekOffset),
    [today, weekOffset],
  );

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const appointmentsByDay = useMemo(() => {
    const map = new Map<string, WeekAppointment[]>();
    for (const day of weekDays) {
      map.set(dateKey(day), []);
    }
    DEMO_WEEK_APPOINTMENTS.forEach((rdv, i) => {
      const dayIndex = DEMO_DAY_INDEX[i];
      if (dayIndex === undefined) return;
      const day = weekDays[dayIndex];
      if (!day) return;
      const key = dateKey(day);
      const list = map.get(key) ?? [];
      list.push({ ...rdv, date: key });
      map.set(key, list);
    });
    for (const [key, list] of map) {
      list.sort((a, b) => parseMinutes(a.start) - parseMinutes(b.start));
      map.set(key, list);
    }
    return map;
  }, [weekDays]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const header = headerRef.current;
    if (!root || !header) return;
    root.style.setProperty("--agenda-week-strip", `${header.offsetHeight}px`);
  }, [weekOffset]);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const weekSwipeRef = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
    didSwipe: false,
  });

  const onWeekPointerDown = (e: React.PointerEvent) => {
    weekSwipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      didSwipe: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onWeekPointerUp = (e: React.PointerEvent) => {
    const s = weekSwipeRef.current;
    if (e.pointerId !== s.pointerId) return;
    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;
    if (
      Math.abs(dx) >= SWIPE_WEEK_PX &&
      Math.abs(dx) > Math.abs(dy) + SWIPE_SLOP_PX
    ) {
      onWeekOffsetChange(weekOffset + (dx < 0 ? 1 : -1));
      s.didSwipe = true;
    }
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    weekSwipeRef.current.didSwipe = s.didSwipe;
  };

  const scrollToDay = (date: Date) => {
    if (weekSwipeRef.current.didSwipe) {
      weekSwipeRef.current.didSwipe = false;
      return;
    }
    const key = dateKey(date);
    const block = blockRefs.current.get(key);
    const scrollEl = rootRef.current?.closest(
      ".sheet-content",
    ) as HTMLElement | null;
    if (!block || !scrollEl) return;
    const top =
      block.getBoundingClientRect().top -
      scrollEl.getBoundingClientRect().top +
      scrollEl.scrollTop;
    scrollEl.scrollTo({
      top: Math.max(0, top - parseFloat(getComputedStyle(rootRef.current!).getPropertyValue("--agenda-week-strip") || "96")),
      behavior: "smooth",
    });
  };

  return (
    <div ref={rootRef} className="agenda-week">
      <div ref={headerRef} className="agenda-week__header">
        <div
          className="agenda-week__week"
          onPointerDown={onWeekPointerDown}
          onPointerUp={onWeekPointerUp}
          onPointerCancel={onWeekPointerUp}
        >
          {weekDays.map((date, index) => {
            const isToday = isSameDay(date, today);
            const isWeekend = index >= 5;
            const key = dateKey(date);
            const hasRdv = (appointmentsByDay.get(key)?.length ?? 0) > 0;
            return (
              <button
                key={date.toISOString()}
                type="button"
                className="agenda-week__day"
                onClick={() => scrollToDay(date)}
              >
                <span
                  className={`agenda-week__letter${isWeekend ? " agenda-week__letter--weekend" : ""}`}
                >
                  {DOW_LETTERS[index]}
                </span>
                <span
                  className={[
                    "agenda-week__num",
                    isWeekend ? "agenda-week__num--weekend" : "",
                    isToday ? "agenda-week__num--today" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {date.getDate()}
                </span>
                <span
                  className={`agenda-week__dot${hasRdv ? " agenda-week__dot--on" : ""}`}
                  aria-hidden
                />
              </button>
            );
          })}
        </div>
        <hr className="agenda-week__rule" />
      </div>

      <div className="agenda-week__list">
        {weekDays.map((date) => {
          const key = dateKey(date);
          const rdvs = appointmentsByDay.get(key) ?? [];
          const isToday = isSameDay(date, today);
          return (
            <section
              key={key}
              ref={(el) => {
                if (el) blockRefs.current.set(key, el);
                else blockRefs.current.delete(key);
              }}
              className="agenda-week__block"
              aria-label={formatDayHeader(date)}
            >
              <div className="agenda-week__day-head">
                <p
                  className={`agenda-week__day-head-title${isToday ? " agenda-week__day-head-title--today" : ""}`}
                >
                  {formatDayHeader(date)}
                  {isToday && (
                    <span className="agenda-week__today-badge">Aujourd'hui</span>
                  )}
                </p>
                <span className="agenda-week__day-head-count">
                  {rdvs.length > 0
                    ? `${rdvs.length} rendez-vous`
                    : "0 rendez-vous"}
                </span>
              </div>
              {rdvs.length === 0 ? (
                <p className="agenda-week__nothing">Rien de prévu</p>
              ) : (
                <ul className="agenda-day__cards">
                  {rdvs.map((rdv) => (
                    <WeekAppointmentCard
                      key={rdv.id}
                      rdv={rdv}
                      inProgress={isInProgress(
                        rdv.start,
                        rdv.end,
                        date,
                        today,
                        now,
                      )}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}