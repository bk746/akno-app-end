import { forwardRef, useCallback, useEffect, useState, type RefObject } from "react";
import { ChevronRight } from "lucide-react";
import pkg from "../../../package.json";
import { supabase } from "../../lib/supabase";
import "./AccountPage.css";

const APP_VERSION = pkg.version;

const DEMO_PROFILE = {
  name: "Keryan Bouzerda",
  company: "AKNO Artisan",
  initials: "KB",
} as const;

const ORGANISATION_ROWS = [
  "Entreprise",
  "Réceptionniste",
  "Équipe",
  "Notifications",
] as const;

const LEGAL_ROWS = [
  "Sécurité et Face ID",
  "Aide et contact",
  "Conditions et confidentialité",
] as const;

export type AccountPageProps = {
  headerRef?: RefObject<HTMLElement | null>;
};

function subscriptionDetail(
  meta: Record<string, unknown> | undefined,
): string {
  const plan = meta?.plan;
  const statut = meta?.plan_statut;
  const name =
    plan === "lite"
      ? "Lite"
      : plan === "standard"
        ? "Standard"
        : plan === "pro"
          ? "Pro"
          : null;
  if (!name) return "";
  if (plan === "lite") return "Lite · Gratuit";
  if (statut === "actif") return name;
  return `${name} · inactif`;
}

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

function SettingsRowWithDetail({
  label,
  detail,
}: {
  label: string;
  detail: string;
}) {
  return (
    <button type="button" className="account-page__row">
      <span className="account-page__row-label">{label}</span>
      <span className="account-page__row-detail">{detail}</span>
      <ChevronRight
        className="account-page__chevron"
        size={14}
        strokeWidth={2.4}
        aria-hidden
      />
    </button>
  );
}

function DestructiveRow({
  label,
  onClick,
}: {
  label: string;
  onClick?: () => void;
}) {
  return (
    <button type="button" className="account-page__logout" onClick={onClick}>
      {label}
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
  const [subscription, setSubscription] = useState("");

  useEffect(() => {
    const apply = (meta: Record<string, unknown> | undefined) => {
      setSubscription(subscriptionDetail(meta));
    };
    void supabase.auth.getUser().then(({ data: { user } }) => {
      apply(user?.user_metadata);
    });
    const {
      data: { subscription: authSub },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      apply(session?.user.user_metadata);
    });
    return () => authSub.unsubscribe();
  }, []);

  const signOut = useCallback(() => {
    void supabase.auth.signOut();
  }, []);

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
              <section className="account-page__card" aria-label="Abonnement">
                <SettingsRowWithDetail
                  label="Abonnement"
                  detail={subscription}
                />
              </section>
              <p className="account-page__footnote">
                Plan, crédits du mois, paiement et factures Akno.
              </p>
            </div>

            <div className="account-page__group">
              <section className="account-page__card" aria-label="Organisation">
                {ORGANISATION_ROWS.map((label) => (
                  <SettingsRow key={label} label={label} />
                ))}
              </section>
              <p className="account-page__footnote">
                Informations légales, logo, IBAN, réglages de la réceptionniste
                et de l&apos;équipe.
              </p>
            </div>

            <div className="account-page__group">
              <section className="account-page__card" aria-label="Assistance">
                {LEGAL_ROWS.map((label) => (
                  <SettingsRow key={label} label={label} />
                ))}
              </section>
              <p className="account-page__footnote">Version {APP_VERSION}</p>
            </div>

            <section className="account-page__card account-page__card--solo">
              <DestructiveRow label="Se déconnecter" onClick={signOut} />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}