import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { OnboardingApp } from "./OnboardingApp";
import { dismissKeyboardAndWait } from "./keyboardDismiss";
import "./OnboardingLayout.css";
import "./EmailAuth.css";

type EmailAuthProps = {
  onDone: () => void;
};

const EMAIL_SCREEN_TITLE = "Votre e-mail";

/** Parcours inscription e-mail (4 écrans) + connexion comptes existants. */
export function EmailAuth({ onDone }: EmailAuthProps) {
  const [fadeOut, setFadeOut] = useState(false);
  const [onEmailScreen, setOnEmailScreen] = useState(true);
  const leavingRef = useRef(false);
  const shellRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = shellRef.current;
    if (!el || el.dataset.obHeightLocked === "1") return;
    const h = window.innerHeight;
    el.style.height = `${h}px`;
    el.style.maxHeight = `${h}px`;
    el.dataset.obHeightLocked = "1";
  }, []);

  useEffect(() => {
    const root = shellRef.current;
    if (!root) return;

    const syncEmailScreen = () => {
      const title = root.querySelector(".ob-screen__title");
      setOnEmailScreen(title?.textContent?.trim() === EMAIL_SCREEN_TITLE);
    };

    syncEmailScreen();
    const observer = new MutationObserver(syncEmailScreen);
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, []);

  const clearEmailField = useCallback(() => {
    const input = shellRef.current?.querySelector(
      'input[type="email"]',
    ) as HTMLInputElement | null;
    if (!input) return;
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, []);

  const leaveToApp = useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    await dismissKeyboardAndWait();
    setFadeOut(true);
    await new Promise((r) => window.setTimeout(r, 300));
    onDone();
  }, [onDone]);

  const leaveToWelcome = useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    await dismissKeyboardAndWait();
    clearEmailField();

    const sheet = shellRef.current?.closest(
      ".welcome-push__sheet",
    ) as HTMLElement | null;
    if (sheet?.classList.contains("welcome-push__sheet--open")) {
      sheet.classList.remove("welcome-push__sheet--open");
      await new Promise((r) => window.setTimeout(r, 500));
    } else {
      setFadeOut(true);
      await new Promise((r) => window.setTimeout(r, 300));
    }

    onDone();
  }, [clearEmailField, onDone]);

  return (
    <div
      ref={shellRef}
      className={
        fadeOut ? "email-auth-shell email-auth-shell--out" : "email-auth-shell"
      }
    >
      {onEmailScreen ? (
        <div className="email-auth__back-slot">
          <button
            type="button"
            className="email-auth__back"
            aria-label="Retour"
            onClick={() => void leaveToWelcome()}
          >
            <svg width="12" height="20" viewBox="0 0 12 20" aria-hidden>
              <path
                fill="currentColor"
                d="M10.5 1.2a1 1 0 0 1 0 1.4L3.6 9.5l6.9 6.9a1 1 0 0 1-1.4 1.4l-7.6-7.6a1 1 0 0 1 0-1.4l7.6-7.6a1 1 0 0 1 1.4 0Z"
              />
            </svg>
          </button>
        </div>
      ) : null}
      <OnboardingApp
        onExit={() => void leaveToApp()}
        onLoginSuccess={() => void leaveToApp()}
      />
    </div>
  );
}