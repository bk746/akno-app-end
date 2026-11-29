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

  const handleOk = () => {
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
      <div className="new-note__nav">
        <button type="button" className="new-note__nav-btn" onClick={onClose}>
          Annuler
        </button>
        <h2 className="new-note__nav-title">Nouvelle note</h2>
        <button
          type="button"
          className="new-note__nav-btn new-note__nav-btn--ok"
          disabled={!canSave}
          onClick={handleOk}
        >
          OK
        </button>
      </div>

      <div className="new-note__scroll">
        <div className="new-note__group">
          <label className="new-note__field">
            <span className="new-note__field-label">Nom du client</span>
            <input
              ref={nameRef}
              type="text"
              className="new-note__input"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Ex. Isabelle Roche"
              autoComplete="off"
            />
          </label>
          <div className="new-note__separator" />
          <label className="new-note__field">
            <span className="new-note__field-label">Objet</span>
            <input
              type="text"
              className="new-note__input"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ex. Panne électrique"
              autoComplete="off"
            />
          </label>
        </div>

        <div className="new-note__group">
          <label className="new-note__field new-note__field--stacked">
            <span className="new-note__field-label">Description</span>
            <textarea
              ref={descriptionRef}
              className="new-note__textarea"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                growDescription();
              }}
              placeholder="Détails de la demande…"
              rows={3}
            />
          </label>
        </div>

        <div className="new-note__group">
          <label className="new-note__toggle-row">
            <span className="new-note__toggle-label">Urgent</span>
            <span className="new-note__switch-wrap">
              <input
                type="checkbox"
                className="new-note__switch new-note__switch--urgent"
                checked={urgent}
                onChange={(e) => setUrgent(e.target.checked)}
                role="switch"
                aria-checked={urgent}
              />
            </span>
          </label>
          <div className="new-note__separator" />
          <label className="new-note__toggle-row">
            <span className="new-note__toggle-label">À rappeler</span>
            <span className="new-note__switch-wrap">
              <input
                type="checkbox"
                className="new-note__switch new-note__switch--recall"
                checked={toRecall}
                onChange={(e) => setToRecall(e.target.checked)}
                role="switch"
                aria-checked={toRecall}
              />
            </span>
          </label>
        </div>
      </div>
    </div>
  );
}

export default NewNote;