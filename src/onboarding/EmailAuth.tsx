import { useCallback, useRef, useState } from "react";
import { OnboardingApp } from "./OnboardingApp";
import { dismissKeyboardAndWait } from "./keyboardDismiss";
import "./OnboardingLayout.css";
import "./EmailAuth.css";

type EmailAuthProps = {
  onDone: () => void;
};

/** Parcours inscription e-mail (4 écrans) + connexion comptes existants. */
export function EmailAuth({ onDone }: EmailAuthProps) {
  const [fadeOut, setFadeOut] = useState(false);
  const leavingRef = useRef(false);
  const shellRef = useRef<HTMLDivElement>(null);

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

  const onLoginSuccessFromOtp = useCallback(() => {
    if (leavingRef.current) return;
    leavingRef.current = true;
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
      <OnboardingApp
        onExit={() => void leaveToApp()}
        onLoginSuccess={onLoginSuccessFromOtp}
        onWelcomeBack={() => void leaveToWelcome()}
      />
    </div>
  );
}