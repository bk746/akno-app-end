import { useEffect, useRef, useState } from "react";
import { useAgenda, type AppointmentType } from "../../store/agenda";
import { memberFullName, memberInitials, useTeam } from "../../store/team";
import "./NewAppointment.css";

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
  const { appointments, addAppointment, updateAppointment } = useAgenda();
  const existing = appointmentId
    ? appointments.find((a) => a.id === appointmentId)
    : undefined;
  const isEdit = !!existing;
  const { members } = useTeam();
  const clientRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  const [client, setClient] = useState(existing?.client ?? "");
  const [address, setAddress] = useState(existing?.address ?? "");
  const [subject, setSubject] = useState(existing?.subject ?? "");
  const [date, setDate] = useState(existing?.date ?? "");
  const [start, setStart] = useState(existing?.start ?? "");
  const [end, setEnd] = useState(existing?.end ?? "");
  const [type, setType] = useState<AppointmentType>(existing?.type ?? "devis");
  const [employeeId, setEmployeeId] = useState<string | null>(
    existing?.employeeId ?? null,
  );
  const [notes, setNotes] = useState(existing?.notes ?? "");

  const canSave = client.trim().length > 0 && date.trim().length > 0;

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

  const handleSave = () => {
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
    if (isEdit && appointmentId) {
      updateAppointment(appointmentId, draft);
    } else {
      addAppointment(draft);
    }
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

        <div className="new-appointment__card">
          <label className="new-appointment__label" htmlFor="new-appt-date">
            Date
          </label>
          <input
            id="new-appt-date"
            type="date"
            className="new-appointment__field"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <div className="new-appointment__sep" />
          <label className="new-appointment__label" htmlFor="new-appt-start">
            Début
          </label>
          <input
            id="new-appt-start"
            type="time"
            className="new-appointment__field"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
          <div className="new-appointment__sep" />
          <label className="new-appointment__label" htmlFor="new-appt-end">
            Fin
          </label>
          <input
            id="new-appt-end"
            type="time"
            className="new-appointment__field"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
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
        <button
          type="button"
          className="new-appointment__save"
          disabled={!canSave}
          onClick={handleSave}
        >
          Enregistrer
        </button>
      </footer>
    </div>
  );
}