import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, X } from "lucide-react";
import { AppleSheet } from "../AppleSheet/AppleSheet";
import "./AccountSheet.css";

const DEMO_PROFILE = {
  name: "Keryan Bouzerda",
  company: "AKNO Artisan",
  initials: "KB",
} as const;

const MENU_PRIMARY = [
  "Abonnement",
  "Entreprise",
  "Équipe",
  "Notifications",
] as const;

const MENU_SECONDARY = ["Sécurité et Face ID", "Aide et contact"] as const;

export type AccountSheetProps = {
  open: boolean;
  onClose: () => void;
};

function SettingsRow({ label }: { label: string }) {
  return (
    <button type="button" className="account-sheet__row">
      <span className="account-sheet__row-label">{label}</span>
      <ChevronRight
        className="account-sheet__chevron"
        size={17}
        strokeWidth={2.2}
        aria-hidden
      />
    </button>
  );
}

export function AccountSheet({ open, onClose }: AccountSheetProps) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (mounted) {
      setClosing(true);
    }
  }, [open, mounted]);

  if (!mounted) return null;

  const host =
    document.querySelector<HTMLElement>(".root") ?? document.body;

  const requestClose = () => {
    if (closing) return;
    setClosing(true);
  };

  const handleDismiss = () => {
    setMounted(false);
    setClosing(false);
    onClose();
  };

  return createPortal(
    <div className="account-sheet-host" aria-hidden={!open && !closing}>
      <AppleSheet
        title="Compte"
        animateIn={!closing}
        openTop={0.65}
        closing={closing}
        onDismiss={handleDismiss}
      >
        <div className="account-sheet">
          <header className="account-sheet__toolbar">
            <h2 className="account-sheet__title">Compte</h2>
            <button
              type="button"
              className="account-sheet__close"
              aria-label="Fermer"
              onPointerUp={(e) => {
                e.stopPropagation();
                requestClose();
              }}
            >
              <span className="account-sheet__close-disc" aria-hidden>
                <X size={16} strokeWidth={2.5} />
              </span>
            </button>
          </header>

          <button type="button" className="account-sheet__card account-sheet__profile">
            <span
              className="account-sheet__avatar"
              aria-hidden
            >
              {DEMO_PROFILE.initials}
            </span>
            <span className="account-sheet__profile-text">
              <span className="account-sheet__profile-name">
                {DEMO_PROFILE.name}
              </span>
              <span className="account-sheet__profile-company">
                {DEMO_PROFILE.company}
              </span>
            </span>
            <ChevronRight
              className="account-sheet__chevron"
              size={17}
              strokeWidth={2.2}
              aria-hidden
            />
          </button>

          <section className="account-sheet__card" aria-label="Réglages">
            {MENU_PRIMARY.map((label) => (
              <SettingsRow key={label} label={label} />
            ))}
          </section>

          <section className="account-sheet__card" aria-label="Assistance">
            {MENU_SECONDARY.map((label) => (
              <SettingsRow key={label} label={label} />
            ))}
          </section>

          <section className="account-sheet__card account-sheet__card--solo">
            <button type="button" className="account-sheet__logout">
              Se déconnecter
            </button>
          </section>
        </div>
      </AppleSheet>
    </div>,
    host,
  );
}