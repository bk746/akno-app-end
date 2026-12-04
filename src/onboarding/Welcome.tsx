import { useCallback, useId, useState } from "react";
import { motion } from "motion/react";
import { PushPage } from "../components/PushPage/PushPage";
import { supabase } from "../lib/supabase";
import {
  motionTransitionStandard,
  useMotionPrefs,
} from "../lib/motion";
import { EmailAuth } from "./EmailAuth";
import "./Welcome.css";

function AppleLogo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="20"
      height="20"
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
    <svg className={className} width="20" height="20" viewBox="0 0 48 48" aria-hidden>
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
  const { reduceMotion } = useMotionPrefs();
  const transition = motionTransitionStandard(reduceMotion);
  const [emailOpen, setEmailOpen] = useState(false);
  const [oauthAlert, setOauthAlert] = useState(false);
  const [busy, setBusy] = useState<"apple" | "google" | null>(null);

  const oauth = useCallback(async (provider: "apple" | "google") => {
    setBusy(provider);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: window.location.origin },
      });
      if (error) setOauthAlert(true);
    } catch {
      setOauthAlert(true);
    } finally {
      setBusy(null);
    }
  }, []);

  return (
    <>
      <div className="welcome">
        <motion.div
          className="welcome__inner"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={transition}
        >
          <header className="welcome__hero">
            <motion.div
              className="welcome__logo"
              aria-label="Akno"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...transition, delay: reduceMotion ? 0 : 0.04 }}
            />
            <motion.h1
              className="welcome__title"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...transition, delay: reduceMotion ? 0 : 0.08 }}
            >
              Votre bureau tient dans votre poche.
            </motion.h1>
            <motion.p
              className="welcome__subtitle"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...transition, delay: reduceMotion ? 0 : 0.12 }}
            >
              Réceptionniste, devis et chantiers, au même endroit.
            </motion.p>
          </header>

          <motion.footer
            className="welcome__footer"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...transition, delay: reduceMotion ? 0 : 0.16 }}
          >
            <h2 className="visually-hidden">Connexion</h2>
            <div className="welcome__actions">
              <button
                type="button"
                className="welcome__btn welcome__btn--apple"
                disabled={busy !== null}
                onClick={() => oauth("apple")}
              >
                <AppleLogo className="welcome__btn-icon" />
                <span>Continuer avec Apple</span>
              </button>
              <button
                type="button"
                className="welcome__btn welcome__btn--google"
                disabled={busy !== null}
                onClick={() => oauth("google")}
              >
                <GoogleLogo className="welcome__btn-icon" />
                <span>Continuer avec Google</span>
              </button>
              <button
                type="button"
                className="welcome__btn welcome__btn--email"
                disabled={busy !== null}
                onClick={() => setEmailOpen(true)}
              >
                Continuer avec un e-mail
              </button>
            </div>
            <p className="welcome__legal">
              En continuant, vous acceptez les{" "}
              <span className="welcome__legal-link">Conditions</span> et la{" "}
              <span className="welcome__legal-link">
                Politique de confidentialité
              </span>
              .
            </p>
          </motion.footer>
        </motion.div>
      </div>

      <PushPage
        open={emailOpen}
        onClose={() => setEmailOpen(false)}
        title=""
        transparentHeader
      >
        {emailOpen ? (
          <EmailAuth onDone={() => setEmailOpen(false)} />
        ) : null}
      </PushPage>

      {oauthAlert ? (
        <IOSAlert
          title="Bientôt disponible"
          message="Cette méthode de connexion n’est pas encore activée. Utilisez votre e-mail pour continuer."
          onClose={() => setOauthAlert(false)}
        />
      ) : null}
    </>
  );
}