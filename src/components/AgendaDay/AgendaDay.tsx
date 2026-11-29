import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import "./AgendaDay.css";

const HOUR_HEIGHT = 60;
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

function formatFullDate(date: Date): string {
  const name = DAY_NAMES[date.getDay()];
  const day = date.getDate();
  const month = MONTHS_SHORT[date.getMonth()];
  const year = date.getFullYear();
  return `${name} - ${day} ${month} ${year}`;
}

function formatClock(date: Date): string {
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

function minutesSinceMidnight(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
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
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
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

  const selectedIsToday = isSameDay(selected, today);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const syncScrollLayout = useCallback(() => {
    const root = rootRef.current;
    const header = headerRef.current;
    const scrollEl = scrollRef.current;
    if (!root || !scrollEl) return;

    const sheetContent = root.closest(".sheet-content") as HTMLElement | null;
    if (sheetContent) {
      const available =
        sheetContent.clientHeight - (header?.offsetHeight ?? 0) - 8;
      scrollEl.style.maxHeight = `${Math.max(180, available)}px`;
    }

    if (!selectedIsToday) return;

    const minutes = minutesSinceMidnight(now);
    const yInGrid = (minutes / 60) * HOUR_HEIGHT;
    scrollEl.scrollTop = Math.max(0, yInGrid - scrollEl.clientHeight / 3);
  }, [now, selectedIsToday]);

  useLayoutEffect(() => {
    syncScrollLayout();
  }, [syncScrollLayout]);

  useLayoutEffect(() => {
    window.addEventListener("resize", syncScrollLayout);
    return () => window.removeEventListener("resize", syncScrollLayout);
  }, [syncScrollLayout]);

  const nowTopPx = (minutesSinceMidnight(now) / 60) * HOUR_HEIGHT;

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
    weekSwipeRef.current = {
      pointerId: -1,
      startX: 0,
      startY: 0,
      didSwipe: s.didSwipe,
    };
  };

  const onDaySelect = (date: Date) => {
    if (weekSwipeRef.current.didSwipe) {
      weekSwipeRef.current.didSwipe = false;
      return;
    }
    onSelectedChange(date);
  };

  return (
    <div ref={rootRef} className="agenda-day">
      <div ref={headerRef} className="agenda-day__header">
        <div
          className="agenda-day__week"
          onPointerDown={onWeekPointerDown}
          onPointerUp={onWeekPointerUp}
          onPointerCancel={onWeekPointerUp}
        >
          {weekDays.map((date, index) => {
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
                    isWeekend ? "agenda-day__num--weekend" : "",
                    isToday ? "agenda-day__num--today" : "",
                    isSelected && !isToday ? "agenda-day__num--selected" : "",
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
        <hr className="agenda-day__rule" />
        <p className="agenda-day__date">{formatFullDate(selected)}</p>
      </div>

      <div ref={scrollRef} className="agenda-day__scroll">
        <div className="agenda-day__grid">
          {selectedIsToday && (
            <div className="agenda-day__now" style={{ top: nowTopPx }}>
              <span className="agenda-day__now-pill">{formatClock(now)}</span>
              <div className="agenda-day__now-line" />
            </div>
          )}
          {Array.from({ length: 24 }, (_, hour) => (
            <div key={hour} className="agenda-day__hour">
              <span className="agenda-day__hour-label">
                {String(hour).padStart(2, "0")}:00
              </span>
              <div className="agenda-day__hour-line" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}