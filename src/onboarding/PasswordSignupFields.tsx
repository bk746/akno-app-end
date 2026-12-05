import { useId, useState, type ChangeEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  hasDigit,
  hasMinLength,
  hasUppercase,
  scorePasswordStrength,
  STRENGTH_COLOR,
  STRENGTH_LABEL,
  STRENGTH_SEGMENTS,
} from "./passwordStrength";
import { OB_SPRING_ENTER, OB_REDUCED_FADE } from "./onboardingMotion";

type PasswordSignupFieldsProps = {
  password: string;
  passwordConfirm: string;
  onPasswordChange: (v: string) => void;
  onConfirmChange: (v: string) => void;
  passwordRef?: React.RefObject<HTMLInputElement | null>;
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

function Criterion({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className={ok ? "ob-pwd__crit ob-pwd__crit--ok" : "ob-pwd__crit"}>
      {ok ? (
        <svg className="ob-pwd__crit-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden>
          <path
            fill="currentColor"
            d="M6.2 11.1 3.4 8.3l-1.1 1.1 3.9 3.9 8.3-8.3-1.1-1.1-7.2 7.2Z"
          />
        </svg>
      ) : (
        <span className="ob-pwd__crit-dot" aria-hidden />
      )}
      <span>{label}</span>
    </li>
  );
}

export function passwordSignupCanContinue(
  password: string,
  passwordConfirm: string,
): boolean {
  return hasMinLength(password) && password === passwordConfirm && passwordConfirm.length > 0;
}

export function PasswordSignupFields({
  password,
  passwordConfirm,
  onPasswordChange,
  onConfirmChange,
  passwordRef,
}: PasswordSignupFieldsProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmTouched, setConfirmTouched] = useState(false);
  const strength = scorePasswordStrength(password);
  const segments = STRENGTH_SEGMENTS[strength];
  const confirmMismatch =
    confirmTouched && passwordConfirm.length > 0 && password !== passwordConfirm;
  const confirmMatch =
    confirmTouched && passwordConfirm.length > 0 && password === passwordConfirm;

  const gaugeId = useId();

  const segmentTransition = reduceMotion ? OB_REDUCED_FADE : OB_SPRING_ENTER;

  return (
    <div className="ob-pwd">
      <div className="ob-pwd__field-wrap">
        <input
          ref={passwordRef}
          className="ob-pwd__input onboarding__field"
          type={showPwd ? "text" : "password"}
          autoComplete="new-password"
          placeholder="Mot de passe"
          value={password}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            onPasswordChange(e.target.value)
          }
        />
        <EyeToggle
          visible={showPwd}
          label={showPwd ? "Masquer le mot de passe" : "Afficher le mot de passe"}
          onToggle={() => setShowPwd((v) => !v)}
        />
      </div>

      <div className="ob-pwd__meter" aria-labelledby={gaugeId}>
        <div className="ob-pwd__segments" aria-hidden>
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="ob-pwd__segment"
              animate={{
                backgroundColor:
                  i < segments ? STRENGTH_COLOR[strength] : "rgba(255,255,255,0.12)",
              }}
              transition={{ ...segmentTransition, duration: reduceMotion ? 0.15 : 0.2 }}
            />
          ))}
        </div>
        <span id={gaugeId} className="ob-pwd__meter-label" style={{ color: STRENGTH_COLOR[strength] }}>
          {password ? STRENGTH_LABEL[strength] : ""}
        </span>
      </div>

      <ul className="ob-pwd__criteria">
        <Criterion ok={hasMinLength(password)} label="8 caractères minimum" />
        <Criterion ok={hasUppercase(password)} label="Une majuscule" />
        <Criterion ok={hasDigit(password)} label="Un chiffre" />
      </ul>

      <div className="onboarding__sep ob-pwd__sep" />

      <div className="ob-pwd__field-wrap">
        <input
          className="ob-pwd__input onboarding__field"
          type={showConfirm ? "text" : "password"}
          autoComplete="new-password"
          placeholder="Confirmer le mot de passe"
          value={passwordConfirm}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            setConfirmTouched(true);
            onConfirmChange(e.target.value);
          }}
          onBlur={() => setConfirmTouched(true)}
          aria-invalid={confirmMismatch}
        />
        {confirmMatch ? (
          <span className="ob-pwd__confirm-ok" aria-label="Les mots de passe correspondent">
            <svg width="20" height="20" viewBox="0 0 16 16" aria-hidden>
              <path
                fill="currentColor"
                d="M6.2 11.1 3.4 8.3l-1.1 1.1 3.9 3.9 8.3-8.3-1.1-1.1-7.2 7.2Z"
              />
            </svg>
          </span>
        ) : (
          <EyeToggle
            visible={showConfirm}
            label={
              showConfirm
                ? "Masquer la confirmation"
                : "Afficher la confirmation"
            }
            onToggle={() => setShowConfirm((v) => !v)}
          />
        )}
      </div>
      {confirmMismatch ? (
        <p className="ob-pwd__mismatch" role="alert">
          Les mots de passe ne correspondent pas
        </p>
      ) : null}
    </div>
  );
}