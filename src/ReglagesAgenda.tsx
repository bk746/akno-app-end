import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Bell,
  Clock,
  MapPin,
  Palmtree,
  Route,
  Timer,
} from "lucide-react";
import {
  applyAgendaReglages,
  cloneAgendaReglages,
  DURATION_LABEL,
  formatHorairesSummary,
  formatHourMinute,
  formatZoneSummary,
  MIN_DELAY_LABEL,
  newClosedPeriodId,
  normalizeDaySchedule,
  NOTIFY_BEFORE_LABEL,
  readAgendaReglages,
  loadAgendaReglagesFromArtisans,
  TRAVEL_TIME_LABEL,
  WEEKDAY_LABEL,
  WEEKDAY_ORDER,
  type AgendaReglages,
  type DaySchedule,
  type DefaultDurationMinutes,
  type MinBookingDelay,
  type NotifyBeforeMinutes,
  type TravelTimeMinutes,
  type WeekdayId,
  type ZoneMode,
} from "./store/agendaReglages";
import { motionPopoverPhase, motionTransitionStandard } from "./lib/motion";
import {
  CARD,
  FOOTNOTE,
  ReglageChamp,
  ReglagesLargeTitle,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SettingsNavRow,
  SwitchRow,
  useReglagesScroll,
} from "./components/Facturation/ReglageChamp";
import {
  ReglagesInternalNavHost,
  ReglagesPushNav,
  useReglagesNav,
} from "./components/Facturation/ReglagesInternalNav";

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6);
const MINUTES = [0, 15, 30, 45] as const;

type PickAnchor = { top: number; left: number; width: number };

type TimeField =
  | "startHour"
  | "startMinute"
  | "endHour"
  | "endMinute"
  | "lunchStartHour"
  | "lunchStartMinute"
  | "lunchEndHour"
  | "lunchEndMinute";

function ReglagesValuePickMenu({
  anchor,
  options,
  onPick,
  onClose,
}: {
  anchor: PickAnchor;
  options: { id: string; label: string }[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const transition = motionTransitionStandard(reduceMotion);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: anchor.top + 8, left: anchor.left, originY: 0 });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const margin = 12;
    let top = anchor.top + 8;
    let originY = 0;
    let left = Math.min(anchor.left + anchor.width - w, window.innerWidth - w - margin);
    left = Math.max(margin, left);
    if (top + h > window.innerHeight - margin) {
      top = Math.max(margin, anchor.top - h - 8);
      originY = 1;
    }
    setPos({ top, left, originY });
  }, [anchor.left, anchor.top, anchor.width]);

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="pick-veil"
        role="presentation"
        style={{ position: "fixed", inset: 0, zIndex: 28200 }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={transition}
        onClick={onClose}
      />
      <motion.div
        ref={menuRef}
        role="menu"
        style={{
          position: "fixed",
          zIndex: 28201,
          top: pos.top,
          left: pos.left,
          minWidth: 200,
          maxHeight: "min(320px, 50vh)",
          overflowY: "auto",
          borderRadius: 14,
          background: "rgba(255,255,255,0.98)",
          boxShadow: "0 8px 24px rgba(0,0,0,0.16)",
          transformOrigin: `${pos.originY === 1 ? "bottom" : "top"} right`,
        }}
        initial={motionPopoverPhase(reduceMotion, "initial")}
        animate={motionPopoverPhase(reduceMotion, "animate")}
        exit={motionPopoverPhase(reduceMotion, "exit")}
        transition={transition}
        onClick={(e) => e.stopPropagation()}
      >
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            style={{
              display: "block",
              width: "100%",
              margin: 0,
              padding: "12px 16px",
              border: "none",
              background: "transparent",
              textAlign: "left",
              fontSize: 17,
              color: "#007aff",
              cursor: "pointer",
            }}
            onClick={() => {
              onClose();
              onPick(opt.id);
            }}
          >
            {opt.label}
          </button>
        ))}
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}

function StepperRow({
  label,
  value,
  min,
  max,
  onChange,
  last,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  last?: boolean;
}) {
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: 44,
        padding: "11px 16px",
      }}
    >
      <span style={{ flexShrink: 0, fontSize: 17, color: "#000" }}>{label}</span>
      <div
        style={{
          flex: 1,
          display: "flex",
          justifyContent: "flex-end",
          alignItems: "center",
          gap: 16,
        }}
      >
        <button
          type="button"
          aria-label="Diminuer"
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
          style={{
            width: 32,
            height: 32,
            border: "none",
            borderRadius: "50%",
            background: "rgba(120, 120, 128, 0.16)",
            color: "#007aff",
            fontSize: 20,
            cursor: value <= min ? "default" : "pointer",
            opacity: value <= min ? 0.35 : 1,
          }}
        >
          −
        </button>
        <span style={{ minWidth: 28, textAlign: "center", fontSize: 17, color: "#000" }}>
          {value}
        </span>
        <button
          type="button"
          aria-label="Augmenter"
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
          style={{
            width: 32,
            height: 32,
            border: "none",
            borderRadius: "50%",
            background: "rgba(120, 120, 128, 0.16)",
            color: "#007aff",
            fontSize: 20,
            cursor: value >= max ? "default" : "pointer",
            opacity: value >= max ? 0.35 : 1,
          }}
        >
          +
        </button>
      </div>
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </div>
  );
}

function MenuNavRow({
  label,
  summary,
  icon,
  iconBg,
  rowRef,
  onPress,
  last,
}: {
  label: string;
  summary: string;
  icon: ReactElement;
  iconBg: string;
  rowRef: RefObject<HTMLButtonElement | null>;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <button
      ref={rowRef}
      type="button"
      onClick={onPress}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 12,
        width: "100%",
        minHeight: 44,
        margin: 0,
        padding: "7px 16px",
        border: "none",
        background: "transparent",
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <span
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 29,
          height: 29,
          borderRadius: 7,
          background: iconBg,
          color: "#fff",
          flexShrink: 0,
        }}
      >
        {icon}
      </span>
      <span style={{ flexShrink: 0, fontSize: 17, color: "#000" }}>{label}</span>
      <span
        style={{
          flex: "1 1 0",
          minWidth: 0,
          marginLeft: 8,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          textAlign: "right",
          fontSize: 17,
          color: "rgba(60,60,67,0.6)",
        }}
      >
        {summary}
      </span>
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </button>
  );
}

function TimePickRow({
  label,
  value,
  onPress,
  last,
}: {
  label: string;
  value: string;
  onPress: (el: HTMLButtonElement) => void;
  last?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={(e) => onPress(e.currentTarget)}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        width: "100%",
        minHeight: 44,
        margin: 0,
        padding: "11px 16px",
        border: "none",
        background: "transparent",
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <span style={{ flexShrink: 0, fontSize: 17, color: "#000" }}>{label}</span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          marginLeft: 8,
          textAlign: "right",
          fontSize: 17,
          color: "#007aff",
        }}
      >
        {value}
      </span>
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </button>
  );
}

function ZoneSegmented({
  value,
  onChange,
}: {
  value: ZoneMode;
  onChange: (v: ZoneMode) => void;
}) {
  const options: { id: ZoneMode; label: string }[] = [
    { id: "radius", label: "Rayon" },
    { id: "cities", label: "Villes" },
  ];
  return (
    <div
      style={{
        display: "flex",
        gap: 4,
        margin: "4px 16px 14px",
        padding: 3,
        borderRadius: 9,
        background: "rgba(120, 120, 128, 0.16)",
      }}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            style={{
              flex: 1,
              margin: 0,
              padding: "6px 4px",
              border: "none",
              borderRadius: 7,
              background: active ? "#fff" : "transparent",
              boxShadow: active ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
              color: "#000",
              fontSize: 13,
              fontWeight: active ? 600 : 400,
              cursor: "pointer",
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* AD-96 · chaque modification d'un sous-écran est enregistrée tout de suite (comme Réglages iOS),
   pas seulement au tap sur « OK » : fermer l'app ou revenir en arrière ne perd plus rien. */
function useCommitOnChange(value: unknown, commit: () => void): void {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    commit();
  }, [value]);
}

function ReglagesHorairesScreen({
  settings,
  onChange,
}: {
  settings: AgendaReglages;
  onChange: (next: AgendaReglages) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [draft, setDraft] = useState(() =>
    cloneAgendaReglages(settings).horaires.days,
  );
  const [timePick, setTimePick] = useState<{
    anchor: PickAnchor;
    day: WeekdayId;
    field: TimeField;
    hour: boolean;
  } | null>(null);

  /* AD-96 · comme dans Réglages iOS, revenir en arrière garde les modifications (avant : seul « OK »
     enregistrait, la flèche retour ou la flèche ronde de la page les jetaient sans prévenir). */
  const commit = useCallback(() => {
    const latest = readAgendaReglages();
    onChange(
      applyAgendaReglages({
        ...latest,
        horaires: { ...latest.horaires, days: draft },
      }),
    );
  }, [draft, onChange]);
  useCommitOnChange(draft, commit);
  const save = () => {
    commit();
    nav.pop();
  };

  const patchDay = (day: WeekdayId, partial: Partial<DaySchedule>) => {
    setDraft({ ...draft, [day]: normalizeDaySchedule({ ...draft[day], ...partial }) });
  };

  /* AD-97 · comme le sélecteur d'heures iOS : une fin avant (ou égale) au début n'est pas proposée. */
  const timeOptions = (tp: NonNullable<typeof timePick>): number[] => {
    const all = tp.hour ? HOURS : [...MINUTES];
    const isEnd = tp.field === "endHour" || tp.field === "endMinute" ||
      tp.field === "lunchEndHour" || tp.field === "lunchEndMinute";
    if (!isEnd) return all;
    const d = draft[tp.day];
    const lunch = tp.field.startsWith("lunch");
    const start = lunch
      ? d.lunchStartHour * 60 + d.lunchStartMinute
      : d.startHour * 60 + d.startMinute;
    const endHour = lunch ? d.lunchEndHour : d.endHour;
    const valid = tp.hour
      ? HOURS.filter((h) => h * 60 + 45 > start)
      : MINUTES.filter((m) => endHour * 60 + m > start);
    return valid.length ? valid : all;
  };

  const openTimePick = (
    el: HTMLElement,
    day: WeekdayId,
    field: TimeField,
    hour: boolean,
  ) => {
    const rect = el.getBoundingClientRect();
    setTimePick({
      anchor: { top: rect.top, left: rect.left, width: rect.width },
      day,
      field,
      hour,
    });
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Horaires d'ouverture" onBack={save} onOk={save} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        {WEEKDAY_ORDER.map((dayId, index) => {
          const d = draft[dayId];
          return (
            <div key={dayId} style={{ marginBottom: index < 6 ? 16 : 0 }}>
              <p style={SECTION_TITLE}>{WEEKDAY_LABEL[dayId]}</p>
              <section style={CARD}>
                <SwitchRow
                  label="Ouvert"
                  checked={d.open}
                  onChange={(open) => patchDay(dayId, { open })}
                />
                {d.open ? (
                  <>
                    <TimePickRow
                      label="Début"
                      value={formatHourMinute(d.startHour, d.startMinute)}
                      onPress={(el) =>
                        openTimePick(el, dayId, "startHour", true)
                      }
                    />
                    <TimePickRow
                      label="Fin"
                      value={formatHourMinute(d.endHour, d.endMinute)}
                      onPress={(el) => openTimePick(el, dayId, "endHour", true)}
                    />
                    <SwitchRow
                      label="Pause midi"
                      checked={d.lunchBreak}
                      onChange={(lunchBreak) => patchDay(dayId, { lunchBreak })}
                    />
                    {d.lunchBreak ? (
                      <>
                        <TimePickRow
                          label="Pause début"
                          value={formatHourMinute(
                            d.lunchStartHour,
                            d.lunchStartMinute,
                          )}
                          onPress={(el) =>
                            openTimePick(el, dayId, "lunchStartHour", true)
                          }
                        />
                        <TimePickRow
                          label="Pause fin"
                          value={formatHourMinute(
                            d.lunchEndHour,
                            d.lunchEndMinute,
                          )}
                          onPress={(el) =>
                            openTimePick(el, dayId, "lunchEndHour", true)
                          }
                          last
                        />
                      </>
                    ) : null}
                  </>
                ) : (
                  <span
                    style={{
                      display: "block",
                      padding: "11px 16px",
                      fontSize: 15,
                      color: "#8e8e93",
                    }}
                  >
                    Fermé
                  </span>
                )}
              </section>
            </div>
          );
        })}
      </div>
      {timePick ? (
        <ReglagesValuePickMenu
          anchor={timePick.anchor}
          options={
            timePick.hour
              ? timeOptions(timePick).map((h) => ({ id: String(h), label: formatHourMinute(h, 0) }))
              : timeOptions(timePick).map((m) => ({
                  id: String(m),
                  label: m === 0 ? "00" : String(m),
                }))
          }
          onPick={(id) => {
            const v = Number.parseInt(id, 10);
            const d = { ...draft[timePick.day]! };
            d[timePick.field] = v;
            setDraft({ ...draft, [timePick.day]: normalizeDaySchedule(d) });
            if (timePick.hour && timePick.field.endsWith("Hour")) {
              const minuteField = `${timePick.field.slice(0, -4)}Minute` as TimeField;
              setTimePick({
                ...timePick,
                field: minuteField,
                hour: false,
              });
              return;
            }
            setTimePick(null);
          }}
          onClose={() => setTimePick(null)}
        />
      ) : null}
    </div>
  );
}

function ReglagesCongesScreen({
  settings,
  onChange,
}: {
  settings: AgendaReglages;
  onChange: (next: AgendaReglages) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [periods, setPeriods] = useState(() =>
    settings.horaires.closedPeriods.map((p) => ({ ...p })),
  );
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const commit = useCallback(() => {
    const latest = readAgendaReglages();
    onChange(
      applyAgendaReglages({
        ...latest,
        horaires: { ...latest.horaires, closedPeriods: periods },
      }),
    );
  }, [periods, onChange]);
  useCommitOnChange(periods, commit);
  const save = () => {
    commit();
    nav.pop();
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Congés et jours fermés" onBack={save} onOk={save} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          {periods.length === 0 ? (
            <p style={{ margin: 0, padding: "12px 16px", color: "#8e8e93", fontSize: 15 }}>
              Aucune période.
            </p>
          ) : (
            periods.map((p, index) => (
              <div
                key={p.id}
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "11px 16px",
                }}
              >
                <button
                  type="button"
                  aria-label="Supprimer"
                  onClick={() => setPeriods(periods.filter((x) => x.id !== p.id))}
                  style={{
                    width: 28,
                    height: 28,
                    border: "none",
                    borderRadius: "50%",
                    background: "#ff3b30",
                    color: "#fff",
                    fontSize: 18,
                    cursor: "pointer",
                    flexShrink: 0,
                  }}
                >
                  −
                </button>
                <span style={{ flex: 1, fontSize: 17 }}>
                  {p.from} → {p.to}
                </span>
                {index < periods.length - 1 ? (
                  <span
                    aria-hidden
                    style={{
                      position: "absolute",
                      right: 0,
                      bottom: 0,
                      left: 44,
                      height: 0.5,
                      background: "rgba(60, 60, 67, 0.12)",
                    }}
                  />
                ) : null}
              </div>
            ))
          )}
        </section>
        <section style={{ ...CARD, marginTop: 16 }}>
          <ReglageChamp label="Du" value={from} editing onChange={setFrom} inputMode="numeric" />
          <ReglageChamp label="Au" value={to} editing onChange={setTo} inputMode="numeric" last />
        </section>
        <button
          type="button"
          onClick={() => {
            if (!from.trim() || !to.trim()) return;
            setPeriods([
              ...periods,
              { id: newClosedPeriodId(), from: from.trim(), to: to.trim() },
            ]);
            setFrom("");
            setTo("");
          }}
          style={{
            display: "block",
            width: "calc(100% - 32px)",
            margin: "16px 16px 0",
            padding: "12px 16px",
            border: "none",
            borderRadius: 12,
            background: "#007aff",
            color: "#fff",
            fontSize: 17,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Ajouter une période
        </button>
        <p style={FOOTNOTE}>
          Ces jours sont exclus des créneaux proposés aux clients.
        </p>
      </div>
    </div>
  );
}

function ReglagesZoneScreen({
  settings,
  onChange,
}: {
  settings: AgendaReglages;
  onChange: (next: AgendaReglages) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [zone, setZone] = useState(() => ({
    ...settings.zone,
    cities: [...settings.zone.cities],
  }));
  const [newCity, setNewCity] = useState("");

  const commit = useCallback(() => {
    onChange(applyAgendaReglages({ ...readAgendaReglages(), zone }));
  }, [zone, onChange]);
  useCommitOnChange(zone, commit);
  const save = () => {
    commit();
    nav.pop();
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Zone d'intervention" onBack={save} onOk={save} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          <p style={{ margin: "8px 16px 0", fontSize: 17, color: "#000" }}>Mode</p>
          <ZoneSegmented
            value={zone.mode}
            onChange={(mode) => setZone({ ...zone, mode })}
          />
          {zone.mode === "radius" ? (
            <StepperRow
              label="Rayon"
              value={zone.radiusKm}
              min={5}
              max={100}
              onChange={(radiusKm) => setZone({ ...zone, radiusKm })}
              last
            />
          ) : (
            <>
              {zone.cities.map((city, index) => (
                <div
                  key={`${city}-${index}`}
                  style={{
                    position: "relative",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "11px 16px",
                  }}
                >
                  <button
                    type="button"
                    aria-label="Supprimer"
                    onClick={() =>
                      setZone({
                        ...zone,
                        cities: zone.cities.filter((_, i) => i !== index),
                      })
                    }
                    style={{
                      width: 28,
                      height: 28,
                      border: "none",
                      borderRadius: "50%",
                      background: "#ff3b30",
                      color: "#fff",
                      fontSize: 18,
                      cursor: "pointer",
                    }}
                  >
                    −
                  </button>
                  <span style={{ fontSize: 17 }}>{city}</span>
                </div>
              ))}
              <ReglageChamp
                label="Ajouter une ville"
                value={newCity}
                editing
                onChange={setNewCity}
              />
              <button
                type="button"
                onClick={() => {
                  const t = newCity.trim();
                  if (!t) return;
                  setZone({ ...zone, cities: [...zone.cities, t] });
                  setNewCity("");
                }}
                style={{
                  display: "block",
                  width: "calc(100% - 64px)",
                  margin: "8px 16px 12px",
                  padding: "10px 12px",
                  border: "none",
                  borderRadius: 10,
                  background: "rgba(120, 120, 128, 0.16)",
                  color: "#007aff",
                  fontSize: 15,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Ajouter
              </button>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function ReglagesHome({
  settings,
  onSettingsChange,
}: {
  settings: AgendaReglages;
  onSettingsChange: (next: AgendaReglages) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const [pick, setPick] = useState<{
    anchor: PickAnchor;
    kind:
      | "duration"
      | "travel"
      | "delay"
      | "notify";
  } | null>(null);
  const durationRef = useRef<HTMLButtonElement>(null);
  const travelRef = useRef<HTMLButtonElement>(null);
  const delayRef = useRef<HTMLButtonElement>(null);
  const notifyRef = useRef<HTMLButtonElement>(null);

  const open = (key: string, screen: ReactElement) => nav.push(key, screen);

  const patch = (partial: Partial<AgendaReglages>) => {
    onSettingsChange(applyAgendaReglages({ ...settings, ...partial }));
  };

  const openPick = (
    ref: RefObject<HTMLButtonElement | null>,
    kind: NonNullable<typeof pick>["kind"],
  ) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPick({ anchor: { top: rect.top, left: rect.left, width: rect.width }, kind });
  };

  const pickOptions = (): { id: string; label: string }[] => {
    if (!pick) return [];
    switch (pick.kind) {
      case "duration":
        return ([30, 60, 90, 120, 240] as DefaultDurationMinutes[]).map((id) => ({
          id: String(id),
          label: DURATION_LABEL[id],
        }));
      case "travel":
        return ([15, 30, 45, 60] as TravelTimeMinutes[]).map((id) => ({
          id: String(id),
          label: TRAVEL_TIME_LABEL[id],
        }));
      case "delay":
        return (Object.keys(MIN_DELAY_LABEL) as MinBookingDelay[]).map((id) => ({
          id,
          label: MIN_DELAY_LABEL[id],
        }));
      case "notify":
        return (Object.keys(NOTIFY_BEFORE_LABEL) as NotifyBeforeMinutes[]).map((id) => ({
          id: String(id),
          label: NOTIFY_BEFORE_LABEL[id],
        }));
      default:
        return [];
    }
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Réglages"
        scrollProgress={scrollProgress}
        editing={false}
        showEditControls={false}
        onEdit={() => {}}
        onCancel={() => {}}
        onSave={() => {}}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          Réglages
        </ReglagesLargeTitle>

        <p style={SECTION_TITLE}>Horaires</p>
        <section style={CARD}>
          <SettingsNavRow
            label="Horaires d'ouverture"
            summary={formatHorairesSummary(settings.horaires.days)}
            icon={<Clock size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "horaires",
                <ReglagesHorairesScreen settings={settings} onChange={onSettingsChange} />,
              )
            }
          />
          <SettingsNavRow
            label="Congés et jours fermés"
            summary={String(settings.horaires.closedPeriods.length)}
            icon={<Palmtree size={17} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() =>
              open(
                "conges",
                <ReglagesCongesScreen settings={settings} onChange={onSettingsChange} />,
              )
            }
            last
          />
        </section>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Rendez-vous</p>
        <section style={CARD}>
          <MenuNavRow
            rowRef={durationRef}
            label="Durée par défaut"
            summary={DURATION_LABEL[settings.rendezVous.defaultDuration]}
            icon={<Timer size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() => openPick(durationRef, "duration")}
          />
          <MenuNavRow
            rowRef={travelRef}
            label="Temps de trajet"
            summary={TRAVEL_TIME_LABEL[settings.rendezVous.travelTime]}
            icon={<Route size={17} strokeWidth={2.2} />}
            iconBg="#ff9500"
            onPress={() => openPick(travelRef, "travel")}
          />
          <MenuNavRow
            rowRef={delayRef}
            label="Délai minimum"
            summary={MIN_DELAY_LABEL[settings.rendezVous.minDelay]}
            icon={<Clock size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() => openPick(delayRef, "delay")}
          />
          <StepperRow
            label="RDV max par jour"
            value={settings.rendezVous.maxPerDay}
            min={1}
            max={10}
            onChange={(maxPerDay) =>
              patch({
                rendezVous: { ...settings.rendezVous, maxPerDay },
              })
            }
            last
          />
        </section>
        <p style={FOOTNOTE}>
          L&apos;IA ne propose que des créneaux qui respectent ces règles.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Zone</p>
        <section style={CARD}>
          <SettingsNavRow
            label="Zone d'intervention"
            summary={formatZoneSummary(settings.zone)}
            icon={<MapPin size={17} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() =>
              open(
                "zone",
                <ReglagesZoneScreen settings={settings} onChange={onSettingsChange} />,
              )
            }
            last
          />
        </section>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Rappels</p>
        <section style={CARD}>
          <SwitchRow
            label="SMS au client la veille"
            checked={settings.rappels.smsVeille}
            onChange={(smsVeille) =>
              patch({ rappels: { ...settings.rappels, smsVeille } })
            }
          />
          <MenuNavRow
            rowRef={notifyRef}
            label="Me prévenir avant un RDV"
            summary={NOTIFY_BEFORE_LABEL[settings.rappels.notifyBefore]}
            icon={<Bell size={17} strokeWidth={2.2} />}
            iconBg="#ff9500"
            onPress={() => openPick(notifyRef, "notify")}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Aucun SMS n&apos;est envoyé pour l&apos;instant, activé à la mise en ligne.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Calendrier</p>
        <section style={CARD}>
          <SwitchRow
            label="Synchroniser avec l'iPhone"
            checked={settings.calendrier.syncIphone}
            onChange={() => {}}
            disabled
            last
          />
        </section>
        <p style={FOOTNOTE}>Disponible dans l&apos;app iPhone.</p>
      </div>

      {pick ? (
        <ReglagesValuePickMenu
          anchor={pick.anchor}
          options={pickOptions()}
          onPick={(id) => {
            if (pick.kind === "duration") {
              patch({
                rendezVous: {
                  ...settings.rendezVous,
                  defaultDuration: Number(id) as DefaultDurationMinutes,
                },
              });
            } else if (pick.kind === "travel") {
              patch({
                rendezVous: {
                  ...settings.rendezVous,
                  travelTime: Number(id) as TravelTimeMinutes,
                },
              });
            } else if (pick.kind === "delay") {
              patch({
                rendezVous: {
                  ...settings.rendezVous,
                  minDelay: id as MinBookingDelay,
                },
              });
            } else if (pick.kind === "notify") {
              patch({
                rappels: {
                  ...settings.rappels,
                  notifyBefore: id as NotifyBeforeMinutes,
                },
              });
            }
            setPick(null);
          }}
          onClose={() => setPick(null)}
        />
      ) : null}
    </div>
  );
}

export function ReglagesAgenda() {
  const [settings, setSettings] = useState(() => readAgendaReglages());
  // AD-51 · la base fait foi (horaires de la réceptionniste, durée des RDV…).
  useEffect(() => {
    let alive = true;
    void loadAgendaReglagesFromArtisans().then((r) => {
      if (alive && r) setSettings(r);
    });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <ReglagesInternalNavHost>
      <ReglagesHome settings={settings} onSettingsChange={setSettings} />
    </ReglagesInternalNavHost>
  );
}

export default ReglagesAgenda;