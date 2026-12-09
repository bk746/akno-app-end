import { useEffect, useRef, useState } from "react";
import { DayPillStrip, ListGroup, ListRow } from "../ui";
import { SetupCollapse } from "./SetupFlowShell";
import {
  hoursVaryByDay,
  pickCommonHours,
  serializeSetupHours,
  SETUP_DAY_LABELS,
  SETUP_DAY_PILL_LABELS,
  type SetupDayHours,
  type SetupDayId,
} from "./setupHours";

function roundSetupTime(value: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return value;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  let total = Math.round((hours * 60 + minutes) / 15) * 15;
  if (total >= 24 * 60) total = 23 * 60 + 45;
  const roundedHours = Math.floor(total / 60);
  const roundedMinutes = total % 60;
  return `${String(roundedHours).padStart(2, "0")}:${String(roundedMinutes).padStart(2, "0")}`;
}

type SetupHoursEditorProps = {
  hours: SetupDayHours[];
  onChange: (hours: SetupDayHours[]) => void;
  reduceMotion: boolean;
};

export function SetupHoursEditor({
  hours,
  onChange,
  reduceMotion,
}: SetupHoursEditorProps) {
  const [hoursPerDay, setHoursPerDay] = useState(() => hoursVaryByDay(hours));
  const hoursKeyRef = useRef(serializeSetupHours(hours));

  useEffect(() => {
    const key = serializeSetupHours(hours);
    if (key !== hoursKeyRef.current) {
      hoursKeyRef.current = key;
      setHoursPerDay(hoursVaryByDay(hours));
    }
  }, [hours]);

  const toggleDayOpen = (dayId: SetupDayId) => {
    onChange(
      hours.map((row) => (row.id === dayId ? { ...row, open: !row.open } : row)),
    );
  };

  const onHoursPerDayChange = (enabled: boolean) => {
    setHoursPerDay(enabled);
    if (enabled) {
      const { start, end } = pickCommonHours(hours);
      onChange(hours.map((row) => (row.open ? { ...row, start, end } : row)));
    }
  };

  const commonHours = pickCommonHours(hours);

  const setCommonStart = (start: string) => {
    const rounded = roundSetupTime(start);
    onChange(hours.map((row) => (row.open ? { ...row, start: rounded } : row)));
  };

  const setCommonEnd = (end: string) => {
    const rounded = roundSetupTime(end);
    onChange(hours.map((row) => (row.open ? { ...row, end: rounded } : row)));
  };

  const setDayTime = (dayId: SetupDayId, field: "start" | "end", value: string) => {
    const rounded = roundSetupTime(value);
    onChange(
      hours.map((row) => (row.id === dayId ? { ...row, [field]: rounded } : row)),
    );
  };

  return (
    <div className="reception-setup__list">
      {!hoursPerDay ? (
        <ListGroup>
          <DayPillStrip
            items={hours.map((day) => ({
              id: day.id,
              label: SETUP_DAY_PILL_LABELS[day.id],
              on: day.open,
              ariaLabel: `${SETUP_DAY_LABELS[day.id]} ${day.open ? "ouvert" : "fermé"}`,
            }))}
            onToggle={(id) => toggleDayOpen(id as SetupDayId)}
          />
        </ListGroup>
      ) : null}
      {hoursPerDay ? (
        <SetupCollapse show reduceMotion={reduceMotion}>
          <ListGroup>
            {hours.map((day) => (
              <ListRow
                key={day.id}
                accessory="switch"
                switchOn={day.open}
                switchAriaLabel={`${SETUP_DAY_LABELS[day.id]} ouvert`}
                onSwitchChange={(open) =>
                  onChange(hours.map((row) => (row.id === day.id ? { ...row, open } : row)))
                }
              >
                <span className="ui-list-row__label">{SETUP_DAY_LABELS[day.id]}</span>
                {day.open ? (
                  <div className="ui-list-row__day-times">
                    <input
                      className="ui-time-pill"
                      type="time"
                      aria-label={`${SETUP_DAY_LABELS[day.id]} début`}
                      value={day.start}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => setDayTime(day.id, "start", event.target.value)}
                    />
                    <input
                      className="ui-time-pill"
                      type="time"
                      aria-label={`${SETUP_DAY_LABELS[day.id]} fin`}
                      value={day.end}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => setDayTime(day.id, "end", event.target.value)}
                    />
                  </div>
                ) : null}
              </ListRow>
            ))}
          </ListGroup>
        </SetupCollapse>
      ) : (
        <ListGroup>
          <ListRow
            label="De"
            value={
              <input
                className="ui-time-pill"
                type="time"
                aria-label="Heure de début pour les jours ouverts"
                value={commonHours.start}
                onChange={(event) => setCommonStart(event.target.value)}
              />
            }
          />
          <ListRow
            label="À"
            value={
              <input
                className="ui-time-pill"
                type="time"
                aria-label="Heure de fin pour les jours ouverts"
                value={commonHours.end}
                onChange={(event) => setCommonEnd(event.target.value)}
              />
            }
          />
        </ListGroup>
      )}
      <ListGroup>
        <ListRow
          label="Horaires différents selon les jours"
          accessory="switch"
          switchOn={hoursPerDay}
          switchAriaLabel="Horaires différents selon les jours"
          onSwitchChange={onHoursPerDayChange}
        />
      </ListGroup>
    </div>
  );
}