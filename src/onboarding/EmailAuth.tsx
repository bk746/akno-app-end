import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import { supabase } from "../lib/supabase";

type EmailAuthProps = {
  onDone: () => void;
};

type AuthMode = "signin" | "signup";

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
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [verifyBanner, setVerifyBanner] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const redirectTo = window.location.origin;
  const filled = email.trim().length > 0 && password.length > 0;

  const blockError =
    errors.email || errors.password || errors.global || undefined;

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      const inset = Math.max(
        0,
        window.innerHeight - vv.height - vv.offsetTop,
      );
      document.documentElement.style.setProperty(
        "--welcome-email-kb",
        `${inset}px`,
      );
      if (inset > 0 && scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    };
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    sync();
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      document.documentElement.style.removeProperty("--welcome-email-kb");
    };
  }, []);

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
      return;
    }
    setBusy(true);
    setErrors({});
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

  const onContinue = () => {
    if (mode === "signup") void signUp();
    else void signIn();
  };

  const toggleMode = () => {
    setMode((m) => (m === "signin" ? "signup" : "signin"));
    setErrors({});
    setVerifyBanner(false);
  };

  return (
    <div className="welcome-email">
      <div ref={scrollRef} className="welcome-email__scroll">
        <header className="welcome-email__header">
          <div className="welcome-email__bot" aria-hidden>
            <ReceptionBot size={56} />
          </div>
          <h1 className="welcome-email__title">
            {mode === "signup" ? "Créer un compte" : "Connexion"}
          </h1>
          <p className="welcome-email__subtitle">
            Entrez votre e-mail pour continuer.
          </p>
        </header>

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

        <div className="welcome-email__card" role="group" aria-label="Identifiants">
          <div className="welcome-email__row">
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
              placeholder="E-mail"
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
          </div>
          <div className="welcome-email__row welcome-email__row--last">
            <input
              ref={passwordRef}
              className="welcome-email__input welcome-email__input--password"
              type={showPassword ? "text" : "password"}
              name="password"
              autoComplete={
                mode === "signup" ? "new-password" : "current-password"
              }
              enterKeyHint="done"
              placeholder="Mot de passe"
              value={password}
              disabled={busy}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFieldError("password");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") onContinue();
              }}
            />
            <button
              type="button"
              className="welcome-email__eye"
              aria-label={
                showPassword
                  ? "Masquer le mot de passe"
                  : "Afficher le mot de passe"
              }
              disabled={busy}
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? (
                <EyeOff size={20} strokeWidth={2} aria-hidden />
              ) : (
                <Eye size={20} strokeWidth={2} aria-hidden />
              )}
            </button>
          </div>
        </div>

        {blockError ? (
          <p className="welcome-email__error" role="alert">
            {blockError}
          </p>
        ) : null}

        {mode === "signin" ? (
          <button
            type="button"
            className="welcome-email__forgot"
            disabled={busy}
            onClick={() => void resetPassword()}
          >
            Mot de passe oublié ?
          </button>
        ) : (
          <div className="welcome-email__forgot welcome-email__forgot--spacer" />
        )}

        <button
          type="button"
          className={
            filled
              ? "welcome-email__primary"
              : "welcome-email__primary welcome-email__primary--dim"
          }
          disabled={busy || !filled}
          onClick={onContinue}
        >
          {busy ? (
            <span className="welcome-email__spinner" aria-label="Chargement" />
          ) : (
            "Continuer"
          )}
        </button>

        <p className="welcome-email__switch">
          {mode === "signin" ? (
            <>
              Pas encore de compte ?{" "}
              <button
                type="button"
                className="welcome-email__switch-link"
                disabled={busy}
                onClick={toggleMode}
              >
                Créer un compte
              </button>
            </>
          ) : (
            <>
              Déjà un compte ?{" "}
              <button
                type="button"
                className="welcome-email__switch-link"
                disabled={busy}
                onClick={toggleMode}
              >
                Se connecter
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
}