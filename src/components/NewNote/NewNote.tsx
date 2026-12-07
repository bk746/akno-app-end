import { useEffect, useRef, useState } from "react";
import { CircleAlert, Phone } from "lucide-react";
import { insertCallFromNote } from "../../store/calls";
import "./NewNote.css";

export type NewNoteProps = {
  onClose: () => void;
};

export type NewNoteDraft = {
  clientName: string;
  subject: string;
  description: string;
  urgent: boolean;
  toRecall: boolean;
};

export function NewNote({ onClose }: NewNoteProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  const [clientName, setClientName] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [toRecall, setToRecall] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  const canSave = clientName.trim().length > 0 && !saving;

  useEffect(() => {
    const id = requestAnimationFrame(() => nameRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  const growDescription = () => {
    const el = descriptionRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  const handleSave = () => {
    if (!canSave) return;
    const note: NewNoteDraft = {
      clientName: clientName.trim(),
      subject: subject.trim(),
      description: description.trim(),
      urgent,
      toRecall,
    };
    const notes = [note.subject, note.description].filter(Boolean).join("\n\n");
    setSaveError("");
    setSaving(true);
    void insertCallFromNote({
      nomClient: note.clientName,
      notes,
      motif: note.subject || undefined,
      rappelSouhaite: note.toRecall,
      urgent: note.urgent,
    }).then((result) => {
      setSaving(false);
      if (!result.ok) {
        setSaveError(result.error);
        return;
      }
      onClose();
    });
  };

  return (
    <div className="new-note">
      <h1 className="new-note__title">Nouvelle note</h1>

      <div className="new-note__scroll">
        <div className="new-note__card">
          <input
            ref={nameRef}
            type="text"
            className="new-note__field new-note__field--name"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Nom du client"
            autoComplete="off"
          />
          <div className="new-note__sep" />
          <input
            type="text"
            className="new-note__field new-note__field--subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Objet"
            autoComplete="off"
          />
          <div className="new-note__sep" />
          <textarea
            ref={descriptionRef}
            className="new-note__field new-note__field--description"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              growDescription();
            }}
            placeholder="Ajoute une description…"
            rows={3}
          />
        </div>

        <div className="new-note__card new-note__card--flags">
          <label className="new-note__flag-row">
            <span className="new-note__flag-icon new-note__flag-icon--urgent" aria-hidden>
              <CircleAlert size={17} strokeWidth={2.4} />
            </span>
            <span className="new-note__flag-label">Urgent</span>
            <input
              type="checkbox"
              className="new-note__switch new-note__switch--urgent"
              checked={urgent}
              onChange={(e) => setUrgent(e.target.checked)}
              role="switch"
              aria-checked={urgent}
            />
          </label>
          <div className="new-note__sep new-note__sep--inset" />
          <label className="new-note__flag-row">
            <span className="new-note__flag-icon new-note__flag-icon--recall" aria-hidden>
              <Phone size={16} strokeWidth={2.2} />
            </span>
            <span className="new-note__flag-label">À rappeler</span>
            <input
              type="checkbox"
              className="new-note__switch new-note__switch--recall"
              data-tour="mission-note-recall"
              checked={toRecall}
              onChange={(e) => setToRecall(e.target.checked)}
              role="switch"
              aria-checked={toRecall}
            />
          </label>
        </div>

        <p className="new-note__hint">La note apparaîtra dans Réception.</p>
        {saveError ? (
          <p className="new-note__hint" role="alert">
            {saveError}
          </p>
        ) : null}
      </div>

      <div className="new-note__footer">
        <button
          type="button"
          className="new-note__save"
          data-tour="mission-note-save"
          disabled={!canSave}
          onClick={handleSave}
        >
          {saving ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
    </div>
  );
}

export default NewNote;