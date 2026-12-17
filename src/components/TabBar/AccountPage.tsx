import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ChevronRight, Lock } from "lucide-react";
import pkg from "../../../package.json";
import { ReglagesReceptionniste } from "../../ReglagesReceptionniste";
import { requestGuidedTour, TOUR_ENABLED } from "../tour/GuidedTour";
import { ApprendreAknoScreen } from "../tour/ApprendreAknoScreen";
import { useAccount, type AccountStatus } from "../../lib/accountApi";
import { LEGAL_PATH_BY_DOC, supportEmail } from "../../lib/legal";
import { signOutAndCleanup } from "../../lib/sessionCleanup";
import { useArtisanIdentity } from "../../lib/artisanIdentity";
import { AbonnementScreen, PLAN_NAME } from "../Abonnement/AbonnementScreen";
import { ReceptionLockSheet } from "../Abonnement/ReceptionLock";
import { isAdminEmail } from "../../lib/adminApi";
import { isLitePlan } from "../../lib/receptionLock";
import { isNative } from "../../lib/native";
import { DeleteAccountScreen, exportMyData } from "./AccountDataScreens";
import {
  applyFacturationSettings,
  readFacturationSettingsFromStorage,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { AgendaTeam } from "../AgendaTeam/AgendaTeam";
import {
  FacturationSheetEmpty,
  sheetEmptyPresets,
} from "../Facturation/FacturationSheetEmpty";
import { ReglagesEntreprise } from "../Facturation/ReglagesEntreprise";
import { ReglagesInternalNavHost } from "../Facturation/ReglagesInternalNav";
import { PushPage } from "../StablePushPage";
import { AccountSecurityScreen } from "./AccountSecurityScreen";
import { NotificationsScreen } from "./NotificationsScreen";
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

const LEGAL_MENU: { href: string; label: string }[] = [
  { href: LEGAL_PATH_BY_DOC.cgv, label: "Conditions générales de vente" },
  { href: LEGAL_PATH_BY_DOC["mentions-legales"], label: "Mentions légales" },
  { href: LEGAL_PATH_BY_DOC.confidentialite, label: "Politique de confidentialité" },
  { href: LEGAL_PATH_BY_DOC.dpa, label: "Accord de sous-traitance (DPA)" },
];

type AccountSheet =
  | null
  | "entreprise"
  | "receptionniste"
  | "equipe"
  | "notifications"
  | "legal"
  | "securite"
  | "apprendre"
  | "abonnement"
  | "supprimer";

export type AccountPageProps = {
  headerRef?: RefObject<HTMLElement | null>;
};

/** AD-51 · Forfait affiché depuis le serveur (table subscriptions), plus jamais depuis user_metadata. */
export function subscriptionDetail(a: AccountStatus | null): string {
  if (!a) return "";
  const plan = a.billing?.plan ?? a.entitlements.aknoPlan ?? "lite";
  const statut = a.billing?.statut;
  const name = PLAN_NAME[plan];
  if (plan === "lite") return `${name} · Gratuit`;
  if (statut === "impaye") return `${name} · Paiement en échec`;
  if (statut === "resiliation") return `${name} · Résilié`;
  if (statut === "annule") return `${name} · Annulé`;
  return name;
}

function SettingsRow({
  label,
  onClick,
  locked = false,
}: {
  label: string;
  onClick?: () => void;
  /** Forfait Lite : ligne grisée + cadenas à la place du chevron. */
  locked?: boolean;
}) {
  return (
    <button
      type="button"
      className={`account-page__row${locked ? " account-page__row--locked" : ""}`}
      onClick={onClick}
      aria-label={locked ? `${label}, verrouillée (forfait Standard ou Pro)` : undefined}
    >
      <span className="account-page__row-label">{label}</span>
      {locked ? (
        <Lock
          className="account-page__lock"
          size={15}
          strokeWidth={2.2}
          aria-hidden
        />
      ) : (
        <ChevronRight
          className="account-page__chevron"
          size={14}
          strokeWidth={2.4}
          aria-hidden
        />
      )}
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
  const account = useAccount();
  const subscription = subscriptionDetail(account);
  // Forfait Lite (compte chargé) : réceptionniste IA verrouillée. Jamais verrouillé pendant le chargement.
  const receptionLocked = isLitePlan(account);
  const receptionLockedRef = useRef(receptionLocked);
  receptionLockedRef.current = receptionLocked;
  const [lockSheetOpen, setLockSheetOpen] = useState(false);
  const [dataMsg, setDataMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [sheet, setSheet] = useState<AccountSheet>(null);
  // AD-56 · identité synchrone (cache mémoire / localStorage / session) : plus de « ? » ni « Compte » en attendant le réseau.
  const { uid: authUserId, email: authEmail, identity } = useArtisanIdentity();
  const identityPrenom = identity?.prenom ?? "";
  const identityEntreprise = identity?.entreprise ?? "";
  const identityKnown = Boolean(identityPrenom || identityEntreprise);
  const profileName = identityKnown ? artisanDisplayName(identityPrenom, identityEntreprise) : "";
  const profileCompany = identityPrenom && identityEntreprise ? identityEntreprise : "";
  const profileInitialsLabel = identityKnown
    ? artisanInitials(identityPrenom, identityEntreprise)
    : "";
  const [facturationSettings, setFacturationSettings] = useState(
    () => readFacturationSettingsFromStorage(),
  );

  // AD-58 · à l'ouverture d'Entreprise, relire le stockage (rempli au préchargement) avant la peinture : pas de saut de valeurs.
  useLayoutEffect(() => {
    if (sheet === "entreprise") setFacturationSettings(readFacturationSettingsFromStorage());
  }, [sheet]);

  const onFacturationSettingsChange = useCallback((next: FacturationSettings) => {
    setFacturationSettings(applyFacturationSettings(next));
  }, []);

  const openLegalPage = useCallback((href: string) => {
    window.location.href = href;
  }, []);

  const openContactMail = useCallback(() => {
    window.location.href = `mailto:${supportEmail()}?subject=${encodeURIComponent("Aide Akno")}`;
  }, []);

  const organisationAction = useCallback((label: (typeof ORGANISATION_ROWS)[number]) => {
    if (label === "Entreprise") setSheet("entreprise");
    else if (label === "Réceptionniste") {
      if (receptionLockedRef.current) setLockSheetOpen(true);
      else setSheet("receptionniste");
    } else if (label === "Équipe") setSheet("equipe");
    else if (label === "Notifications") setSheet("notifications");
  }, []);

  const assistanceAction = useCallback((label: (typeof LEGAL_ROWS)[number]) => {
    if (label === "Sécurité et Face ID") setSheet("securite");
    else if (label === "Aide et contact") openContactMail();
    else if (label === "Conditions et confidentialité") setSheet("legal");
  }, [openContactMail]);

  const replayTour = useCallback(() => {
    requestGuidedTour(true);
  }, []);

  useEffect(() => {
    const onPremiersPasNav = (e: Event) => {
      const step = (e as CustomEvent<{ step?: string }>).detail?.step;
      if (step === "entreprise") setSheet("entreprise");
      else if (step === "receptionniste") {
        if (receptionLockedRef.current) setLockSheetOpen(true);
        else setSheet("receptionniste");
      }
    };
    window.addEventListener("akno-premiers-pas-nav", onPremiersPasNav);
    return () =>
      window.removeEventListener("akno-premiers-pas-nav", onPremiersPasNav);
  }, []);

  const signOut = useCallback(() => {
    void signOutAndCleanup({ reload: true });
  }, []);

  const exportData = useCallback(() => {
    if (exporting) return;
    setExporting(true);
    setDataMsg(null);
    void exportMyData().then((err) => {
      setExporting(false);
      setDataMsg(err ? { text: err, error: true } : { text: "Export téléchargé (fichier JSON)." });
    });
  }, [exporting]);

  const showAccountSetupEmpty = Boolean(identity?.fromDb) && !identityKnown;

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
              onClick={() => setSheet("entreprise")}
            >
              <span className="account-page__avatar" aria-hidden>
                {profileInitialsLabel}
              </span>
              <span className="account-page__profile-text">
                <span className="account-page__profile-name">
                  {profileName || "\u00a0"}
                </span>
                <span className="account-page__profile-company">
                  {profileCompany || (identity?.fromDb ? "—" : "\u00a0")}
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
                  onClick={() => setSheet("abonnement")}
                />
              </section>
              <p className="account-page__footnote">
                {isNative() ? "Forfait et usage du mois." : "Forfait, usage du mois, paiement et factures Akno."}
              </p>
            </div>

            {isAdminEmail(authEmail) ? (
              <div className="account-page__group">
                <section className="account-page__card" aria-label="Administration">
                  <SettingsRow
                    label="Tableau de bord admin"
                    onClick={() => window.location.assign("/admin")}
                  />
                </section>
              </div>
            ) : null}

            <div className="account-page__group">
              <section className="account-page__card" aria-label="Organisation">
                {ORGANISATION_ROWS.map((label) => (
                  <SettingsRow
                    key={label}
                    label={label}
                    locked={label === "Réceptionniste" && receptionLocked}
                    onClick={() => organisationAction(label)}
                  />
                ))}
              </section>
              <p className="account-page__footnote">
                Informations légales, logo, IBAN, réglages de la réceptionniste
                et de l&apos;équipe.
              </p>
            </div>

            <div className="account-page__group">
              <section className="account-page__card" aria-label="Assistance">
                {TOUR_ENABLED ? (
                  <SettingsRow
                    label="Revoir le tutoriel"
                    onClick={replayTour}
                  />
                ) : null}
                {TOUR_ENABLED ? (
                  <SettingsRow
                    label="Apprendre Akno"
                    onClick={() => setSheet("apprendre")}
                  />
                ) : null}
                {LEGAL_ROWS.map((label) => (
                  <SettingsRow
                    key={label}
                    label={label}
                    onClick={() => assistanceAction(label)}
                  />
                ))}
              </section>
            </div>

            <div className="account-page__group">
              <section className="account-page__card" aria-label="Mes données">
                <SettingsRow
                  label={exporting ? "Export en cours…" : "Exporter mes données"}
                  onClick={exportData}
                />
              </section>
              <p
                className="account-page__footnote"
                role={dataMsg?.error ? "alert" : undefined}
                style={dataMsg?.error ? { color: "#ff3b30" } : undefined}
              >
                {dataMsg?.text ?? "Copie complète de ton compte (RGPD) au format JSON."}
              </p>
            </div>
          </div>
          )}

          <section
            className="account-page__card account-page__card--solo"
            aria-label="Session"
            style={{ marginTop: 32 }}
          >
            <DestructiveRow label="Se déconnecter" onClick={signOut} />
            <DestructiveRow
              label="Supprimer mon compte"
              onClick={() => setSheet("supprimer")}
            />
          </section>
          {/* AD-57 · version en pied de page, centrée, au-dessus de la barre d'onglets. */}
          <p className="account-page__version">Version {APP_VERSION}</p>
        </div>
      </div>

      <PushPage
        open={sheet === "entreprise"}
        onClose={() => setSheet(null)}
        title=""
        transparentHeader
      >
        {sheet === "entreprise" ? (
          <ReglagesInternalNavHost>
            <ReglagesEntreprise
              settings={facturationSettings}
              onSettingsChange={onFacturationSettingsChange}
            />
          </ReglagesInternalNavHost>
        ) : null}
      </PushPage>
      <PushPage
        open={sheet === "receptionniste"}
        onClose={() => setSheet(null)}
        title=""
        transparentHeader
      >
        {sheet === "receptionniste" ? (
          <ReglagesReceptionniste />
        ) : null}
      </PushPage>
      {/* AD-104b · écran Notifications pour tous les forfaits (avant : ouvrait les réglages Réceptionniste). */}
      <PushPage
        open={sheet === "notifications"}
        onClose={() => setSheet(null)}
        title=""
        transparentHeader
      >
        {sheet === "notifications" ? <NotificationsScreen /> : null}
      </PushPage>
      <PushPage
        open={sheet === "equipe"}
        onClose={() => setSheet(null)}
        title=""
        transparentHeader
      >
        {sheet === "equipe" ? <AgendaTeam /> : null}
      </PushPage>
      <PushPage
        open={sheet === "legal"}
        onClose={() => setSheet(null)}
        title="Conditions et confidentialité"
      >
        <section className="account-page__card" aria-label="Pages légales">
          {LEGAL_MENU.map((item) => (
            <SettingsRow
              key={item.href}
              label={item.label}
              onClick={() => openLegalPage(item.href)}
            />
          ))}
        </section>
      </PushPage>
      <PushPage
        open={sheet === "securite"}
        onClose={() => setSheet(null)}
        title="Sécurité"
      >
        {sheet === "securite" && authUserId ? (
          <AccountSecurityScreen userId={authUserId} email={authEmail} />
        ) : null}
      </PushPage>
      <ReceptionLockSheet
        open={lockSheetOpen && receptionLocked}
        onClose={() => setLockSheetOpen(false)}
      />
      <PushPage
        open={sheet === "abonnement"}
        onClose={() => setSheet(null)}
        title="Abonnement"
      >
        {sheet === "abonnement" ? <AbonnementScreen /> : null}
      </PushPage>
      <PushPage
        open={sheet === "supprimer"}
        onClose={() => setSheet(null)}
        title="Supprimer mon compte"
      >
        {sheet === "supprimer" ? <DeleteAccountScreen /> : null}
      </PushPage>
      <PushPage
        open={sheet === "apprendre"}
        onClose={() => setSheet(null)}
        title="Apprendre Akno"
      >
        {sheet === "apprendre" ? <ApprendreAknoScreen /> : null}
      </PushPage>
    </div>
  );
}