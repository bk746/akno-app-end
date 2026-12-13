import {
  useCallback,
  useEffect,
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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

/* AD-96 · Roue façon iOS : la valeur choisie est TOUJOURS la ligne au centre de la bande grise.
   Avant : la position de défilement était décalée de deux lignes (pas de marge haut/bas, donc la ligne
   « sélectionnée » était en haut, à moitié masquée) et faire défiler ne changeait rien à la valeur :
   seul un tap comptait, et un tap pendant l'élan prenait la ligne passée sous le doigt. Toucher la
   colonne des minutes recalait alors la colonne des heures sur l'ancienne valeur (19 → 18).
   Maintenant chaque colonne est indépendante : fin de défilement = valeur de la ligne centrée,
   tap = la colonne glisse sur la ligne touchée, et l'autre colonne n'est jamais repositionnée. */
const ITEM_HEIGHT = 36;
const SETTLE_MS = 120;
/* AD-99 · Roue sans fin (comme iOS) : les valeurs sont répétées et, une fois la roue arrêtée, on la recale
   en silence sur la copie du milieu. Plus de vide au-dessus de 00 ni de 45 masqué en bas de la colonne
   des minutes : les heures et les minutes se comportent pareil. */
const LOOP_SPAN_ROWS = 150;

type WheelColumnProps = {
  labels: string[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  ariaLabel: string;
};

/* Une ligne mémorisée : pendant le défilement seules deux lignes changent d'état, pas toute la liste répétée. */
const WheelItem = memo(function WheelItem({
  row,
  label,
  live,
  selected,
  hidden,
  onPick,
}: {
  row: number;
  label: string;
  live: boolean;
  selected: boolean;
  hidden: boolean;
  onPick: (row: number) => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-hidden={hidden ? true : undefined}
      tabIndex={-1}
      className={`inline-time-wheel__item${live ? " inline-time-wheel__item--sel" : ""}`}
      onClick={() => onPick(row)}
    >
      {label}
    </button>
  );
});

function WheelColumn({ labels, selectedIndex, onSelect, ariaLabel }: WheelColumnProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [liveIndex, setLiveIndex] = useState(-1);
  const selectedRef = useRef(selectedIndex);
  selectedRef.current = selectedIndex;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touching = useRef(false);
  const mountedRef = useRef(false);
  /** Ligne visée par un tap pendant que la colonne glisse dessus (on ne coupe pas l'animation). */
  const targetRef = useRef<number | null>(null);
  const count = labels.length;
  /* Nombre impair de copies : on démarre sur celle du milieu. */
  const copies = useMemo(() => {
    const n = Math.max(3, Math.ceil(LOOP_SPAN_ROWS / count));
    return n % 2 === 0 ? n + 1 : n;
  }, [count]);
  const midCopy = Math.floor(copies / 2);
  const total = count * copies;

  /** Ligne centrée, numérotée dans la liste répétée (0 … total - 1). */
  const indexFromScroll = useCallback(() => {
    const el = ref.current;
    if (!el) return midCopy * count + selectedRef.current;
    return Math.min(total - 1, Math.max(0, Math.round(el.scrollTop / ITEM_HEIGHT)));
  }, [count, midCopy, total]);

  /* Position initiale et changement venu de l'extérieur (ex. Début qui repousse Fin). */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || touching.current) return;
    if (targetRef.current === selectedIndex) {
      setLiveIndex(indexFromScroll());
      return;
    }
    /* Au montage on se place toujours sur la copie du milieu (sinon 00 resterait tout en haut de la liste). */
    const first = !mountedRef.current;
    mountedRef.current = true;
    if (first || indexFromScroll() % count !== selectedIndex || el.scrollTop % ITEM_HEIGHT !== 0) {
      el.scrollTop = (midCopy * count + selectedIndex) * ITEM_HEIGHT;
    }
    setLiveIndex(indexFromScroll());
  }, [selectedIndex, indexFromScroll, count, midCopy]);

  const commit = useCallback(() => {
    if (settleTimer.current) {
      clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    if (touching.current) return;
    targetRef.current = null;
    const el = ref.current;
    const idx = indexFromScroll();
    const value = idx % count;
    if (value !== selectedRef.current) onSelectRef.current(value);
    /* Trop loin du milieu : on revient sur la même valeur dans la copie centrale (aucun saut visible). */
    if (el && Math.abs(idx - (midCopy * count + value)) >= count) {
      const home = midCopy * count + value;
      el.scrollTop = home * ITEM_HEIGHT;
      setLiveIndex(home);
      return;
    }
    setLiveIndex(idx);
  }, [indexFromScroll, count, midCopy]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      setLiveIndex(indexFromScroll());
      if (settleTimer.current) clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(commit, SETTLE_MS);
    };
    const onTouchStart = () => {
      touching.current = true;
    };
    const onTouchEnd = () => {
      touching.current = false;
      if (settleTimer.current) clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(commit, SETTLE_MS);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("scrollend", commit);
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("scrollend", commit);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [commit, indexFromScroll]);

  const pick = useCallback(
    (row: number) => {
      const el = ref.current;
      const value = row % count;
      targetRef.current = value;
      setLiveIndex(row);
      if (value !== selectedRef.current) onSelectRef.current(value);
      el?.scrollTo({ top: row * ITEM_HEIGHT, behavior: "smooth" });
    },
    [count],
  );

  return (
    <div
      ref={ref}
      className="inline-time-wheel__column"
      role="listbox"
      aria-label={ariaLabel}
      tabIndex={-1}
    >
      {Array.from({ length: total }, (_, row) => (
        <WheelItem
          key={row}
          row={row}
          label={labels[row % count]!}
          live={row === liveIndex}
          selected={row % count === selectedIndex}
          hidden={Math.floor(row / count) !== midCopy}
          onPick={pick}
        />
      ))}
    </div>
  );
}

const HOUR_LABELS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTE_LABELS = MINUTES.map((m) => String(m).padStart(2, "0"));

export function InlineTimeWheel({ value, onChange }: InlineTimeWheelProps) {
  const { hour, minute } = parseTime(value);
  /* Valeur la plus récente : une colonne qui se fixe après son élan ne réécrit jamais l'autre avec une valeur périmée. */
  const latest = useRef({ hour, minute });
  latest.current = { hour, minute };
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const minuteIndex = Math.max(0, MINUTES.indexOf(minute as (typeof MINUTES)[number]));

  const pickHour = useCallback((i: number) => {
    latest.current = { ...latest.current, hour: i };
    onChangeRef.current(formatTime(i, latest.current.minute));
  }, []);
  const pickMinute = useCallback((i: number) => {
    const m = MINUTES[i] ?? 0;
    latest.current = { ...latest.current, minute: m };
    onChangeRef.current(formatTime(latest.current.hour, m));
  }, []);

  return (
    <div className="inline-time-wheel" role="group" aria-label="Heure">
      <div className="inline-time-wheel__columns">
        <span className="inline-time-wheel__band" aria-hidden />
        <WheelColumn
          labels={HOUR_LABELS}
          selectedIndex={hour}
          onSelect={pickHour}
          ariaLabel="Heures"
        />
        <span className="inline-time-wheel__colon" aria-hidden>
          :
        </span>
        <WheelColumn
          labels={MINUTE_LABELS}
          selectedIndex={minuteIndex}
          onSelect={pickMinute}
          ariaLabel="Minutes"
        />
      </div>
    </div>
  );
}
