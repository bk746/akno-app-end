import { useEffect, useMemo, useRef, useState } from "react";
import { useAgenda } from "../../store/agenda";
import { useOpenAppointmentFiche } from "../AppointmentFiche/AppointmentFiche";
import { agendaFocusToLocalDate, subscribeAgendaFocus } from "../../lib/agendaFocus";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  MonthAppointmentCard,
  MONTH_TYPE_COLOR,
  type MonthAppointment,
  type MonthAppointmentType,
} from "./MonthAppointmentCard";
import {
  FacturationSheetEmpty,
  sheetEmptyPresets,
} from "../Facturation/FacturationSheetEmpty";
import "./AgendaMonth.css";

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
const MONTHS_TITLE = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
] as const;

const SWIPE_MONTH_PX = 48;
const SWIPE_SLOP_PX = 10;

function startOfWeekMonday(date: Date): Date {
  const d = new Date(date);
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

function weeksForMonth(year: number, month: number): Date[][] {
  const first = new Date(year, month, 1);
  let cursor = startOfWeekMonday(first);
  const rows: Date[][] = [];
  for (let row = 0; row < 6; row += 1) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(cursor, i));
    rows.push(week);
    const last = week[6]!;
    if (last.getMonth() > month && last.getDate() < 8 && row >= 3) break;
    cursor = addDays(cursor, 7);
    if (row >= 4 && week.every((d) => d.getMonth() > month)) break;
  }
  return rows;
}

function formatSelectedLabel(date: Date): string {
  return `${DAY_NAMES[date.getDay()]} ${date.getDate()} ${MONTHS_FULL[date.getMonth()]}`;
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

export type AgendaMonthProps = {
  onPickDay: (date: Date) => void;
};

export function AgendaMonth({ onPickDay: _onPickDay }: AgendaMonthProps) {
  void _onPickDay;

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selected, setSelected] = useState(() => new Date(today));
  const [now, setNow] = useState(() => new Date());
  const { appointments: storedAppointments } = useAgenda();
  const openAppointmentFiche = useOpenAppointmentFiche();

  const weeks = useMemo(
    () => weeksForMonth(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const appointmentsForViewMonth = useMemo(() => {
    const map = new Map<string, MonthAppointment[]>();
    for (const rdv of storedAppointments) {
      const date = new Date(`${rdv.date}T12:00:00`);
      if (
        date.getFullYear() !== viewYear ||
        date.getMonth() !== viewMonth
      ) {
        continue;
      }
      const key = rdv.date;
      const list = map.get(key) ?? [];
      list.push({
        id: rdv.id,
        date: key,
        start: rdv.start,
        end: rdv.end,
        client: rdv.client,
        address: rdv.address,
        type: rdv.type,
        employeeId: rdv.employeeId,
        bookingSource: rdv.bookingSource,
      });
      map.set(key, list);
    }
    for (const [key, list] of map) {
      list.sort((a, b) => parseMinutes(a.start) - parseMinutes(b.start));
      map.set(key, list);
    }
    return map;
  }, [viewYear, viewMonth, storedAppointments]);

  const dotTypesByDay = useMemo(() => {
    const map = new Map<number, MonthAppointmentType[]>();
    for (const rdv of storedAppointments) {
      const date = new Date(`${rdv.date}T12:00:00`);
      if (
        date.getFullYear() !== viewYear ||
        date.getMonth() !== viewMonth
      ) {
        continue;
      }
      const day = date.getDate();
      const types = map.get(day) ?? [];
      if (!types.includes(rdv.type)) types.push(rdv.type);
      map.set(day, types.slice(0, 3));
    }
    return map;
  }, [viewYear, viewMonth, storedAppointments]);

  const selectedRdvs = useMemo(() => {
    if (selected.getMonth() !== viewMonth || selected.getFullYear() !== viewYear)
      return [];
    return appointmentsForViewMonth.get(dateKey(selected)) ?? [];
  }, [appointmentsForViewMonth, selected, viewMonth, viewYear]);

  /* AD-99 · après « RDV pris » / « RDV modifié » : le mois du RDV s'affiche, jour sélectionné. */
  useEffect(
    () =>
      subscribeAgendaFocus((iso) => {
        const day = agendaFocusToLocalDate(iso);
        setViewYear(day.getFullYear());
        setViewMonth(day.getMonth());
        setSelected(day);
      }),
    [],
  );

  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    if (
      selected.getFullYear() !== d.getFullYear() ||
      selected.getMonth() !== d.getMonth()
    ) {
      const inViewToday =
        today.getFullYear() === d.getFullYear() &&
        today.getMonth() === d.getMonth();
      setSelected(
        inViewToday
          ? new Date(today)
          : new Date(d.getFullYear(), d.getMonth(), 1),
      );
    }
  };

  const swipeRef = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
  });

  const onGridPointerDown = (e: React.PointerEvent) => {
    swipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onGridPointerUp = (e: React.PointerEvent) => {
    const s = swipeRef.current;
    if (e.pointerId !== s.pointerId) return;
    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;
    if (
      Math.abs(dx) >= SWIPE_MONTH_PX &&
      Math.abs(dx) > Math.abs(dy) + SWIPE_SLOP_PX
    ) {
      shiftMonth(dx < 0 ? 1 : -1);
    }
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const selectDay = (date: Date) => {
    setSelected(date);
  };

  return (
    <div className="agenda-month">
      <div className="agenda-month__nav">
        <h2 className="agenda-month__title">
          {MONTHS_TITLE[viewMonth]} {viewYear}
        </h2>
        <div className="agenda-month__nav-btns">
          <button
            type="button"
            className="agenda-month__nav-btn"
            aria-label="Mois précédent"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft size={22} strokeWidth={2.2} aria-hidden />
          </button>
          <button
            type="button"
            className="agenda-month__nav-btn"
            aria-label="Mois suivant"
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight size={22} strokeWidth={2.2} aria-hidden />
          </button>
        </div>
      </div>

      <div
        className="agenda-month__grid-wrap"
        onPointerDown={onGridPointerDown}
        onPointerUp={onGridPointerUp}
        onPointerCancel={onGridPointerUp}
      >
        <div className="agenda-month__dow" aria-hidden>
          {DOW_LETTERS.map((letter) => (
            <span key={letter}>{letter}</span>
          ))}
        </div>
        {weeks.map((week, wi) => (
          <div key={wi} className="agenda-month__week">
            {week.map((date) => {
              const inMonth =
                date.getMonth() === viewMonth &&
                date.getFullYear() === viewYear;
              const isToday = isSameDay(date, today);
              const isSelected = isSameDay(date, selected);
              const isWeekend = date.getDay() === 0 || date.getDay() === 6;
              const dotTypes = inMonth ? dotTypesByDay.get(date.getDate()) : [];
              return (
                <button
                  key={date.toISOString()}
                  type="button"
                  className="agenda-month__cell"
                  disabled={!inMonth}
                  onClick={() => inMonth && selectDay(date)}
                >
                  <span
                    className={[
                      "agenda-month__num",
                      !inMonth ? "agenda-month__num--muted" : "",
                      inMonth && isWeekend
                        ? "agenda-month__num--weekend"
                        : "",
                      isToday ? "agenda-month__num--today" : "",
                      isSelected && !isToday
                        ? "agenda-month__num--selected"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {date.getDate()}
                  </span>
                  <span className="agenda-month__dots" aria-hidden>
                    {(dotTypes ?? []).map((type) => (
                      <span
                        key={type}
                        className="agenda-month__type-dot"
                        style={{ background: MONTH_TYPE_COLOR[type] }}
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <hr className="agenda-month__rule" />
      <p className="agenda-month__selected-label">{formatSelectedLabel(selected)}</p>

      {selectedRdvs.length === 0 ? (
        <FacturationSheetEmpty {...sheetEmptyPresets.agendaRdv} compact />
      ) : (
        <ul className="agenda-day__cards">
          {selectedRdvs.map((rdv) => (
            <MonthAppointmentCard
              key={rdv.id}
              rdv={rdv}
              inProgress={isInProgress(
                rdv.start,
                rdv.end,
                selected,
                today,
                now,
              )}
              onOpen={() => openAppointmentFiche(rdv.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}