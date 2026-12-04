import { useCallback, useEffect, useRef, useState } from "react";
import { useAgenda } from "../../store/agenda";
import { memberFullName, memberInitials, useTeam } from "../../store/team";
import {
  formatCalendarPill,
  InlineCalendar,
} from "../NewChantier/InlineCalendar";
import "../NewChantier/InlineCalendar.css";
import "./NewTask.css";

export type NewTaskProps = {
  onClose: () => void;
};

function isoTodayForCalendar(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function NewTask({ onClose }: NewTaskProps) {
  const { addTask } = useAgenda();
  const { members } = useTeam();
  const titleRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [urgent, setUrgent] = useState(false);
  const [notes, setNotes] = useState("");
  const [duePickerOpen, setDuePickerOpen] = useState(false);

  const canSave = title.trim().length > 0;

  const toggleDuePicker = useCallback(() => {
    setDuePickerOpen((open) => !open);
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(() => titleRef.current?.focus());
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
    addTask({
      title: title.trim(),
      dueDate: dueDate.trim() || null,
      employeeId,
      urgent,
      notes: notes.trim(),
    });
    onClose();
  };

  return (
    <div className="new-task">
      <h1 className="new-task__title">Nouvelle tâche</h1>

      <div className="new-task__scroll">
        <div className="new-task__card">
          <input
            ref={titleRef}
            type="text"
            className="new-task__field new-task__field--title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Titre"
            autoComplete="off"
          />
        </div>

        <div className="new-task__card new-task__card--pickers">
          <button
            type="button"
            className="new-task__pill-row new-task__pill-row--last"
            onClick={toggleDuePicker}
            aria-expanded={duePickerOpen}
          >
            <span className="new-task__pill-label">Date d&apos;échéance</span>
            <span
              className={`new-task__pill-value${
                dueDate.trim()
                  ? ""
                  : " new-task__pill-value--placeholder"
              }${
                duePickerOpen ? " new-task__pill-value--active" : ""
              }`}
            >
              {dueDate.trim()
                ? formatCalendarPill(dueDate)
                : "Aucune"}
            </span>
          </button>
          <div
            className={`new-task__picker-slot${
              duePickerOpen ? " new-task__picker-slot--open" : ""
            }`}
          >
            <div className="new-task__picker-slot-inner">
              {duePickerOpen ? (
                <InlineCalendar
                  value={dueDate || isoTodayForCalendar()}
                  onSelect={(iso) => {
                    setDueDate(iso);
                    setDuePickerOpen(false);
                  }}
                />
              ) : null}
            </div>
          </div>
        </div>

        <div className="new-task__card new-task__card--team">
          <button
            type="button"
            className={`new-task__member${employeeId === null ? " new-task__member--picked" : ""}`}
            onClick={() => setEmployeeId(null)}
          >
            <span className="new-task__avatar new-task__avatar--none" aria-hidden>
              —
            </span>
            <span className="new-task__member-name">Aucun</span>
            <span className="new-task__check" aria-hidden />
          </button>
          {members.map((m) => {
            const picked = employeeId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`new-task__member${picked ? " new-task__member--picked" : ""}`}
                onClick={() => setEmployeeId(m.id)}
              >
                <span
                  className="new-task__avatar"
                  style={{ background: m.color }}
                  aria-hidden
                >
                  {memberInitials(m)}
                </span>
                <span className="new-task__member-name">{memberFullName(m)}</span>
                <span className="new-task__check" aria-hidden />
              </button>
            );
          })}
        </div>

        <div className="new-task__card new-task__card--flags">
          <label className="new-task__flag-row">
            <span className="new-task__flag-label">Urgent</span>
            <input
              type="checkbox"
              className="new-task__switch"
              checked={urgent}
              onChange={(e) => setUrgent(e.target.checked)}
              role="switch"
              aria-checked={urgent}
            />
          </label>
        </div>

        <div className="new-task__card">
          <textarea
            ref={notesRef}
            className="new-task__textarea"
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

      <footer className="new-task__footer">
        <button
          type="button"
          className="new-task__save"
          disabled={!canSave}
          onClick={handleSave}
        >
          Enregistrer
        </button>
      </footer>
    </div>
  );
}