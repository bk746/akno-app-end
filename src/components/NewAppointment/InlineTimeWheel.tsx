import { useMemo, useRef, useEffect } from "react";
import "./InlineTimeWheel.css";

const MINUTES = [0, 15, 30, 45] as const;

function parseTime(value: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return { hour: 9, minute: 0 };
  const hour = Math.min(23, Math.max(0, Number(m[1])));
  let minute = Math.min(59, Math.max(0, Number(m[2])));
  const nearest = MINUTES.reduce((best, cand) =>
    Math.abs(cand - minute) < Math.abs(best - minute) ? cand : best,
  );
  minute = nearest;
  return { hour, minute };
}

function formatTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function formatAppointmentTimeLabel(value: string): string {
  const { hour, minute } = parseTime(value || "09:00");
  return formatTime(hour, minute);
}

export function nextHalfHourTime(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  const mins = d.getMinutes();
  if (mins === 0 || mins === 30) {
    /* keep */
  } else if (mins < 30) {
    d.setMinutes(30);
  } else {
    d.setHours(d.getHours() + 1);
    d.setMinutes(0);
  }
  return formatTime(d.getHours(), d.getMinutes());
}

export function addHoursToTime(value: string, hours: number): string {
  const { hour, minute } = parseTime(value);
  const total = hour * 60 + minute + hours * 60;
  const wrapped = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const snap = MINUTES.reduce((best, cand) =>
    Math.abs(cand - m) < Math.abs(best - m) ? cand : best,
  );
  return formatTime(h, snap);
}

type InlineTimeWheelProps = {
  value: string;
  onChange: (next: string) => void;
};

export function InlineTimeWheel({ value, onChange }: InlineTimeWheelProps) {
  const { hour, minute } = parseTime(value);
  const hours = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  const hourRef = useRef<HTMLDivElement>(null);
  const minuteRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scrollToSelected = (
      el: HTMLDivElement | null,
      index: number,
      itemHeight: number,
    ) => {
      if (!el) return;
      el.scrollTop = index * itemHeight;
    };
    scrollToSelected(hourRef.current, hour, 36);
    const mi = MINUTES.indexOf(minute as (typeof MINUTES)[number]);
    scrollToSelected(minuteRef.current, mi >= 0 ? mi : 0, 36);
  }, [hour, minute]);

  const pickHour = (h: number) => onChange(formatTime(h, minute));
  const pickMinute = (m: number) => onChange(formatTime(hour, m));

  return (
    <div className="inline-time-wheel" role="group" aria-label="Heure">
      <div className="inline-time-wheel__columns">
        <div ref={hourRef} className="inline-time-wheel__column" tabIndex={-1}>
          {hours.map((h) => (
            <button
              key={h}
              type="button"
              className={`inline-time-wheel__item${h === hour ? " inline-time-wheel__item--sel" : ""}`}
              onClick={() => pickHour(h)}
            >
              {String(h).padStart(2, "0")}
            </button>
          ))}
        </div>
        <div
          ref={minuteRef}
          className="inline-time-wheel__column"
          tabIndex={-1}
        >
          {MINUTES.map((m) => (
            <button
              key={m}
              type="button"
              className={`inline-time-wheel__item${m === minute ? " inline-time-wheel__item--sel" : ""}`}
              onClick={() => pickMinute(m)}
            >
              {String(m).padStart(2, "0")}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}