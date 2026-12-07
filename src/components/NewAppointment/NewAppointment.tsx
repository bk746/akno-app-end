import { useCallback, useEffect, useRef, useState } from "react";
import { useAgenda, type AppointmentType } from "../../store/agenda";
import { memberFullName, memberInitials, useTeam } from "../../store/team";
import {
  formatCalendarPill,
  InlineCalendar,
} from "../NewChantier/InlineCalendar";
import "../NewChantier/InlineCalendar.css";
import {
  addHoursToTime,
  formatAppointmentTimeLabel,
  InlineTimeWheel,
  nextHalfHourTime,
} from "./InlineTimeWheel";
import "./InlineTimeWheel.css";
import "./NewAppointment.css";

function isoToday(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

type OpenPicker = "date" | "start" | "end" | null;

const TYPE_OPTIONS: { id: AppointmentType; label: string }[] = [
  { id: "devis", label: "Devis" },
  { id: "chantier", label: "Chantier" },
  { id: "depannage", label: "Dépannage" },
];

export type NewAppointmentProps = {
  onClose: () => void;
  appointmentId?: string;
};

export function NewAppointment({ onClose, appointmentId }: NewAppointmentProps) {
  const { appointments, addAppointment, updateAppointment, persistError } =
    useAgenda();
  const existing = appointmentId
    ? appointments.find((a) => a.id === appointmentId)
    : undefined;
  const isEdit = !!existing;
  const { members } = useTeam();
  const clientRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  const defaultStart = nextHalfHourTime();
  const [client, setClient] = useState(existing?.client ?? "");
  const [address, setAddress] = useState(existing?.address ?? "");
  const [subject, setSubject] = useState(existing?.subject ?? "");
  const [date, setDate] = useState(existing?.date ?? isoToday());
  const [start, setStart] = useState(existing?.start ?? defaultStart);
  const [end, setEnd] = useState(
    existing?.end ?? addHoursToTime(existing?.start ?? defaultStart, 1),
  );
  const [openPicker, setOpenPicker] = useState<OpenPicker>(null);
  const [type, setType] = useState<AppointmentType>(existing?.type ?? "devis");
  const [employeeId, setEmployeeId] = useState<string | null>(
    existing?.employeeId ?? null,
  );
  const [notes, setNotes] = useState(existing?.notes ?? "");

  const canSave = client.trim().length > 0 && date.trim().length > 0;

  const togglePicker = useCallback((target: Exclude<OpenPicker, null>) => {
    setOpenPicker((cur) => (cur === target ? null : target));
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(() => clientRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  const growNotes = () => {
    const el = notesRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  const handleSave = async () => {
    if (!canSave) return;
    const draft = {
      client: client.trim(),
      address: address.trim(),
      subject: subject.trim(),
      date,
      start: start || "09:00",
      end: end || "10:00",
      type,
      employeeId,
      notes: notes.trim(),
    };
    const result =
      isEdit && appointmentId
        ? await updateAppointment(appointmentId, draft)
        : await addAppointment(draft);
    if (!result.ok) return;
    onClose();
  };

  return (
    <div className="new-appointment">
      <h1 className="new-appointment__title">
        {isEdit ? "Modifier le rendez-vous" : "Nouveau rendez-vous"}
      </h1>

      <div className="new-appointment__scroll">
        <div className="new-appointment__card">
          <input
            ref={clientRef}
            type="text"
            className="new-appointment__field new-appointment__field--strong"
            data-tour="mission-rdv-client"
            value={client}
            onChange={(e) => setClient(e.target.value)}
            placeholder="Client"
            autoComplete="off"
          />
          <div className="new-appointment__sep" />
          <input
            type="text"
            className="new-appointment__field"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Adresse"
            autoComplete="off"
          />
          <div className="new-appointment__sep" />
          <input
            type="text"
            className="new-appointment__field"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Objet"
            autoComplete="off"
          />
        </div>

        <div className="new-appointment__card new-appointment__card--pickers">
          <button
            type="button"
            className="new-appointment__pill-row"
            onClick={() => togglePicker("date")}
            aria-expanded={openPicker === "date"}
          >
            <span className="new-appointment__pill-label">Date</span>
            <span
              className={`new-appointment__pill-value${
                openPicker === "date"
                  ? " new-appointment__pill-value--active"
                  : ""
              }`}
            >
              {formatCalendarPill(date)}
            </span>
          </button>
          <div
            className={`new-appointment__picker-slot${
              openPicker === "date" ? " new-appointment__picker-slot--open" : ""
            }`}
          >
            <div className="new-appointment__picker-slot-inner">
              {openPicker === "date" ? (
                <InlineCalendar
                  value={date}
                  onSelect={(iso) => {
                    setDate(iso);
                    setOpenPicker(null);
                  }}
                />
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className="new-appointment__pill-row"
            onClick={() => togglePicker("start")}
            aria-expanded={openPicker === "start"}
          >
            <span className="new-appointment__pill-label">Début</span>
            <span
              className={`new-appointment__pill-value${
                openPicker === "start"
                  ? " new-appointment__pill-value--active"
                  : ""
              }`}
            >
              {formatAppointmentTimeLabel(start)}
            </span>
          </button>
          <div
            className={`new-appointment__picker-slot${
              openPicker === "start" ? " new-appointment__picker-slot--open" : ""
            }`}
          >
            <div className="new-appointment__picker-slot-inner">
              {openPicker === "start" ? (
                <InlineTimeWheel
                  value={start}
                  onChange={(t) => {
                    setStart(t);
                    setEnd((prev) => {
                      const [sh, sm] = t.split(":").map(Number);
                      const [eh, em] = (prev || t).split(":").map(Number);
                      if (eh * 60 + em <= sh * 60 + sm) {
                        return addHoursToTime(t, 1);
                      }
                      return prev;
                    });
                  }}
                />
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className="new-appointment__pill-row new-appointment__pill-row--last"
            onClick={() => togglePicker("end")}
            aria-expanded={openPicker === "end"}
          >
            <span className="new-appointment__pill-label">Fin</span>
            <span
              className={`new-appointment__pill-value${
                openPicker === "end"
                  ? " new-appointment__pill-value--active"
                  : ""
              }`}
            >
              {formatAppointmentTimeLabel(end)}
            </span>
          </button>
          <div
            className={`new-appointment__picker-slot${
              openPicker === "end" ? " new-appointment__picker-slot--open" : ""
            }`}
          >
            <div className="new-appointment__picker-slot-inner">
              {openPicker === "end" ? (
                <InlineTimeWheel value={end} onChange={setEnd} />
              ) : null}
            </div>
          </div>
        </div>

        <div className="new-appointment__card new-appointment__card--segmented">
          <p className="new-appointment__label">Type</p>
          <div className="new-appointment__type-seg" role="tablist">
            {TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={type === opt.id}
                className={`new-appointment__type-btn${type === opt.id ? " new-appointment__type-btn--active" : ""}`}
                onClick={() => setType(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="new-appointment__card new-appointment__card--team">
          <button
            type="button"
            className={`new-appointment__member${employeeId === null ? " new-appointment__member--picked" : ""}`}
            onClick={() => setEmployeeId(null)}
          >
            <span
              className="new-appointment__avatar new-appointment__avatar--none"
              aria-hidden
            >
              —
            </span>
            <span className="new-appointment__member-name">Aucun</span>
            <span className="new-appointment__check" aria-hidden />
          </button>
          {members.map((m) => {
            const picked = employeeId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`new-appointment__member${picked ? " new-appointment__member--picked" : ""}`}
                onClick={() => setEmployeeId(m.id)}
              >
                <span
                  className="new-appointment__avatar"
                  style={{ background: m.color }}
                  aria-hidden
                >
                  {memberInitials(m)}
                </span>
                <span className="new-appointment__member-name">
                  {memberFullName(m)}
                </span>
                <span className="new-appointment__check" aria-hidden />
              </button>
            );
          })}
        </div>

        <div className="new-appointment__card">
          <textarea
            ref={notesRef}
            className="new-appointment__textarea"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              growNotes();
            }}
            placeholder="Notes"
            rows={3}
          />
        </div>
      </div>

      <footer className="new-appointment__footer">
        {persistError ? (
          <p role="alert" style={{ margin: "0 0 8px", color: "#ff3b30", fontSize: 15, textAlign: "center" }}>
            {persistError}
          </p>
        ) : null}
        <button
          type="button"
          className="new-appointment__save"
          data-tour="mission-rdv-save"
          disabled={!canSave}
          onClick={() => void handleSave()}
        >
          Enregistrer
        </button>
      </footer>
    </div>
  );
}