import { useRef, type FormEvent, type PointerEvent } from "react";
import "./Questionnaire.css";

export const METIER_OPTIONS = [
  "Plombier",
  "Électricien",
  "Chauffagiste",
  "Maçon",
  "Peintre",
  "Menuisier",
  "Couvreur",
  "Multi-services",
  "Autre",
] as const;

export const TEAM_SIZE_OPTIONS = [
  "Seul",
  "2 à 5",
  "6 à 10",
  "Plus de 10",
] as const;

export const TIME_LOSS_OPTIONS = [
  "Appels manqués",
  "Devis",
  "Factures",
  "Relances clients",
  "Planning",
] as const;

export const SOURCE_OPTIONS = [
  "TikTok",
  "Instagram",
  "Facebook",
  "Google",
  "Bouche-à-oreille",
  "Autre",
] as const;

export type QuestionnaireState = {
  prenom: string;
  nom: string;
  metier: string;
  teamSize: string;
  timeLosses: string[];
  source: string;
};

type QuestionnaireProps = {
  step: number;
  values: QuestionnaireState;
  error: string | null;
  busy: boolean;
  onChange: (patch: Partial<QuestionnaireState>) => void;
  onStep1Submit: (e: FormEvent) => void;
  onStep4Submit: (e: FormEvent) => void;
  onPickMetier: (value: string) => void;
  onPickTeamSize: (value: string) => void;
  onPickSource: (value: string) => void;
  onToggleTimeLoss: (value: string) => void;
  preventBlur: (e: PointerEvent) => void;
  prenomRef: React.RefObject<HTMLInputElement | null>;
};

function lightHaptic() {
  try {
    navigator.vibrate?.(8);
  } catch {
    /* ignore */
  }
}

export function Questionnaire({
  step,
  values,
  error,
  busy,
  onStep1Submit,
  onStep4Submit,
  onPickMetier,
  onPickTeamSize,
  onPickSource,
  onToggleTimeLoss,
  preventBlur,
  prenomRef,
  onChange,
}: QuestionnaireProps) {
  const nomRef = useRef<HTMLInputElement>(null);
  const progress = ((step + 1) / 5) * 100;

  return (
    <div className="onboarding__form">
      <div
        className="questionnaire__progress"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={5}
        aria-valuenow={step + 1}
      >
        <span
          className="questionnaire__progress-fill"
          style={{ width: `${progress}%` }}
        />
      </div>

      {step === 0 ? (
        <form className="onboarding__form" onSubmit={onStep1Submit}>
          <h1 className="onboarding__title">Comment vous appelez-vous ?</h1>
          <div className="questionnaire__name-card">
            <input
              ref={prenomRef}
              className="onboarding__field"
              type="text"
              autoComplete="given-name"
              placeholder="Prénom"
              value={values.prenom}
              onChange={(e) => onChange({ prenom: e.target.value })}
            />
            <div className="onboarding__sep" />
            <input
              ref={nomRef}
              className="onboarding__field"
              type="text"
              autoComplete="family-name"
              placeholder="Nom"
              value={values.nom}
              onChange={(e) => onChange({ nom: e.target.value })}
            />
          </div>
          {error ? <p className="onboarding__error">{error}</p> : null}
          <div className="onboarding__actions">
            <button
              className="onboarding__primary"
              type="submit"
              disabled={busy}
              onPointerDown={preventBlur}
            >
              {busy ? (
                <span className="onboarding__spinner" aria-label="Enregistrement" />
              ) : (
                "Continuer"
              )}
            </button>
          </div>
        </form>
      ) : null}

      {step === 1 ? (
        <div>
          <h1 className="onboarding__title">Quel est votre métier ?</h1>
          <ul className="questionnaire__options">
            {METIER_OPTIONS.map((opt) => (
              <li key={opt}>
                <button
                  type="button"
                  className="questionnaire__option"
                  disabled={busy}
                  onClick={() => {
                    lightHaptic();
                    onPickMetier(opt);
                  }}
                >
                  <span className="questionnaire__option-label">{opt}</span>
                </button>
              </li>
            ))}
          </ul>
          {error ? <p className="onboarding__error">{error}</p> : null}
        </div>
      ) : null}

      {step === 2 ? (
        <div>
          <h1 className="onboarding__title">
            Vous êtes combien dans l&apos;entreprise ?
          </h1>
          <ul className="questionnaire__options">
            {TEAM_SIZE_OPTIONS.map((opt) => (
              <li key={opt}>
                <button
                  type="button"
                  className="questionnaire__option"
                  disabled={busy}
                  onClick={() => {
                    lightHaptic();
                    onPickTeamSize(opt);
                  }}
                >
                  <span className="questionnaire__option-label">{opt}</span>
                </button>
              </li>
            ))}
          </ul>
          {error ? <p className="onboarding__error">{error}</p> : null}
        </div>
      ) : null}

      {step === 3 ? (
        <form className="onboarding__form" onSubmit={onStep4Submit}>
          <h1 className="onboarding__title">
            Qu&apos;est-ce qui vous fait perdre le plus de temps ?
          </h1>
          <ul className="questionnaire__options">
            {TIME_LOSS_OPTIONS.map((opt) => {
              const on = values.timeLosses.includes(opt);
              return (
                <li key={opt}>
                  <button
                    type="button"
                    className="questionnaire__option"
                    disabled={busy}
                    onPointerDown={preventBlur}
                    onClick={() => onToggleTimeLoss(opt)}
                  >
                    <span className="questionnaire__option-label">{opt}</span>
                    <span
                      className={
                        on
                          ? "questionnaire__check questionnaire__check--on"
                          : "questionnaire__check"
                      }
                      aria-hidden
                    />
                  </button>
                </li>
              );
            })}
          </ul>
          {error ? <p className="onboarding__error">{error}</p> : null}
          <div className="onboarding__actions">
            <button
              className="onboarding__primary"
              type="submit"
              disabled={busy || values.timeLosses.length === 0}
              onPointerDown={preventBlur}
            >
              {busy ? (
                <span className="onboarding__spinner" aria-label="Enregistrement" />
              ) : (
                "Continuer"
              )}
            </button>
          </div>
        </form>
      ) : null}

      {step === 4 ? (
        <div>
          <h1 className="onboarding__title">Comment avez-vous connu Akno ?</h1>
          <ul className="questionnaire__options">
            {SOURCE_OPTIONS.map((opt) => (
              <li key={opt}>
                <button
                  type="button"
                  className="questionnaire__option"
                  disabled={busy}
                  onClick={() => {
                    lightHaptic();
                    onPickSource(opt);
                  }}
                >
                  <span className="questionnaire__option-label">{opt}</span>
                </button>
              </li>
            ))}
          </ul>
          {error ? <p className="onboarding__error">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}