import { OnboardingApp } from "./OnboardingApp";

type EmailAuthProps = {
  onDone: () => void;
};

/** Parcours inscription e-mail (4 écrans) + connexion comptes existants. */
export function EmailAuth({ onDone }: EmailAuthProps) {
  return (
    <OnboardingApp
      onExit={onDone}
      onLoginSuccess={onDone}
    />
  );
}