import { useEffect, useRef, useState } from "react";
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

  const canSave = clientName.trim().length > 0;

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
    console.log(note);
    onClose();
  };

  return (
    <div className="new-note">
      <h1 className="new-note__title">Nouvelle note</h1>

      <div className="new-note__scroll">
        <input
          ref={nameRef}
          type="text"
          className="new-note__name"
          value={clientName}
          onChange={(e) => setClientName(e.target.value)}
          placeholder="Nom du client"
          autoComplete="off"
        />
        <input
          type="text"
          className="new-note__subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Objet"
          autoComplete="off"
        />
        <textarea
          ref={descriptionRef}
          className="new-note__description"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            growDescription();
          }}
          placeholder="Ajoute une description…"
          rows={2}
        />

        <div className="new-note__pills">
          <button
            type="button"
            className={`new-note__pill${urgent ? " new-note__pill--urgent-on" : ""}`}
            aria-pressed={urgent}
            onClick={() => setUrgent((v) => !v)}
          >
            Urgent
          </button>
          <button
            type="button"
            className={`new-note__pill${toRecall ? " new-note__pill--recall-on" : ""}`}
            aria-pressed={toRecall}
            onClick={() => setToRecall((v) => !v)}
          >
            À rappeler
          </button>
        </div>
      </div>

      <div className="new-note__footer">
        <button
          type="button"
          className="new-note__save"
          disabled={!canSave}
          onClick={handleSave}
        >
          Enregistrer
        </button>
      </div>
    </div>
  );
}

export default NewNote;