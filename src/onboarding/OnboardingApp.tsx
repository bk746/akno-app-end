import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import { setTopColor } from "../lib/statusBarColor";
import { mapAuthError } from "./authErrors";
import { OnboardingStack } from "./OnboardingStack";
import { OtpCodeInput } from "./OtpCodeInput";
import {
  formatFrenchPhoneDisplay,
  isValidEmail,
  isValidFrenchMobile,
  parsePhoneInput,
  toE164French,
} from "./phoneUtils";
import type { AuthSession } from "./supabaseClient";
import {
  signInWithOtpEmail,
  signInWithPassword,
  updateArtisanTelephone,
  updateUserPassword,
  verifyEmailOtp,
} from "./supabaseClient";
import "./OnboardingLayout.css";

type ScreenId =
  | "signup-email"
  | "signup-phone"
  | "signup-otp"
  | "signup-password"
  | "login"
  | "questionnaire";

export type OnboardingAppProps = {
  onAuthenticated?: (session: AuthSession) => void;
};

export function OnboardingApp({ onAuthenticated }: OnboardingAppProps) {
  const [screen, setScreen] = useState<ScreenId>("signup-email");
  const [direction, setDirection] = useState(1);
  const [email, setEmail] = useState("");
  const [phoneDigits, setPhoneDigits] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const verifyingOtpRef = useRef(false);

  useEffect(() => {
    setTopColor("#000");
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  const go = useCallback((next: ScreenId, dir: number) => {
    setDirection(dir);
    setError(null);
    setScreen(next);
  }, []);

  const goBack = useCallback(() => {
    const back: Partial<Record<ScreenId, ScreenId>> = {
      "signup-phone": "signup-email",
      "signup-otp": "signup-phone",
      "signup-password": "signup-otp",
      login: "signup-email",
    };
    const target = back[screen];
    if (target) go(target, -1);
  }, [go, screen]);

  const startResendCooldown = () => setResendIn(60);

  const onSubmitEmail = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setError("Adresse e-mail invalide.");
      return;
    }
    setEmail(trimmed);
    go("signup-phone", 1);
  };

  const onSubmitPhone = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidFrenchMobile(phoneDigits)) {
      setError(
        "Numéro invalide. Saisissez un mobile français à 9 chiffres (6 ou 7).",
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signInWithOtpEmail(email);
      startResendCooldown();
      go("signup-otp", 1);
    } catch (err) {
      setError(mapAuthError(err, "email"));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = useCallback(
    async (code: string) => {
      if (code.length !== 6 || verifyingOtpRef.current) return;
      verifyingOtpRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const nextSession = await verifyEmailOtp(email, code);
        setSession(nextSession);
        go("signup-password", 1);
      } catch (err) {
        setError(mapAuthError(err, "otp"));
        setOtp("");
      } finally {
        setBusy(false);
        verifyingOtpRef.current = false;
      }
    },
    [email, go],
  );

  useEffect(() => {
    if (screen === "signup-otp" && otp.length === 6) {
      void verifyOtp(otp);
    }
  }, [otp, screen, verifyOtp]);

  const onResendCode = async () => {
    if (resendIn > 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await signInWithOtpEmail(email);
      startResendCooldown();
      setOtp("");
    } catch (err) {
      setError(mapAuthError(err, "email"));
    } finally {
      setBusy(false);
    }
  };

  const onSubmitPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (password !== passwordConfirm) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }
    if (!session) {
      setError("Session expirée. Recommencez l'inscription.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateUserPassword(session.access_token, password);
      const e164 = toE164French(phoneDigits);
      await updateArtisanTelephone(session.access_token, session.user.id, e164);
      go("questionnaire", 1);
      onAuthenticated?.(session);
    } catch (err) {
      if (err instanceof Error && err.message === "ARTISAN_ROW_MISSING") {
        setError(mapAuthError("ARTISAN_ROW_MISSING"));
      } else {
        setError(mapAuthError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const onSubmitLogin = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setError("Adresse e-mail invalide.");
      return;
    }
    if (!password) {
      setError("Saisissez votre mot de passe.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const nextSession = await signInWithPassword(trimmed, password);
      setSession(nextSession);
      onAuthenticated?.(nextSession);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const showBack =
    screen === "signup-phone" ||
    screen === "signup-otp" ||
    screen === "signup-password" ||
    screen === "login";

  const renderBody = () => {
    switch (screen) {
      case "signup-email":
        return (
          <form onSubmit={onSubmitEmail}>
            <div className="onboarding__scroll">
              <div className="onboarding__bot">
                <ReceptionBot size={64} />
              </div>
              <h1 className="onboarding__title">Votre e-mail</h1>
              <div className="onboarding__card">
                <input
                  className="onboarding__field"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="nom@exemple.fr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              {error ? <p className="onboarding__error">{error}</p> : null}
            </div>
            <div className="onboarding__footer">
              <button className="onboarding__primary" type="submit">
                Continuer
              </button>
              <button
                type="button"
                className="onboarding__link"
                onClick={() => {
                  setPassword("");
                  go("login", 1);
                }}
              >
                J&apos;ai déjà un compte
              </button>
            </div>
          </form>
        );

      case "signup-phone":
        return (
          <form onSubmit={(ev) => void onSubmitPhone(ev)}>
            <div className="onboarding__scroll">
              <div className="onboarding__bot">
                <ReceptionBot size={64} />
              </div>
              <h1 className="onboarding__title">Votre numéro</h1>
              <div className="onboarding__card">
                <div className="onboarding__phone-row">
                  <span className="onboarding__phone-prefix">+33</span>
                  <input
                    className="onboarding__field"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="6 12 34 56 78"
                    value={formatFrenchPhoneDisplay(phoneDigits)}
                    onChange={(e) =>
                      setPhoneDigits(parsePhoneInput(e.target.value))
                    }
                  />
                </div>
              </div>
              <p className="onboarding__hint">
                Le code de vérification sera envoyé par e-mail, pas par SMS.
              </p>
              {error ? <p className="onboarding__error">{error}</p> : null}
            </div>
            <div className="onboarding__footer">
              <button
                className="onboarding__primary"
                type="submit"
                disabled={busy}
              >
                {busy ? "Envoi…" : "Continuer"}
              </button>
            </div>
          </form>
        );

      case "signup-otp":
        return (
          <div>
            <div className="onboarding__scroll">
              <div className="onboarding__bot">
                <ReceptionBot size={64} />
              </div>
              <h1 className="onboarding__title">Code reçu par e-mail</h1>
              <div className="onboarding__card">
                <OtpCodeInput
                  value={otp}
                  onChange={setOtp}
                  disabled={busy}
                />
              </div>
              <p className="onboarding__hint">{email}</p>
              {error ? <p className="onboarding__error">{error}</p> : null}
            </div>
            <div className="onboarding__footer">
              <button
                type="button"
                className="onboarding__link"
                disabled={resendIn > 0 || busy}
                onClick={() => void onResendCode()}
              >
                {resendIn > 0
                  ? `Renvoyer le code (${resendIn} s)`
                  : "Renvoyer le code"}
              </button>
            </div>
          </div>
        );

      case "signup-password":
        return (
          <form onSubmit={(ev) => void onSubmitPassword(ev)}>
            <div className="onboarding__scroll">
              <div className="onboarding__bot">
                <ReceptionBot size={64} />
              </div>
              <h1 className="onboarding__title">Créez un mot de passe</h1>
              <div className="onboarding__card">
                <input
                  className="onboarding__field"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Mot de passe"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <div className="onboarding__sep" />
                <input
                  className="onboarding__field"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Confirmer le mot de passe"
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                />
              </div>
              <p className="onboarding__hint">8 caractères minimum.</p>
              {error ? <p className="onboarding__error">{error}</p> : null}
            </div>
            <div className="onboarding__footer">
              <button
                className="onboarding__primary"
                type="submit"
                disabled={busy}
              >
                {busy ? "Enregistrement…" : "Continuer"}
              </button>
            </div>
          </form>
        );

      case "login":
        return (
          <form onSubmit={(ev) => void onSubmitLogin(ev)}>
            <div className="onboarding__scroll">
              <div className="onboarding__bot">
                <ReceptionBot size={64} />
              </div>
              <h1 className="onboarding__title">Connexion</h1>
              <div className="onboarding__card">
                <input
                  className="onboarding__field"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="E-mail"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <div className="onboarding__sep" />
                <input
                  className="onboarding__field"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Mot de passe"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              {error ? <p className="onboarding__error">{error}</p> : null}
            </div>
            <div className="onboarding__footer">
              <button
                className="onboarding__primary"
                type="submit"
                disabled={busy}
              >
                {busy ? "Connexion…" : "Se connecter"}
              </button>
            </div>
          </form>
        );

      case "questionnaire":
        return (
          <div>
            <div className="onboarding__scroll">
              <div className="onboarding__bot">
                <ReceptionBot size={64} />
              </div>
              <h1 className="onboarding__title">Questionnaire</h1>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="onboarding">
      <OnboardingStack
        screenKey={screen}
        direction={direction}
        showBack={showBack}
        onBack={goBack}
      >
        {renderBody()}
      </OnboardingStack>
    </div>
  );
}