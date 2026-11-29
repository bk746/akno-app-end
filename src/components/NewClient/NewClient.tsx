import { useRef, useState } from "react";
import "./NewClient.css";

export type NewClientDraft = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
};

export type NewClientProps = {
  onClose: () => void;
  onSave: (draft: NewClientDraft) => void;
};

export function NewClient({ onClose, onSave }: NewClientProps) {
  const firstRef = useRef<HTMLInputElement>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");

  const canSave =
    firstName.trim().length > 0 && lastName.trim().length > 0;

  const handleSave = () => {
    if (!canSave) return;
    onSave({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      address: address.trim(),
      notes: notes.trim(),
    });
    onClose();
  };

  return (
    <div className="new-client">
      <h1 className="new-client__title">Nouveau client</h1>

      <div className="new-client__scroll">
        <div className="new-client__card">
          <input
            ref={firstRef}
            type="text"
            className="new-client__field"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder="Prénom"
            autoComplete="given-name"
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            className="new-client__field"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            placeholder="Nom"
            autoComplete="family-name"
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="tel"
            className="new-client__field"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Téléphone"
            autoComplete="tel"
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="email"
            className="new-client__field"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-mail"
            autoComplete="email"
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            className="new-client__field"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Adresse"
            autoComplete="street-address"
            enterKeyHint="next"
          />
        </div>

        <div className="new-client__card">
          <textarea
            className="new-client__field new-client__field--notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes"
            rows={4}
          />
        </div>
      </div>

      <div className="new-client__footer">
        <button
          type="button"
          className="new-client__save"
          disabled={!canSave}
          onClick={handleSave}
        >
          Enregistrer
        </button>
      </div>
    </div>
  );
}

export default NewClient;