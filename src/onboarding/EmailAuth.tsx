import { useCallback, useEffect, useRef, useState } from "react";
import { OnboardingApp, type OnboardingAppProps } from "./OnboardingApp";
import { dismissKeyboardAndWait } from "./keyboardDismiss";
import { installIosDocumentScrollLock } from "./iosDocumentScrollLock";
import "./OnboardingLayout.css";
import "./EmailAuth.css";

type EmailAuthProps = {
  onDone: () => void;
  onRevealWelcome?: () => void | Promise<void>;
  initialScreen?: OnboardingAppProps["initialScreen"];
};

/** Parcours inscription e-mail (4 écrans) + connexion comptes existants. */
export function EmailAuth({
  onDone,
  onRevealWelcome,
  initialScreen = "signup-email",
}: EmailAuthProps) {
  const [fadeOut, setFadeOut] = useState(false);
  const [welcomePanelExit, setWelcomePanelExit] = useState(false);
  const leavingRef = useRef(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const exitResolveRef = useRef<(() => void) | null>(null);

  useEffect(() => installIosDocumentScrollLock(), []);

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

    const waitPanelExit = new Promise<void>((resolve) => {
      exitResolveRef.current = resolve;
    });

    if (sheet?.classList.contains("welcome-push__sheet--open")) {
      sheet.classList.add("welcome-push__sheet--welcome-back");
      await onRevealWelcome?.();
      setWelcomePanelExit(true);
      await waitPanelExit;
      sheet.classList.remove(
        "welcome-push__sheet--open",
        "welcome-push__sheet--welcome-back",
      );
    } else {
      setFadeOut(true);
      await new Promise((r) => window.setTimeout(r, 300));
    }

    onDone();
  }, [clearEmailField, onDone, onRevealWelcome]);

  const onWelcomePanelExitComplete = useCallback(() => {
    exitResolveRef.current?.();
    exitResolveRef.current = null;
  }, []);

  return (
    <div
      ref={shellRef}
      className={
        fadeOut ? "email-auth-shell email-auth-shell--out" : "email-auth-shell"
      }
    >
      <OnboardingApp
        key={initialScreen}
        initialScreen={initialScreen}
        onExit={() => void leaveToApp()}
        onLoginSuccess={onLoginSuccessFromOtp}
        onWelcomeBack={() => leaveToWelcome()}
        welcomePanelExit={welcomePanelExit}
        onWelcomePanelExitComplete={onWelcomePanelExitComplete}
      />
    </div>
  );
}