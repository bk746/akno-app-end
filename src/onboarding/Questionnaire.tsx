import { useRef, type FormEvent, type PointerEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { OnboardingScreen } from "./OnboardingScreen";
import { lightHaptic, obItemVariants } from "./onboardingMotion";
import "./Questionnaire.css";

export const METIER_OPTIONS = [
  "Plombier",
  "Électricien",
  "Chauffagiste",
  "Maçon",
  "Peintre",
  "Menuisier",
  "Couvreur",
  "Charpentier",
  "Plaquiste",
  "Carreleur",
  "Serrurier",
  "Vitrier",
  "Paysagiste",
  "Cuisiniste",
  "Façadier",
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
  direction: number;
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

function OptionButton({
  label,
  index,
  direction,
  disabled,
  onClick,
  onPointerDown,
  checked,
}: {
  label: string;
  index: number;
  direction: number;
  disabled?: boolean;
  onClick: () => void;
  onPointerDown?: (e: PointerEvent) => void;
  checked?: boolean;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const d = direction >= 0 ? 1 : -1;
  const staggerIndex = 1 + index;

  return (
    <motion.li
      variants={obItemVariants(staggerIndex, d, reduceMotion)}
      initial="hidden"
      animate="show"
    >
      <button
        type="button"
        className="questionnaire__option"
        disabled={disabled}
        onPointerDown={onPointerDown}
        onClick={onClick}
      >
        <span className="questionnaire__option-label">{label}</span>
        {checked !== undefined ? (
          <motion.span
            key={checked ? "on" : "off"}
            className={`ob-option-check${checked ? " ob-option-check--on" : ""}`}
            aria-hidden
            initial={
              reduceMotion
                ? { opacity: checked ? 0.4 : 1 }
                : { scale: checked ? 0.6 : 0.92 }
            }
            animate={reduceMotion ? { opacity: 1 } : { scale: 1 }}
            transition={
              reduceMotion
                ? { duration: 0.15, ease: "easeOut" }
                : checked
                  ? { type: "spring", visualDuration: 0.3, bounce: 0.42 }
                  : { type: "spring", visualDuration: 0.22, bounce: 0 }
            }
          />
        ) : null}
      </button>
    </motion.li>
  );
}

export function Questionnaire({
  step,
  values,
  error,
  busy,
  direction,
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
  const nameStepReady =
    values.prenom.trim().length > 0 && values.nom.trim().length > 0;

  if (step === 0) {
    return (
      <OnboardingScreen
        direction={direction}
        as="form"
        onSubmit={onStep1Submit}
        title="Comment tu t’appelles ?"
        error={error}
        footer={
          <button
            className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
            type="submit"
            disabled={busy || !nameStepReady}
            onPointerDown={preventBlur}
          >
            {busy ? (
              <span className="onboarding__spinner" aria-label="Enregistrement" />
            ) : (
              "Continuer"
            )}
          </button>
        }
      >
        <div className="questionnaire__name-card onboarding__card">
          <input
            ref={prenomRef}
            className="onboarding__field"
            type="text"
            autoComplete="given-name"
            autoCapitalize="words"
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
            autoCapitalize="words"
            placeholder="Nom"
            value={values.nom}
            onChange={(e) => onChange({ nom: e.target.value })}
          />
        </div>
      </OnboardingScreen>
    );
  }

  if (step === 1) {
    return (
      <OnboardingScreen
        direction={direction}
        scrollBody
        bodyStagger={false}
        title="Quel est ton métier ?"
        error={error}
      >
        <ul className="questionnaire__options">
          {METIER_OPTIONS.map((opt, i) => (
            <OptionButton
              key={opt}
              label={opt}
              index={i}
              direction={direction}
              disabled={busy}
              onClick={() => {
                lightHaptic();
                onPickMetier(opt);
              }}
            />
          ))}
        </ul>
      </OnboardingScreen>
    );
  }

  if (step === 2) {
    return (
      <OnboardingScreen
        direction={direction}
        scrollBody
        bodyStagger={false}
        title="Combien de personnes dans ton entreprise ?"
        error={error}
      >
        <ul className="questionnaire__options">
          {TEAM_SIZE_OPTIONS.map((opt, i) => (
            <OptionButton
              key={opt}
              label={opt}
              index={i}
              direction={direction}
              disabled={busy}
              onClick={() => {
                lightHaptic();
                onPickTeamSize(opt);
              }}
            />
          ))}
        </ul>
      </OnboardingScreen>
    );
  }

  if (step === 3) {
    return (
      <OnboardingScreen
        direction={direction}
        scrollBody
        bodyStagger={false}
        as="form"
        onSubmit={onStep4Submit}
        title="Qu’est-ce qui te fait perdre le plus de temps ?"
        subtitle="Plusieurs réponses possibles."
        error={error}
        footer={
          <button
            className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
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
        }
      >
        <ul className="questionnaire__options">
          {TIME_LOSS_OPTIONS.map((opt, i) => {
            const on = values.timeLosses.includes(opt);
            return (
              <OptionButton
                key={opt}
                label={opt}
                index={i}
                direction={direction}
                disabled={busy}
                checked={on}
                onPointerDown={preventBlur}
                onClick={() => {
                  lightHaptic();
                  onToggleTimeLoss(opt);
                }}
              />
            );
          })}
        </ul>
      </OnboardingScreen>
    );
  }

  return (
    <OnboardingScreen
      direction={direction}
      scrollBody
      bodyStagger={false}
      title="Comment as-tu connu Akno ?"
      error={error}
    >
      <ul className="questionnaire__options">
        {SOURCE_OPTIONS.map((opt, i) => (
          <OptionButton
            key={opt}
            label={opt}
            index={i}
            direction={direction}
            disabled={busy}
            onClick={() => {
              lightHaptic();
              onPickSource(opt);
            }}
          />
        ))}
      </ul>
    </OnboardingScreen>
  );
}