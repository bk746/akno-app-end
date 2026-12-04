import { useCallback, useRef, useState } from "react";
import { OnboardingApp } from "./OnboardingApp";
import { dismissKeyboardAndWait } from "./keyboardDismiss";
import "./OnboardingLayout.css";

type EmailAuthProps = {
  onDone: () => void;
};

/** Parcours inscription e-mail (4 écrans) + connexion comptes existants. */
export function EmailAuth({ onDone }: EmailAuthProps) {
  const [fadeOut, setFadeOut] = useState(false);
  const leavingRef = useRef(false);

  const leaveToApp = useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    await dismissKeyboardAndWait();
    setFadeOut(true);
    await new Promise((r) => window.setTimeout(r, 300));
    onDone();
  }, [onDone]);

  return (
    <div
      className={
        fadeOut ? "email-auth-shell email-auth-shell--out" : "email-auth-shell"
      }
    >
      <OnboardingApp
        onExit={() => void leaveToApp()}
        onLoginSuccess={() => void leaveToApp()}
      />
    </div>
  );
}