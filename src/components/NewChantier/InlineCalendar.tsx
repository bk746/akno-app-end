import { useMemo, useState } from "react";
import "./InlineCalendar.css";
import { fmtDate } from "../../lib/intlCache";

const WEEKDAYS = ["LUN", "MAR", "MER", "JEU", "VEN", "SAM", "DIM"] as const;

type InlineCalendarProps = {
  value: string;
  min?: string;
  onSelect: (iso: string) => void;
};

function parseIsoDay(iso: string): Date {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function toIsoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1, 12);
}

function addMonths(d: Date, delta: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + delta, 1, 12);
}

function monthLabel(d: Date): string {
  const raw = fmtDate(d, "fr-FR", { month: "long", year: "numeric" });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function isoToday(): string {
  return toIsoDay(new Date());
}

export function formatCalendarPill(iso: string): string {
  try {
    const d = parseIsoDay(iso);
    return fmtDate(d, "fr-FR", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export function InlineCalendar({ value, min, onSelect }: InlineCalendarProps) {
  const selected = parseIsoDay(value);
  const [month, setMonth] = useState(() => startOfMonth(selected));
  const todayIso = isoToday();
  const minDay = min ? parseIsoDay(min) : null;

  const cells = useMemo(() => {
    const year = month.getFullYear();
    const mon = month.getMonth();
    const first = new Date(year, mon, 1, 12);
    const lastDay = new Date(year, mon + 1, 0, 12).getDate();
    const startWd = (first.getDay() + 6) % 7;
    const out: (Date | null)[] = [];
    for (let i = 0; i < startWd; i++) out.push(null);
    for (let day = 1; day <= lastDay; day++) {
      out.push(new Date(year, mon, day, 12));
    }
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [month]);

  return (
    <div className="inline-calendar">
      <div className="inline-calendar__head">
        <button
          type="button"
          className="inline-calendar__nav"
          aria-label="Mois précédent"
          onClick={() => setMonth((m) => addMonths(m, -1))}
        >
          ‹
        </button>
        <span className="inline-calendar__month">{monthLabel(month)}</span>
        <button
          type="button"
          className="inline-calendar__nav"
          aria-label="Mois suivant"
          onClick={() => setMonth((m) => addMonths(m, 1))}
        >
          ›
        </button>
      </div>
      <div className="inline-calendar__weekdays" aria-hidden>
        {WEEKDAYS.map((w) => (
          <span key={w} className="inline-calendar__weekday">
            {w}
          </span>
        ))}
      </div>
      <div className="inline-calendar__grid" role="grid">
        {cells.map((d, i) => {
          if (!d) {
            return <span key={`e-${i}`} className="inline-calendar__cell inline-calendar__cell--empty" />;
          }
          const iso = toIsoDay(d);
          const isSelected = iso === value;
          const isToday = iso === todayIso;
          const disabled =
            minDay != null && d.getTime() < minDay.getTime();
          return (
            <button
              key={iso}
              type="button"
              className={[
                "inline-calendar__day",
                isSelected ? "inline-calendar__day--selected" : "",
                isToday && !isSelected ? "inline-calendar__day--today" : "",
                disabled ? "inline-calendar__day--disabled" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              disabled={disabled}
              onClick={() => onSelect(iso)}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}