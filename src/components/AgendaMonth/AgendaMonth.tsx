import { useLayoutEffect, useMemo, useRef } from "react";
import "./AgendaMonth.css";

const DOW_LETTERS = ["L", "M", "M", "J", "V", "S", "D"] as const;
const MONTHS_FULL = [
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

const MONTHS_BACK = 3;
const MONTHS_FORWARD = 12;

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

export type AgendaMonthProps = {
  onPickDay: (date: Date) => void;
};

export function AgendaMonth({ onPickDay }: AgendaMonthProps) {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const currentMonthRef = useRef<HTMLElement>(null);

  const months = useMemo(() => {
    const base = new Date(today.getFullYear(), today.getMonth(), 1);
    const list: { year: number; month: number }[] = [];
    for (let i = -MONTHS_BACK; i <= MONTHS_FORWARD; i += 1) {
      const d = new Date(base);
      d.setMonth(d.getMonth() + i);
      list.push({ year: d.getFullYear(), month: d.getMonth() });
    }
    return list;
  }, [today]);

  useLayoutEffect(() => {
    const el = currentMonthRef.current;
    const scrollEl = el?.closest(".sheet-content") as HTMLElement | null;
    if (!el || !scrollEl) return;
    const top =
      el.getBoundingClientRect().top -
      scrollEl.getBoundingClientRect().top +
      scrollEl.scrollTop;
    scrollEl.scrollTo({ top: Math.max(0, top - 8) });
  }, []);

  return (
    <div className="agenda-month">
      {months.map(({ year, month }) => {
        const isCurrent =
          year === today.getFullYear() && month === today.getMonth();
        const weeks = weeksForMonth(year, month);
        return (
          <section
            key={`${year}-${month}`}
            ref={isCurrent ? currentMonthRef : undefined}
            className="agenda-month__block"
            aria-label={MONTHS_FULL[month]}
          >
            <h2 className="agenda-month__title">{MONTHS_FULL[month]}</h2>
            <div className="agenda-month__dow" aria-hidden>
              {DOW_LETTERS.map((letter) => (
                <span key={letter}>{letter}</span>
              ))}
            </div>
            {weeks.map((week, wi) => (
              <div key={wi} className="agenda-month__week">
                {week.map((date) => {
                  const inMonth = date.getMonth() === month;
                  const isToday = isSameDay(date, today);
                  const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                  return (
                    <button
                      key={date.toISOString()}
                      type="button"
                      className="agenda-month__day"
                      disabled={!inMonth}
                      onClick={() => inMonth && onPickDay(date)}
                    >
                      <span
                        className={[
                          "agenda-month__num",
                          !inMonth ? "agenda-month__num--muted" : "",
                          inMonth && isWeekend
                            ? "agenda-month__num--weekend"
                            : "",
                          isToday ? "agenda-month__num--today" : "",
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
            ))}
          </section>
        );
      })}
    </div>
  );
}