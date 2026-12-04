import { forwardRef, type RefObject } from "react";
import { ChevronRight } from "lucide-react";
import "./AccountPage.css";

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

export type AccountPageProps = {
  headerRef?: RefObject<HTMLElement | null>;
};

function SettingsRow({ label }: { label: string }) {
  return (
    <button type="button" className="account-page__row">
      <span className="account-page__row-label">{label}</span>
      <ChevronRight
        className="account-page__chevron"
        size={14}
        strokeWidth={2.4}
        aria-hidden
      />
    </button>
  );
}

export const AccountTopBar = forwardRef<HTMLDivElement>(
  function AccountTopBar(_props, ref) {
    return (
      <header className="top-bar account-page__top-bar">
        <h1 className="top-bar__title">Compte</h1>
        <div ref={ref} className="top-bar__motion" aria-hidden />
      </header>
    );
  },
);

export function AccountPage(_props: AccountPageProps) {
  return (
    <div className="account-page">
      <div className="account-page__scroll">
        <h1 className="account-page__title">Compte</h1>
        <div className="account-page__content">
          <div className="account-page__sections">
            <button
              type="button"
              className="account-page__card account-page__profile"
            >
              <span className="account-page__avatar" aria-hidden>
                {DEMO_PROFILE.initials}
              </span>
              <span className="account-page__profile-text">
                <span className="account-page__profile-name">
                  {DEMO_PROFILE.name}
                </span>
                <span className="account-page__profile-company">
                  {DEMO_PROFILE.company}
                </span>
              </span>
              <ChevronRight
                className="account-page__chevron"
                size={14}
                strokeWidth={2.4}
                aria-hidden
              />
            </button>

            <div className="account-page__group">
              <section className="account-page__card" aria-label="Organisation">
                {MENU_PRIMARY.map((label) => (
                  <SettingsRow key={label} label={label} />
                ))}
              </section>
              <p className="account-page__footnote">
                Gérez votre abonnement, votre entreprise et les notifications de
                l&apos;équipe.
              </p>
            </div>

            <div className="account-page__group">
              <section className="account-page__card" aria-label="Assistance">
                {MENU_SECONDARY.map((label) => (
                  <SettingsRow key={label} label={label} />
                ))}
              </section>
              <p className="account-page__footnote">
                Sécurisez votre compte ou contactez le support AKNO.
              </p>
            </div>

            <section className="account-page__card account-page__card--solo">
              <button type="button" className="account-page__logout">
                Se déconnecter
              </button>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}