import {
  memo,
  useMemo,
  useState,
  type FormEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import { OnboardingScreen } from "./OnboardingScreen";
import { OB_SPRING_ENTER, OB_REDUCED_FADE } from "./onboardingMotion";
import {
  hasDigit,
  hasMinLength,
  hasUppercase,
  scorePasswordStrength,
  SECURITY_HELP_LABEL,
  STRENGTH_COLOR,
  STRENGTH_SCALE,
} from "./passwordStrength";

const DEFAULT_HINT =
  "8 caractères minimum, avec une majuscule et un chiffre.";

type SignupPasswordScreenProps = {
  direction: number;
  busy: boolean;
  error: string | null;
  passwordRef: RefObject<HTMLInputElement | null>;
  onSubmit: (password: string) => void;
  preventSubmitBlur: (e: PointerEvent) => void;
};

function EyeToggle({
  visible,
  onToggle,
  label,
}: {
  visible: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className="ob-pwd__eye"
      aria-label={label}
      onClick={onToggle}
    >
      {visible ? (
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
          <path
            fill="currentColor"
            d="M12 4.5C5.25 4.5 2 12 2 12s3.25 7.5 10 7.5 10-7.5 10-7.5S18.75 4.5 12 4.5Zm0 12.25A4.75 4.75 0 1 1 12 7a4.75 4.75 0 0 1 0 9.75Z"
          />
        </svg>
      ) : (
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
          <path
            fill="currentColor"
            d="M3.3 2.6 2 4l3.5 3.5C3.7 9.2 2.4 10.8 2 12s3.25 7.5 10 7.5c1.9 0 3.6-.4 5.1-1l3.2 3.2 1.3-1.3L3.3 2.6ZM12 16.5A4.5 4.5 0 0 1 7.7 9.2l1.8 1.8a2.5 2.5 0 0 0 3.4 3.4l1.8 1.8a4.45 4.45 0 0 1-3.5 1.3Zm7.1-4c-.5-1.1-2.5-5-7.1-5-.9 0-1.7.1-2.4.4l1.6 1.6c.3-.1.5-.1.8-.1 2.8 0 4.6 2.4 5.3 3.6l.8 1.4Z"
          />
        </svg>
      )}
    </button>
  );
}

/** AD-52 · mêmes règles que le texte affiché (« 8 caractères minimum, avec une majuscule et un chiffre »). */
export function canContinue(password: string, passwordConfirm: string): boolean {
  return (
    hasMinLength(password) &&
    hasUppercase(password) &&
    hasDigit(password) &&
    password === passwordConfirm &&
    passwordConfirm.length > 0
  );
}

/**
 * AD-53 · « Les mots de passe ne correspondent pas » seulement quand c'est vraiment faux :
 * pendant la saisie, tant que la confirmation est le début du mot de passe, aucun message ;
 * erreur dès qu'une lettre diffère, quand la confirmation est aussi longue (ou plus), ou en quittant le champ.
 */
export function confirmMismatchVisible(
  password: string,
  passwordConfirm: string,
  confirmBlurred: boolean,
): boolean {
  if (!passwordConfirm || password === passwordConfirm) return false;
  if (!password.startsWith(passwordConfirm)) return true;
  if (passwordConfirm.length >= password.length) return true;
  return confirmBlurred;
}

export const SignupPasswordScreen = memo(function SignupPasswordScreen({
  direction,
  busy,
  error,
  passwordRef,
  onSubmit,
  preventSubmitBlur,
}: SignupPasswordScreenProps) {
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmBlurred, setConfirmBlurred] = useState(false);

  const strength = useMemo(
    () => scorePasswordStrength(password),
    [password],
  );
  const reduceMotion = useReducedMotion() ?? false;
  const typing = password.length > 0;
  const confirmMismatch = confirmMismatchVisible(password, passwordConfirm, confirmBlurred);
  const ready = canContinue(password, passwordConfirm);
  const barTransition = reduceMotion ? OB_REDUCED_FADE : OB_SPRING_ENTER;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    onSubmit(password);
  };

  return (
    <OnboardingScreen
      direction={direction}
      as="form"
      onSubmit={handleSubmit}
      title="Crée ton mot de passe"
      error={error}
      footer={
        <button
          className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
          type="submit"
          disabled={busy || !ready}
          onPointerDown={preventSubmitBlur}
        >
          {busy ? (
            <span className="onboarding__spinner" aria-label="Enregistrement" />
          ) : (
            "Continuer"
          )}
        </button>
      }
    >
      <div className="ob-pwd">
        <div className="onboarding__card ob-pwd__card">
          <div className="ob-pwd__field-wrap">
            <input
              ref={passwordRef}
              id="ob-new-password"
              name="new-password"
              className="ob-pwd__input onboarding__field"
              type={showPwd ? "text" : "password"}
              autoComplete="new-password"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              placeholder="Mot de passe"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <EyeToggle
              visible={showPwd}
              label={
                showPwd ? "Masquer le mot de passe" : "Afficher le mot de passe"
              }
              onToggle={() => setShowPwd((v) => !v)}
            />
          </div>
          <div className="onboarding__sep" />
          <div className="ob-pwd__field-wrap">
            <input
              id="ob-confirm-password"
              name="confirm-password"
              className="ob-pwd__input onboarding__field"
              type={showConfirm ? "text" : "password"}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              placeholder="Confirmer le mot de passe"
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              onFocus={() => setConfirmBlurred(false)}
              onBlur={() => setConfirmBlurred(true)}
              aria-invalid={confirmMismatch}
            />
            <EyeToggle
              visible={showConfirm}
              label={
                showConfirm
                  ? "Masquer la confirmation"
                  : "Afficher la confirmation"
              }
              onToggle={() => setShowConfirm((v) => !v)}
            />
          </div>
        </div>

        {typing ? (
          <div className="ob-pwd__bar-track" aria-hidden>
            <motion.div
              className="ob-pwd__bar-fill"
              style={{ transformOrigin: "left center" }}
              initial={{ scaleX: 0, backgroundColor: STRENGTH_COLOR[strength] }}
              animate={{
                scaleX: STRENGTH_SCALE[strength],
                backgroundColor: STRENGTH_COLOR[strength],
              }}
              transition={{
                ...barTransition,
                duration: reduceMotion ? 0.15 : 0.2,
                /* AD-103 · la couleur glisse d'un niveau à l'autre au lieu de sauter. */
                backgroundColor: { duration: reduceMotion ? 0.12 : 0.25, ease: "easeOut" },
              }}
            />
          </div>
        ) : null}

        {confirmMismatch ? (
          <p className="ob-pwd__hint ob-pwd__hint--error" role="alert">
            Les mots de passe ne correspondent pas.
          </p>
        ) : (
          <p
            className="ob-pwd__hint"
            style={typing ? { color: STRENGTH_COLOR[strength] } : undefined}
          >
            <motion.span
              key={typing ? `s-${strength}` : "default"}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reduceMotion ? 0.12 : 0.2, ease: "easeOut" }}
            >
              {typing ? SECURITY_HELP_LABEL[strength] : DEFAULT_HINT}
            </motion.span>
          </p>
        )}
      </div>
    </OnboardingScreen>
  );
});