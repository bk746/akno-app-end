import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { dismissKeyboard } from "./keyboardDismiss";

type OnboardingEmailPushProps = {
  open: boolean;
  onClose: () => void;
  children?: ReactNode;
};

export function OnboardingEmailPush({
  open,
  onClose,
  children,
}: OnboardingEmailPushProps) {
  const [presented, setPresented] = useState(false);

  useEffect(() => {
    if (!open) {
      setPresented(false);
      return;
    }
    setPresented(false);
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => setPresented(true));
    });
    return () => cancelAnimationFrame(id);
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="welcome-push"
      role="dialog"
      aria-modal="true"
      aria-label="Connexion par e-mail"
    >
      <div
        className={
          presented
            ? "welcome-push__sheet welcome-push__sheet--open"
            : "welcome-push__sheet"
        }
      >
        <button
          type="button"
          className="welcome-push__back"
          aria-label="Retour"
          onClick={() => {
            dismissKeyboard();
            onClose();
          }}
        >
          <svg
            className="welcome-push__back-icon"
            width="12"
            height="20"
            viewBox="0 0 12 20"
            aria-hidden
          >
            <path
              d="M10.5 1.5 2 10l8.5 8.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <div className="welcome-push__content">{children}</div>
      </div>
    </div>,
    document.body,
  );
}