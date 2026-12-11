import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { ListRow } from "../ui/ListRow";
import { cleanSiren, formatSiren } from "../../lib/clientPro";
import "./NewClient.css";

export type NewClientDraft = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  /** Client professionnel : son SIREN (9 chiffres) figure sur les factures. */
  pro: boolean;
  /** SIREN sans espaces ; vide si non renseigné. */
  siren: string;
};

export type NewClientProps = {
  onClose: () => void;
  onSave: (draft: NewClientDraft) => void;
  /**
   * Intégré dans une feuille avec barre de navigation : pas de grand titre ni
   * de bouton en bas (le parent affiche « Ajouter » en haut à droite), et pas
   * de préremplissage de contact iOS.
   */
  embedded?: boolean;
  /** Reçoit la fonction d'enregistrement (bouton de la barre du parent). */
  submitRef?: MutableRefObject<(() => void) | null>;
  onCanSaveChange?: (canSave: boolean) => void;
};

function formatNewClientAddress(
  street: string,
  postal: string,
  city: string,
): string {
  const s = street.trim();
  const p = postal.trim();
  const c = city.trim();
  const cpCity = [p, c].filter(Boolean).join(" ");
  if (s && cpCity) return `${s}, ${cpCity}`;
  if (s) return s;
  return cpCity;
}

export function NewClient({
  onClose,
  onSave,
  embedded = false,
  submitRef,
  onCanSaveChange,
}: NewClientProps) {
  const firstRef = useRef<HTMLInputElement>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [streetAddress, setStreetAddress] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [city, setCity] = useState("");
  const [notes, setNotes] = useState("");
  const [pro, setPro] = useState(false);
  const [siren, setSiren] = useState("");

  /* SIREN partiel (1 à 8 chiffres) : message clair et enregistrement bloqué ; vide = à compléter plus tard. */
  const sirenIncomplete = pro && siren.length > 0 && siren.length < 9;

  const canSave =
    (embedded
      ? firstName.trim().length > 0 || lastName.trim().length > 0
      : firstName.trim().length > 0 && lastName.trim().length > 0) &&
    !sirenIncomplete;

  const handleSave = () => {
    if (!canSave) return;
    onSave({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      address: formatNewClientAddress(streetAddress, postalCode, city),
      notes: notes.trim(),
      pro,
      siren: pro ? siren : "",
    });
    onClose();
  };

  if (submitRef) submitRef.current = handleSave;

  useEffect(() => {
    onCanSaveChange?.(canSave);
  }, [canSave, onCanSaveChange]);

  useEffect(
    () => () => {
      if (submitRef) submitRef.current = null;
    },
    [submitRef],
  );

  const ac = (value: string) => (embedded ? "off" : value);
  const fieldName = (value: string) =>
    embedded ? `akno-search-client-${value}` : undefined;

  return (
    <div className="new-client">
      {embedded ? null : <h1 className="new-client__title">Nouveau client</h1>}

      <div className="new-client__scroll">
        <div className="new-client__card">
          <input
            ref={firstRef}
            type="text"
            className="new-client__field"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder="Prénom"
            autoComplete={ac("given-name")}
            name={fieldName("prenom")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            className="new-client__field"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            placeholder="Nom"
            autoComplete={ac("family-name")}
            name={fieldName("nom")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="tel"
            className="new-client__field"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Téléphone"
            autoComplete={ac("tel")}
            name={fieldName("tel")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="email"
            className="new-client__field"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-mail"
            autoComplete={ac("email")}
            name={fieldName("email")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            className="new-client__field"
            value={streetAddress}
            onChange={(e) => setStreetAddress(e.target.value)}
            placeholder="Adresse"
            autoComplete={ac("address-line1")}
            name={fieldName("adresse-rue")}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            inputMode="numeric"
            className="new-client__field"
            value={postalCode}
            onChange={(e) =>
              setPostalCode(e.target.value.replace(/\D/g, "").slice(0, 5))
            }
            placeholder="Code postal"
            autoComplete={ac("postal-code")}
            name={fieldName("adresse-cp")}
            maxLength={5}
            enterKeyHint="next"
          />
          <div className="new-client__sep" />
          <input
            type="text"
            className="new-client__field"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Ville"
            autoComplete={ac("address-level2")}
            name={fieldName("adresse-ville")}
            enterKeyHint="next"
          />
        </div>

        <div className="new-client__card new-client__card--flush">
          <ListRow
            label="Client professionnel"
            accessory="switch"
            switchOn={pro}
            onSwitchChange={setPro}
            switchAriaLabel="Client professionnel"
          />
          {pro ? (
            <div className="new-client__siren">
              <input
                type="text"
                inputMode="numeric"
                className="new-client__field"
                value={formatSiren(siren)}
                onChange={(e) => setSiren(cleanSiren(e.target.value))}
                placeholder="SIREN (9 chiffres)"
                autoComplete="off"
                name={fieldName("siren")}
                enterKeyHint="done"
                aria-invalid={sirenIncomplete}
              />
              {sirenIncomplete ? (
                <p className="new-client__error" role="alert">
                  Le SIREN doit comporter 9 chiffres ({siren.length} saisis).
                </p>
              ) : (
                <p className="new-client__hint">
                  Obligatoire sur la facture d’un client professionnel.
                </p>
              )}
            </div>
          ) : null}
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

      {embedded ? null : (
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
      )}
    </div>
  );
}

export default NewClient;