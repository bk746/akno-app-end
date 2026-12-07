import { forwardRef, useCallback, useEffect, useState, type RefObject } from "react";
import { ChevronRight } from "lucide-react";
import pkg from "../../../package.json";
import { api } from "../../lib/accountApi";
import { normalizePlanId } from "../../onboarding/plans";
import { supabase } from "../../lib/supabase";
import {
  FacturationSheetEmpty,
  sheetEmptyPresets,
} from "../Facturation/FacturationSheetEmpty";
import "./AccountPage.css";

const APP_VERSION = pkg.version;

function artisanInitials(
  prenom?: string | null,
  entreprise?: string | null,
): string {
  const a = (prenom ?? "").trim().charAt(0);
  const b = (entreprise ?? "").trim().charAt(0);
  if (a && b) return `${a}${b}`.toUpperCase();
  if (a) return a.toUpperCase();
  if (b) return b.toUpperCase();
  return "?";
}

function artisanDisplayName(prenom: string, entreprise: string): string {
  if (prenom && entreprise) return prenom;
  if (prenom) return prenom;
  if (entreprise) return entreprise;
  return "Compte";
}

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
  const plan = normalizePlanId(meta?.plan);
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
  onClick,
}: {
  label: string;
  detail: string;
  onClick?: () => void;
}) {
  return (
    <button type="button" className="account-page__row" onClick={onClick}>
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
  const [profileName, setProfileName] = useState("");
  const [profileCompany, setProfileCompany] = useState("");
  const [profileInitialsLabel, setProfileInitialsLabel] = useState("?");
  const [profileReady, setProfileReady] = useState(false);

  useEffect(() => {
    const apply = (meta: Record<string, unknown> | undefined) => {
      setSubscription(subscriptionDetail(meta));
    };
    const loadArtisan = async (userId: string) => {
      const { data } = await supabase
        .from("artisans")
        .select("prenom, nom_entreprise, entreprise_nom")
        .eq("id", userId)
        .maybeSingle();
      setProfileReady(true);
      if (!data) return;
      const row = data as {
        prenom?: string;
        entreprise_nom?: string;
        nom_entreprise?: string;
      };
      const prenom = (row.prenom ?? "").trim();
      const entreprise = (row.nom_entreprise ?? row.entreprise_nom ?? "").trim();
      setProfileName(artisanDisplayName(prenom, entreprise));
      setProfileCompany(prenom && entreprise ? entreprise : prenom ? "" : "");
      setProfileInitialsLabel(artisanInitials(prenom, entreprise));
    };
    void supabase.auth.getUser().then(({ data: { user } }) => {
      apply(user?.user_metadata);
      if (user?.id) void loadArtisan(user.id);
      else setProfileReady(true);
    });
    const {
      data: { subscription: authSub },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      apply(session?.user.user_metadata);
      if (session?.user?.id) void loadArtisan(session.user.id);
    });
    return () => authSub.unsubscribe();
  }, []);

  const signOut = useCallback(() => {
    void supabase.auth.signOut();
  }, []);

  const openForfaitChooser = useCallback(async () => {
    const { error } = await supabase.auth.updateUser({
      data: { onboarding_pending: true, onboarding_step: "forfait" },
    });
    if (error) return;
    await supabase.auth.refreshSession();
  }, []);

  const manageSubscription = useCallback(() => {
    void (async () => {
      const r = await api("/api/account", { action: "billing_portal" });
      if (r.ok && typeof r.url === "string") {
        window.location.href = r.url;
        return;
      }
      if (r.status === 404 || r.offers === true) {
        await openForfaitChooser();
      }
    })();
  }, [openForfaitChooser]);

  const showAccountSetupEmpty =
    profileReady && profileName === "Compte" && !profileCompany;

  return (
    <div className="account-page">
      <div className="account-page__scroll">
        <h1 className="account-page__title">Compte</h1>
        <div className="account-page__content">
          {showAccountSetupEmpty ? (
            <FacturationSheetEmpty {...sheetEmptyPresets.account} />
          ) : (
          <div className="account-page__sections">
            <button
              type="button"
              className="account-page__card account-page__profile"
            >
              <span className="account-page__avatar" aria-hidden>
                {profileInitialsLabel}
              </span>
              <span className="account-page__profile-text">
                <span className="account-page__profile-name">
                  {profileName || "Compte"}
                </span>
                <span className="account-page__profile-company">
                  {profileCompany || "—"}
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
                  onClick={manageSubscription}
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
          )}
        </div>
      </div>
    </div>
  );
}