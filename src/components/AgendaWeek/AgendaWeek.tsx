import { useEffect, useMemo, useRef, useState } from "react";
import "./AgendaWeek.css";

const HOUR_HEIGHT = 60;
const DOW_LETTERS = ["L", "M", "M", "J", "V", "S", "D"] as const;
const SWIPE_WEEK_PX = 48;
const SWIPE_SLOP_PX = 10;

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

function formatClock(date: Date): string {
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

function minutesSinceMidnight(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

export type AgendaWeekProps = {
  weekOffset: number;
  onWeekOffsetChange: (offset: number) => void;
};

export function AgendaWeek({ weekOffset, onWeekOffsetChange }: AgendaWeekProps) {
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

  const todayColumn = weekDays.findIndex((d) => isSameDay(d, today));
  const todayInWeek = todayColumn >= 0;
  const nowTopPx = (minutesSinceMidnight(now) / 60) * HOUR_HEIGHT;

  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const weekSwipeRef = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
  });

  const onWeekPointerDown = (e: React.PointerEvent) => {
    weekSwipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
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
    }
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="agenda-week">
      <div className="agenda-week__header">
        <div
          className="agenda-week__week"
          onPointerDown={onWeekPointerDown}
          onPointerUp={onWeekPointerUp}
          onPointerCancel={onWeekPointerUp}
        >
          {weekDays.map((date, index) => {
            const isToday = isSameDay(date, today);
            const isWeekend = index >= 5;
            return (
              <div key={date.toISOString()} className="agenda-week__day">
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
              </div>
            );
          })}
        </div>
        <hr className="agenda-week__rule" />
      </div>

      <div className="agenda-week__scroll">
        {todayInWeek && (
          <div className="agenda-week__now" style={{ top: nowTopPx }}>
            <span className="agenda-week__now-pill">{formatClock(now)}</span>
            <div
              className="agenda-week__now-line"
              style={{
                width: `calc((100% - 56px) / 7)`,
                marginLeft: `calc(${todayColumn} * ((100% - 56px) / 7))`,
              }}
            />
          </div>
        )}
        {Array.from({ length: 24 }, (_, hour) => (
          <div
            key={hour}
            className="agenda-week__row"
            style={{ height: HOUR_HEIGHT }}
          >
            <span className="agenda-week__hour-label">
              {String(hour).padStart(2, "0")}:00
            </span>
            <div className="agenda-week__cols">
              {weekDays.map((date) => (
                <div
                  key={`${date.toISOString()}-${hour}`}
                  className="agenda-week__col"
                >
                  <span className="agenda-week__hline" aria-hidden />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}