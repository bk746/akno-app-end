import { memo, type FormEvent, type PointerEvent } from "react";
import { OnboardingScreen } from "./OnboardingScreen";
import { formatSiretDisplay } from "./siretUtils";
import type { EntrepriseSubmitPayload } from "./Entreprise";
import "./VerifEntreprise.css";

type VerifEntrepriseProps = {
  direction: number;
  busy: boolean;
  error: string | null;
  data: EntrepriseSubmitPayload;
  preventSubmitBlur: (e: PointerEvent) => void;
  onConfirm: () => void;
  onEdit: () => void;
};

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="verif-ent__row">
      <span className="verif-ent__label">{label}</span>
      <span className="verif-ent__value">{value}</span>
    </div>
  );
}

export const VerifEntrepriseScreen = memo(function VerifEntrepriseScreen({
  direction,
  busy,
  error,
  data,
  preventSubmitBlur,
  onConfirm,
  onEdit,
}: VerifEntrepriseProps) {
  const siretFormatted = data.siret ? formatSiretDisplay(data.siret) : "—";
  const dash = (s: string) => (s.trim() ? s.trim() : "—");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    onConfirm();
  };

  return (
    <OnboardingScreen
      direction={direction}
      as="form"
      onSubmit={handleSubmit}
      title="Vérifiez vos informations"
      subtitle="Tout est correct ? Vous pourrez modifier plus tard dans Réglages."
      error={error}
      footer={
        <>
          <button
            className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
            type="submit"
            disabled={busy}
            onPointerDown={preventSubmitBlur}
          >
            {busy ? (
              <span className="onboarding__spinner" aria-label="Enregistrement" />
            ) : (
              "C'est correct"
            )}
          </button>
          <button
            type="button"
            className="ob-link ob-link--active"
            disabled={busy}
            onPointerDown={preventSubmitBlur}
            onClick={onEdit}
          >
            Modifier
          </button>
        </>
      }
    >
      <div className="onboarding__card verif-ent__card">
        <InfoRow label="Nom de l'entreprise" value={dash(data.nom)} />
        <div className="onboarding__sep" />
        <InfoRow label="SIRET" value={siretFormatted} />
        <div className="onboarding__sep" />
        <InfoRow label="Adresse" value={dash(data.adresse)} />
        <div className="onboarding__sep" />
        <InfoRow label="Code postal et ville" value={dash(data.cpVille)} />
        <div className="onboarding__sep" />
        <InfoRow label="Forme juridique" value={dash(data.forme)} />
        <div className="onboarding__sep" />
        <InfoRow label="Code APE" value={dash(data.ape)} />
      </div>
    </OnboardingScreen>
  );
});