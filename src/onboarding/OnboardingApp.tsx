import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import { supabase } from "../lib/supabase";
import { setTopColor } from "../lib/statusBarColor";
import { mapAuthError } from "./authErrors";
import { dismissKeyboardAndWait } from "./keyboardDismiss";
import { ONBOARDING_PHONE_STORAGE_KEY } from "./onboardingPending";
import { OnboardingWelcomeExit } from "./OnboardingWelcomeExit";
import { OnboardingFrame, OnboardingScreen } from "./OnboardingScreen";
import {
  PasswordSignupFields,
  passwordSignupCanContinue,
} from "./PasswordSignupFields";
import { lightHaptic } from "./onboardingMotion";
import { OtpCodeInput, type OtpCodeInputHandle } from "./OtpCodeInput";
import {
  formatFrenchPhoneDisplay,
  isValidEmail,
  isValidFrenchMobile,
  parsePhoneInput,
  toE164French,
} from "./phoneUtils";
import type { AuthSession } from "./supabaseClient";
import {
  Questionnaire,
  type QuestionnaireState,
} from "./Questionnaire";
import {
  resolveQuestionnaireResumeStep,
  resolveResumeScreen,
} from "./questionnaireSteps";
import {
  completeOnboarding,
  fetchArtisanOnboardingProfile,
  saveQuestionnaireMetadata,
  signInWithOtpEmail,
  signInWithPassword,
  updateArtisanIdentity,
  updateArtisanMetier,
  updateArtisanTelephone,
  updateOnboardingStep,
  updateUserPassword,
  verifyEmailOtp,
} from "./supabaseClient";
import "./OnboardingLayout.css";
import "./OnboardingScreen.css";
import "./Questionnaire.css";

type ScreenId =
  | "signup-email"
  | "signup-phone"
  | "signup-otp"
  | "signup-password"
  | "login"
  | "questionnaire";

export type OnboardingAppProps = {
  initialScreen?: ScreenId;
  resumePending?: boolean;
  onExit?: () => void;
  onLoginSuccess?: () => void;
  /** Monte l’app (Réception) sous la couche d’onboarding pendant la sortie finale. */
  onRevealAppUnderlay?: () => void;
  onSignupComplete?: () => void;
};

function focusInput(el: HTMLInputElement | null | undefined) {
  if (!el) return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

function preventSubmitBlur(e: PointerEvent) {
  e.preventDefault();
}

export function OnboardingApp({
  initialScreen = "signup-email",
  resumePending = false,
  onExit,
  onLoginSuccess,
  onRevealAppUnderlay,
  onSignupComplete,
}: OnboardingAppProps) {
  const [screen, setScreen] = useState<ScreenId>(initialScreen);
  const [phase, setPhase] = useState<"flow" | "welcome">("flow");
  const [overlayOut, setOverlayOut] = useState(false);
  const reduceMotion = useReducedMotion() ?? false;
  const completingRef = useRef(false);
  const [botBounceKey, setBotBounceKey] = useState(0);
  const [direction, setDirection] = useState(1);
  const [email, setEmail] = useState("");
  const [phoneDigits, setPhoneDigits] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [otpInvalidSignal, setOtpInvalidSignal] = useState(0);
  const verifyingOtpRef = useRef(false);
  const otpSendKeyRef = useRef<string | null>(null);
  const otpSendingRef = useRef(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<OtpCodeInputHandle>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const loginEmailRef = useRef<HTMLInputElement>(null);
  const qPrenomRef = useRef<HTMLInputElement>(null);
  const [qStep, setQStep] = useState(0);
  const [qValues, setQValues] = useState<QuestionnaireState>({
    prenom: "",
    nom: "",
    metier: "",
    teamSize: "",
    timeLosses: [],
    source: "",
  });

  const focusForScreen = useCallback((id: ScreenId, qIndex: number) => {
    const map: Partial<Record<ScreenId, () => void>> = {
      "signup-email": () => focusInput(emailRef.current),
      "signup-phone": () => focusInput(phoneRef.current),
      "signup-otp": () => otpRef.current?.focus(),
      "signup-password": () => focusInput(passwordRef.current),
      login: () => focusInput(loginEmailRef.current),
      questionnaire: () => {
        if (qIndex === 0) focusInput(qPrenomRef.current);
      },
    };
    map[id]?.();
  }, []);

  useEffect(() => {
    setTopColor("#000");
  }, []);

  useEffect(() => {
    if (!resumePending) return;
    void (async () => {
      const { data: { session: s } } = await supabase.auth.getSession();
      if (!s?.user) return;
      if (s.user.email) setEmail(s.user.email);
      setSession({
        access_token: s.access_token,
        refresh_token: s.refresh_token,
        user: { id: s.user.id, email: s.user.email },
      });
      const storedPhone = sessionStorage.getItem(ONBOARDING_PHONE_STORAGE_KEY);
      if (storedPhone) setPhoneDigits(storedPhone);

      const meta = s.user.user_metadata ?? {};
      const resumeScreen = resolveResumeScreen(meta.onboarding_step);
      const artisan = await fetchArtisanOnboardingProfile(s.user.id);
      setQValues({
        prenom: artisan?.prenom ?? "",
        nom: artisan?.nom_entreprise ?? "",
        metier: artisan?.entreprise_metier ?? "",
        teamSize:
          typeof meta.taille_entreprise === "string"
            ? meta.taille_entreprise
            : "",
        timeLosses: Array.isArray(meta.pertes_temps)
          ? (meta.pertes_temps as string[])
          : [],
        source:
          typeof meta.source_acquisition === "string"
            ? meta.source_acquisition
            : "",
      });

      if (resumeScreen === "questionnaire") {
        const idx = resolveQuestionnaireResumeStep(meta.onboarding_step);
        setQStep(idx);
        setScreen("questionnaire");
      } else {
        setScreen("signup-password");
      }
    })();
  }, [resumePending]);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyPosition = body.style.position;
    const prevBodyWidth = body.style.width;
    const prevBodyTop = body.style.top;

    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.width = "100%";
    body.style.top = "0";

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      body.style.position = prevBodyPosition;
      body.style.width = prevBodyWidth;
      body.style.top = prevBodyTop;
    };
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

  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => {
      focusForScreen(screen, qStep);
    });
    return () => cancelAnimationFrame(id);
  }, [screen, qStep, focusForScreen]);

  const goQuestionnaireStep = useCallback((next: number, dir: number) => {
    setDirection(dir);
    setError(null);
    setQStep(next);
    if (screen !== "questionnaire") {
      setScreen("questionnaire");
    }
  }, [screen]);

  const goBack = useCallback(() => {
    if (screen === "questionnaire") {
      if (qStep > 0) {
        goQuestionnaireStep(qStep - 1, -1);
        return;
      }
      go("signup-password", -1);
      return;
    }
    const back: Partial<Record<ScreenId, ScreenId>> = {
      "signup-phone": "signup-email",
      "signup-otp": "signup-phone",
      "signup-password": "signup-otp",
      login: "signup-email",
    };
    const target = back[screen];
    if (target) go(target, -1);
  }, [go, goQuestionnaireStep, qStep, resumePending, screen]);

  const getUserId = useCallback(async () => {
    const { data: { session: live } } = await supabase.auth.getSession();
    return session?.user.id ?? live?.user.id ?? null;
  }, [session]);

  const startResendCooldown = () => setResendIn(60);

  const sendOtpForCurrentEmail = useCallback(async () => {
    if (otpSendingRef.current) return;
    otpSendingRef.current = true;
    setOtpSending(true);
    setBusy(true);
    setError(null);
    try {
      await signInWithOtpEmail(email);
      startResendCooldown();
      otpSendKeyRef.current = email;
    } catch (err) {
      setError(mapAuthError(err, "email"));
    } finally {
      otpSendingRef.current = false;
      setOtpSending(false);
      setBusy(false);
    }
  }, [email]);

  const onSubmitEmail = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setError("Adresse e-mail invalide.");
      return;
    }
    setEmail(trimmed);
    go("signup-phone", 1);
    focusInput(phoneRef.current);
  };

  const onSubmitPhone = (e: FormEvent) => {
    e.preventDefault();
    if (otpSending) return;
    if (!isValidFrenchMobile(phoneDigits)) {
      setError(
        "Numéro invalide. Saisissez un mobile français à 9 chiffres (6 ou 7).",
      );
      return;
    }
    void (async () => {
      otpSendKeyRef.current = null;
      await sendOtpForCurrentEmail();
      if (otpSendKeyRef.current !== email) return;
      go("signup-otp", 1);
      otpRef.current?.focus();
    })();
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
        sessionStorage.setItem(ONBOARDING_PHONE_STORAGE_KEY, phoneDigits);
        go("signup-password", 1);
        focusInput(passwordRef.current);
      } catch (err) {
        setError(mapAuthError(err, "otp"));
        setOtpInvalidSignal((n) => n + 1);
        setOtp("");
        otpRef.current?.focus();
      } finally {
        setBusy(false);
        verifyingOtpRef.current = false;
      }
    },
    [email, go, phoneDigits],
  );

  const bumpBot = useCallback(() => {
    setBotBounceKey((k) => k + 1);
    lightHaptic();
  }, []);

  useEffect(() => {
    if (screen === "signup-otp" && otp.length === 6) {
      void verifyOtp(otp);
    }
  }, [otp, screen, verifyOtp]);

  const onResendCode = async () => {
    if (resendIn > 0 || busy || otpSending) return;
    otpSendKeyRef.current = null;
    setOtp("");
    await sendOtpForCurrentEmail();
    otpRef.current?.focus();
  };

  const onPasteOtp = async () => {
    const ok = await otpRef.current?.setDigitsFromClipboard();
    if (!ok) return;
    otpRef.current?.focus();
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
    setBusy(true);
    setError(null);
    try {
      const { data: { session: liveSession } } = await supabase.auth.getSession();
      const userId = session?.user.id ?? liveSession?.user.id;
      if (!userId) {
        setError("Session expirée. Recommencez l'inscription.");
        return;
      }
      await updateUserPassword(password);
      const e164 = toE164French(phoneDigits);
      await updateArtisanTelephone(userId, e164);
      setQStep(0);
      go("questionnaire", 1);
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
      onLoginSuccess?.();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const onQuestionnaireStep1 = async (e: FormEvent) => {
    e.preventDefault();
    const prenom = qValues.prenom.trim();
    const nom = qValues.nom.trim();
    if (!prenom || !nom) {
      setError("Renseignez votre prénom et votre nom.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const userId = await getUserId();
      if (!userId) throw new Error("Session expirée.");
      await updateArtisanIdentity(userId, prenom, nom);
      await updateOnboardingStep("q2");
      goQuestionnaireStep(1, 1);
      bumpBot();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const onPickMetier = async (metier: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const userId = await getUserId();
      if (!userId) throw new Error("Session expirée.");
      await updateArtisanMetier(userId, metier);
      setQValues((v) => ({ ...v, metier }));
      await updateOnboardingStep("q3");
      goQuestionnaireStep(2, 1);
      bumpBot();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const onPickTeamSize = async (teamSize: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setQValues((v) => ({ ...v, teamSize }));
      await saveQuestionnaireMetadata({ taille_entreprise: teamSize });
      await updateOnboardingStep("q4");
      goQuestionnaireStep(3, 1);
      bumpBot();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const onToggleTimeLoss = (value: string) => {
    setQValues((v) => {
      const has = v.timeLosses.includes(value);
      return {
        ...v,
        timeLosses: has
          ? v.timeLosses.filter((x) => x !== value)
          : [...v.timeLosses, value],
      };
    });
  };

  const onQuestionnaireStep4 = async (e: FormEvent) => {
    e.preventDefault();
    if (qValues.timeLosses.length === 0) {
      setError("Sélectionnez au moins une réponse.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await saveQuestionnaireMetadata({ pertes_temps: qValues.timeLosses });
      await updateOnboardingStep("q5");
      goQuestionnaireStep(4, 1);
      bumpBot();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const onPickSource = async (source: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const userId = await getUserId();
      if (!userId) throw new Error("Session expirée.");
      setQValues((v) => ({ ...v, source }));
      onRevealAppUnderlay?.();
      await completeOnboarding({
        userId,
        taille_entreprise: qValues.teamSize,
        pertes_temps: qValues.timeLosses,
        source_acquisition: source,
      });
      bumpBot();
      sessionStorage.removeItem(ONBOARDING_PHONE_STORAGE_KEY);
      await dismissKeyboardAndWait();
      setPhase("welcome");
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const isFirstScreen = screen === "signup-email";
  const showBack = !isFirstScreen;

  const primaryButtonProps = {
    onPointerDown: preventSubmitBlur,
  };

  const transitionKey =
    screen === "questionnaire" ? `questionnaire-${qStep}` : screen;

  const renderScreen = () => {
    switch (screen) {
      case "signup-email":
        return (
          <OnboardingScreen
            direction={direction}
            as="form"
            onSubmit={onSubmitEmail}
            title="Votre e-mail"
            error={error}
            footer={
              <>
                <button
                  className="ob-primary"
                  type="submit"
                  {...primaryButtonProps}
                >
                  Continuer
                </button>
                <button
                  type="button"
                  className="ob-link ob-link--active"
                  onPointerDown={preventSubmitBlur}
                  onClick={() => {
                    setPassword("");
                    go("login", 1);
                    focusInput(loginEmailRef.current);
                  }}
                >
                  J&apos;ai déjà un compte
                </button>
              </>
            }
          >
            <div className="onboarding__card">
              <input
                ref={emailRef}
                className="onboarding__field"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="nom@exemple.fr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </OnboardingScreen>
        );

      case "signup-phone":
        return (
          <OnboardingScreen
            direction={direction}
            as="form"
            onSubmit={onSubmitPhone}
            title="Votre numéro"
            subtitle="Le code de vérification sera envoyé par e-mail, pas par SMS."
            error={error}
            footer={
              <button
                className={`ob-primary${otpSending ? " ob-primary--busy" : ""}`}
                type="submit"
                disabled={otpSending}
                aria-busy={otpSending}
                {...primaryButtonProps}
              >
                {otpSending ? (
                  <span
                    className="onboarding__spinner"
                    aria-label="Envoi en cours"
                  />
                ) : (
                  "Continuer"
                )}
              </button>
            }
          >
            <div className="onboarding__card">
              <div className="onboarding__phone-row">
                <span className="onboarding__phone-prefix">+33</span>
                <input
                  ref={phoneRef}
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
          </OnboardingScreen>
        );

      case "signup-otp":
        return (
          <OnboardingScreen
            direction={direction}
            title="Code reçu par e-mail"
            error={error}
            help={
              <>
                <button
                  type="button"
                  className="ob-help-btn"
                  disabled={busy}
                  onPointerDown={preventSubmitBlur}
                  onClick={() => void onPasteOtp()}
                >
                  Coller le code
                </button>
                <p className="ob-screen__help-email">{email}</p>
              </>
            }
            footer={
              <button
                type="button"
                className={
                  resendIn > 0 || busy || otpSending
                    ? "ob-link ob-link--muted"
                    : "ob-link ob-link--active"
                }
                disabled={resendIn > 0 || busy || otpSending}
                onPointerDown={preventSubmitBlur}
                onClick={() => void onResendCode()}
              >
                {resendIn > 0
                  ? `Renvoyer le code (${resendIn} s)`
                  : "Renvoyer le code"}
              </button>
            }
          >
            <OtpCodeInput
              ref={otpRef}
              value={otp}
              onChange={setOtp}
              disabled={busy}
              invalidSignal={otpInvalidSignal}
            />
          </OnboardingScreen>
        );

      case "signup-password":
        return (
          <OnboardingScreen
            direction={direction}
            as="form"
            onSubmit={(ev) => void onSubmitPassword(ev)}
            title="Créez un mot de passe"
            error={error}
            footer={
              <button
                className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
                type="submit"
                disabled={
                  busy ||
                  !passwordSignupCanContinue(password, passwordConfirm)
                }
                {...primaryButtonProps}
              >
                {busy ? (
                  <span className="onboarding__spinner" aria-label="Enregistrement" />
                ) : (
                  "Continuer"
                )}
              </button>
            }
          >
            <div className="onboarding__card">
              <PasswordSignupFields
                password={password}
                passwordConfirm={passwordConfirm}
                onPasswordChange={setPassword}
                onConfirmChange={setPasswordConfirm}
                passwordRef={passwordRef}
              />
            </div>
          </OnboardingScreen>
        );

      case "login":
        return (
          <OnboardingScreen
            direction={direction}
            as="form"
            onSubmit={(ev) => void onSubmitLogin(ev)}
            title="Connexion"
            error={error}
            footer={
              <button
                className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
                type="submit"
                disabled={busy}
                {...primaryButtonProps}
              >
                {busy ? (
                  <span className="onboarding__spinner" aria-label="Connexion" />
                ) : (
                  "Se connecter"
                )}
              </button>
            }
          >
            <div className="onboarding__card">
              <input
                ref={loginEmailRef}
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
          </OnboardingScreen>
        );

      case "questionnaire":
        return (
          <Questionnaire
            step={qStep}
            direction={direction}
            values={qValues}
            error={error}
            busy={busy}
            onChange={(patch) => setQValues((v) => ({ ...v, ...patch }))}
            onStep1Submit={(ev) => void onQuestionnaireStep1(ev)}
            onStep4Submit={(ev) => void onQuestionnaireStep4(ev)}
            onPickMetier={(v) => void onPickMetier(v)}
            onPickTeamSize={(v) => void onPickTeamSize(v)}
            onPickSource={(v) => void onPickSource(v)}
            onToggleTimeLoss={onToggleTimeLoss}
            preventBlur={preventSubmitBlur}
            prenomRef={qPrenomRef}
          />
        );

      default:
        return null;
    }
  };

  const progressStep =
    screen === "questionnaire" && phase === "flow" ? qStep : null;

  const shellClass =
    phase === "welcome"
      ? "email-auth-shell email-auth-shell--welcome"
      : onRevealAppUnderlay
        ? "email-auth-shell"
        : "onboarding__host";

  const handleWelcomeExitComplete = useCallback(() => {
    completingRef.current = true;
    onSignupComplete?.();
    onExit?.();
  }, [onExit, onSignupComplete]);

  const welcomePrenom = qValues.prenom.trim() || "vous";

  return (
    <motion.div
      className={shellClass}
      style={{ transformOrigin: "center center" }}
      initial={false}
      animate={
        overlayOut
          ? reduceMotion
            ? { opacity: 0, transition: { duration: 0.15, ease: "easeOut" } }
            : {
                opacity: 0,
                scale: 1.06,
                transition: { duration: 0.45, ease: "easeOut" },
              }
          : { opacity: 1, scale: 1 }
      }
    >
      <OnboardingFrame
        showBack={showBack && phase === "flow"}
        onBack={goBack}
        transitionKey={transitionKey}
        direction={direction}
        progressStep={progressStep}
        botBounceKey={botBounceKey}
        welcomeMode={phase === "welcome"}
        chromeHidden={phase === "welcome"}
      >
        {phase === "welcome" ? (
          <OnboardingWelcomeExit
            prenom={welcomePrenom}
            onBeginOverlayOut={() => setOverlayOut(true)}
            onExitComplete={handleWelcomeExitComplete}
          />
        ) : (
          renderScreen()
        )}
      </OnboardingFrame>
    </motion.div>
  );
}