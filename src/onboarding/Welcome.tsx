import { useCallback, useEffect, useId, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import { supabase } from "../lib/supabase";
import { isNative, NATIVE_AUTH_CALLBACK, openOAuthNative } from "../lib/native";
import {
  appleNativeSignInAvailable,
  signInWithAppleNative,
} from "../lib/appleSignIn";
import { OnboardingEmailPush } from "./OnboardingEmailPush";
import {
  motionTransitionStandard,
  useMotionPrefs,
} from "../lib/motion";
import {
  isOAuthProviderEnabled,
  loadOAuthProviderSettings,
} from "./authProviderSettings";
import { EmailAuth } from "./EmailAuth";
import { OB_IOS_NAV_SPRING, OB_REDUCED_NAV_FADE } from "./onboardingMotion";
import "./Welcome.css";

/**
 * AD-52 · ouvre les textes légaux dans une nouvelle vue (Safari) : depuis l'app installée,
 * la page légale n'a pas de bouton retour, l'utilisateur restait bloqué hors de l'inscription.
 */
export function openLegalDoc(path: string): void {
  // Pas de "noopener" ici : window.open renverrait toujours null et déclencherait le repli.
  const w = window.open(path, "_blank");
  if (w) w.opener = null;
  else window.location.href = path;
}

const WELCOME_ENTERED_KEY = "akno-welcome-entered";

const STAGGER_S = 0.08;
const OAUTH_SOON_TITLE = "Bientôt disponible";
const OAUTH_SOON_DISABLED =
  "La connexion avec Apple/Google arrive très vite. Utilise ton e-mail en attendant.";
const OAUTH_SOON_FALLBACK =
  "Cette méthode de connexion n’est pas encore activée. Utilise ton e-mail pour continuer.";

function AppleLogo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden
    >
      <path
        fill="currentColor"
        d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.53 4.08zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"
      />
    </svg>
  );
}

function GoogleLogo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 48 48"
      aria-hidden
    >
      <path
        fill="#FFC107"
        d="M43.611 20.083H42V20H24v8h11.303C33.654 32.657 29.203 36 24 36c-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C33.64 6.053 28.991 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"
      />
      <path
        fill="#FF3D00"
        d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C33.64 6.053 28.991 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.097 0 9.621-1.978 13.111-5.192l-6.055-4.908C29.203 36 33.654 32.657 35.303 28H24v8z"
      />
      <path
        fill="#1976D2"
        d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.174 5.784l6.055 4.908C42.012 38.987 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"
      />
    </svg>
  );
}

function IOSAlert({
  title,
  message,
  onClose,
}: {
  title: string;
  message: string;
  onClose: () => void;
}) {
  const titleId = useId();
  return (
    <div className="welcome-alert" role="presentation">
      <button
        type="button"
        className="welcome-alert__scrim"
        aria-label="Fermer"
        onClick={onClose}
      />
      <div
        className="welcome-alert__card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} className="welcome-alert__title">
          {title}
        </h2>
        <p className="welcome-alert__message">{message}</p>
        <button type="button" className="welcome-alert__ok" onClick={onClose}>
          OK
        </button>
      </div>
    </div>
  );
}

export function Welcome() {
  const { reduceMotion: reduceMotionPref } = useMotionPrefs();
  const reduceMotionFramer = useReducedMotion() ?? false;
  const reduceMotion = reduceMotionPref || reduceMotionFramer;
  const transition = motionTransitionStandard(reduceMotion);
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailInitialScreen, setEmailInitialScreen] = useState<
    "signup-email" | "login"
  >("signup-email");
  const [playEntryAnim] = useState(() => {
    try {
      return !sessionStorage.getItem(WELCOME_ENTERED_KEY);
    } catch {
      return true;
    }
  });
  const [welcomeVeilOpacity, setWelcomeVeilOpacity] = useState(0);
  const [welcomeLayerX, setWelcomeLayerX] = useState<string | number>(0);
  const [oauthAlert, setOauthAlert] = useState(false);
  const [oauthAlertMessage, setOauthAlertMessage] = useState(OAUTH_SOON_FALLBACK);
  const [busy, setBusy] = useState<"apple" | "google" | null>(null);

  useEffect(() => {
    void loadOAuthProviderSettings();
  }, []);

  useEffect(() => {
    if (!playEntryAnim) return;
    try {
      sessionStorage.setItem(WELCOME_ENTERED_KEY, "1");
    } catch {
      /* ignore */
    }
  }, [playEntryAnim]);

  const onRevealWelcome = useCallback(async () => {
    setWelcomeVeilOpacity(0.4);
    setWelcomeLayerX("-30%");
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
    setWelcomeLayerX(0);
    setWelcomeVeilOpacity(0);
  }, []);

  const appear = (delaySteps: number) =>
    !playEntryAnim || reduceMotion
      ? { initial: false as const, animate: { opacity: 1, y: 0 }, transition }
      : {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: { ...transition, delay: delaySteps * STAGGER_S },
        };

  const showOAuthSoon = useCallback((message: string) => {
    setOauthAlertMessage(message);
    setOauthAlert(true);
  }, []);

  const oauth = useCallback(
    async (provider: "apple" | "google") => {
      const flags = await loadOAuthProviderSettings();
      if (!isOAuthProviderEnabled(flags, provider)) {
        showOAuthSoon(OAUTH_SOON_DISABLED);
        return;
      }

      setBusy(provider);
      try {
        if (isNative()) {
          if (provider === "apple" && appleNativeSignInAvailable()) {
            const authError = await signInWithAppleNative();
            if (authError) {
              const cancelled =
                /cancel/i.test(authError.message) ||
                authError.message === "The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)";
              if (!cancelled) showOAuthSoon(OAUTH_SOON_FALLBACK);
            }
            setBusy(null);
            return;
          }
          // Google (ou repli) : navigateur intégré, retour par com.akno.app://auth/callback
          const { data, error } = await supabase.auth.signInWithOAuth({
            provider,
            options: { redirectTo: NATIVE_AUTH_CALLBACK, skipBrowserRedirect: true },
          });
          if (error || !data?.url) {
            showOAuthSoon(OAUTH_SOON_FALLBACK);
            setBusy(null);
            return;
          }
          await openOAuthNative(data.url);
          window.setTimeout(() => setBusy(null), 400);
          return;
        }
        const { error } = await supabase.auth.signInWithOAuth({
          provider,
          options: { redirectTo: window.location.origin },
        });
        if (error) {
          showOAuthSoon(OAUTH_SOON_FALLBACK);
          setBusy(null);
          return;
        }
        window.setTimeout(() => setBusy(null), 400);
      } catch {
        showOAuthSoon(OAUTH_SOON_FALLBACK);
        setBusy(null);
      }
    },
    [showOAuthSoon],
  );

  const welcomeNavTransition = reduceMotion
    ? OB_REDUCED_NAV_FADE
    : OB_IOS_NAV_SPRING;

  return (
    <>
      <motion.div
        className="welcome-back-veil"
        aria-hidden
        initial={false}
        animate={{ opacity: welcomeVeilOpacity }}
        transition={{ duration: 0.15, ease: "easeOut" }}
      />
      <motion.div
        className="welcome"
        initial={false}
        animate={{ x: welcomeLayerX }}
        transition={welcomeNavTransition}
      >
        <div className="welcome__inner">
          <header className="welcome__hero">
            <motion.div className="welcome__bot" {...appear(0)}>
              <ReceptionBot size={120} />
            </motion.div>
            <motion.div className="welcome__copy" {...appear(1)}>
              <h1 className="welcome__title">
                <span className="welcome__title-line">Concentre-toi</span>
                <span className="welcome__title-line">sur le chantier.</span>
              </h1>
              <p className="welcome__subtitle">
                Akno s&apos;occupe du reste.
              </p>
            </motion.div>
          </header>

          <motion.footer className="welcome__footer" {...appear(2)}>
            <h2 className="visually-hidden">Connexion</h2>
            <div className="welcome__actions">
              <button
                type="button"
                className="welcome__btn welcome__btn--apple"
                disabled={busy === "apple"}
                onClick={() => void oauth("apple")}
              >
                <span className="welcome__btn-content">
                  <AppleLogo className="welcome__btn-icon" />
                  <span>Continuer avec Apple</span>
                </span>
              </button>
              <button
                type="button"
                className="welcome__btn welcome__btn--muted"
                disabled={busy === "google"}
                onClick={() => void oauth("google")}
              >
                <span className="welcome__btn-content">
                  <GoogleLogo className="welcome__btn-icon" />
                  <span>Continuer avec Google</span>
                </span>
              </button>
              <button
                type="button"
                className="welcome__btn welcome__btn--muted welcome__btn--email"
                onClick={() => {
                  setEmailInitialScreen("signup-email");
                  setEmailOpen(true);
                }}
              >
                <span className="welcome__btn-content">
                  Continuer avec un e-mail
                </span>
              </button>
            </div>
            <p className="welcome__signin">
              Déjà un compte ?{" "}
              <button
                type="button"
                className="welcome__signin-link"
                onClick={() => {
                  setEmailInitialScreen("login");
                  setEmailOpen(true);
                }}
              >
                Se connecter
              </button>
            </p>
            <p className="welcome__legal">
              En continuant, tu acceptes les{" "}
              <button
                type="button"
                className="welcome__legal-link"
                onClick={() => openLegalDoc("/cgv")}
              >
                Conditions d&apos;utilisation
              </button>{" "}
              et la{" "}
              <button
                type="button"
                className="welcome__legal-link"
                onClick={() => openLegalDoc("/confidentialite")}
              >
                Politique de confidentialité
              </button>
              .
            </p>
          </motion.footer>
        </div>
      </motion.div>

      <OnboardingEmailPush
        open={emailOpen}
        onClose={() => setEmailOpen(false)}
      >
        <EmailAuth
          key={emailInitialScreen}
          initialScreen={emailInitialScreen}
          onDone={() => {
            setEmailOpen(false);
            setWelcomeLayerX(0);
            setWelcomeVeilOpacity(0);
          }}
          onRevealWelcome={() => onRevealWelcome()}
        />
      </OnboardingEmailPush>

      {oauthAlert ? (
        <IOSAlert
          title={OAUTH_SOON_TITLE}
          message={oauthAlertMessage}
          onClose={() => setOauthAlert(false)}
        />
      ) : null}
    </>
  );
}