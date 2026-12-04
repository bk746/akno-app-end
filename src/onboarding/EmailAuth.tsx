import { useCallback, useRef, useState, type ReactNode } from "react";
import { supabase } from "../lib/supabase";

type EmailAuthProps = {
  onDone: () => void;
};

type FieldErrors = {
  email?: string;
  password?: string;
  global?: string;
};

function frAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) {
    return "E-mail ou mot de passe incorrect.";
  }
  if (m.includes("email not confirmed")) {
    return "Confirmez votre adresse e-mail avant de vous connecter.";
  }
  if (m.includes("user already registered")) {
    return "Un compte existe déjà avec cet e-mail.";
  }
  if (m.includes("password") && m.includes("least")) {
    return "Le mot de passe doit contenir au moins 6 caractères.";
  }
  if (m.includes("valid email") || m.includes("invalid email")) {
    return "Adresse e-mail invalide.";
  }
  if (m.includes("rate limit")) {
    return "Trop de tentatives. Réessayez dans quelques minutes.";
  }
  return "Une erreur est survenue. Réessayez.";
}

export function EmailAuth({ onDone }: EmailAuthProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [showCreate, setShowCreate] = useState(false);
  const [verifyBanner, setVerifyBanner] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  const redirectTo = window.location.origin;

  const clearFieldError = (field: keyof FieldErrors) => {
    setErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    const trimmed = email.trim();
    if (!trimmed) next.email = "Saisissez votre adresse e-mail.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      next.email = "Adresse e-mail invalide.";
    }
    if (!password) next.password = "Saisissez votre mot de passe.";
    else if (password.length < 6) {
      next.password = "Au moins 6 caractères.";
    }
    return next;
  };

  const signIn = useCallback(async () => {
    const v = validate();
    if (v.email || v.password) {
      setErrors(v);
      setShowCreate(false);
      return;
    }
    setBusy(true);
    setErrors({});
    setShowCreate(false);
    setVerifyBanner(false);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (error) {
      const msg = frAuthError(error.message);
      if (error.message.toLowerCase().includes("invalid login credentials")) {
        setErrors({ password: msg });
        setShowCreate(true);
      } else if (error.message.toLowerCase().includes("email not confirmed")) {
        setErrors({ email: msg });
      } else {
        setErrors({ global: msg });
      }
      return;
    }
    onDone();
  }, [email, password, onDone]);

  const signUp = useCallback(async () => {
    const v = validate();
    if (v.email || v.password) {
      setErrors(v);
      return;
    }
    setBusy(true);
    setErrors({});
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: redirectTo },
    });
    setBusy(false);
    if (error) {
      const msg = frAuthError(error.message);
      if (
        msg.includes("e-mail") ||
        error.message.toLowerCase().includes("email")
      ) {
        setErrors({ email: msg });
      } else if (error.message.toLowerCase().includes("password")) {
        setErrors({ password: msg });
      } else {
        setErrors({ global: msg });
      }
      return;
    }
    setVerifyBanner(true);
    setShowCreate(false);
  }, [email, password, redirectTo]);

  const resetPassword = useCallback(async () => {
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrors({ email: "Saisissez une adresse e-mail valide." });
      passwordRef.current?.blur();
      return;
    }
    setBusy(true);
    setErrors({});
    const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo,
    });
    setBusy(false);
    if (error) {
      setErrors({ global: frAuthError(error.message) });
      return;
    }
    setResetSent(true);
  }, [email, redirectTo]);

  return (
    <div className="welcome-email">
      <div className="welcome-email__scroll">
        <h1 className="welcome-email__title">Connexion</h1>

        {verifyBanner ? (
          <div className="welcome-email__banner" role="status">
            Vérifiez votre boîte mail pour confirmer votre compte.
          </div>
        ) : null}
        {resetSent ? (
          <div className="welcome-email__banner" role="status">
            Si un compte existe, un e-mail de réinitialisation vient d&apos;être
            envoyé.
          </div>
        ) : null}
        {errors.global ? (
          <p className="welcome-email__global-error" role="alert">
            {errors.global}
          </p>
        ) : null}

        <div className="welcome-email__card" role="group" aria-label="Identifiants">
          <FieldRow
            label="E-mail"
            error={errors.email}
            input={
              <input
                className="welcome-email__input"
                type="email"
                name="email"
                inputMode="email"
                autoComplete="username email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                placeholder="nom@exemple.fr"
                value={email}
                disabled={busy}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError("email");
                  setResetSent(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") passwordRef.current?.focus();
                }}
              />
            }
            onClear={
              email
                ? () => {
                    setEmail("");
                    clearFieldError("email");
                  }
                : undefined
            }
          />
          <FieldRow
            label="Mot de passe"
            error={errors.password}
            last
            input={
              <input
                ref={passwordRef}
                className="welcome-email__input"
                type="password"
                name="password"
                autoComplete="current-password"
                enterKeyHint="done"
                placeholder="••••••••"
                value={password}
                disabled={busy}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearFieldError("password");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void signIn();
                }}
              />
            }
            onClear={
              password
                ? () => {
                    setPassword("");
                    clearFieldError("password");
                  }
                : undefined
            }
          />
        </div>

        <button
          type="button"
          className="welcome-email__forgot"
          disabled={busy}
          onClick={() => void resetPassword()}
        >
          Mot de passe oublié ?
        </button>

        <button
          type="button"
          className="welcome-email__primary"
          disabled={busy}
          onClick={() => void signIn()}
        >
          {busy ? "Patientez…" : "Continuer"}
        </button>

        {showCreate ? (
          <button
            type="button"
            className="welcome-email__secondary"
            disabled={busy}
            onClick={() => void signUp()}
          >
            Créer mon compte
          </button>
        ) : null}
      </div>
    </div>
  );
}

function FieldRow({
  label,
  input,
  error,
  onClear,
  last,
}: {
  label: string;
  input: ReactNode;
  error?: string;
  onClear?: () => void;
  last?: boolean;
}) {
  return (
    <div
      className={
        last
          ? "welcome-email__field welcome-email__field--last"
          : "welcome-email__field"
      }
    >
      <label className="welcome-email__field-label">
        <span className="welcome-email__field-name">{label}</span>
        <span className="welcome-email__field-control">
          {input}
          {onClear ? (
            <button
              type="button"
              className="welcome-email__clear"
              aria-label={`Effacer ${label}`}
              onClick={onClear}
            >
              ×
            </button>
          ) : null}
        </span>
        {error ? (
          <span className="welcome-email__field-error" role="alert">
            {error}
          </span>
        ) : null}
      </label>
    </div>
  );
}