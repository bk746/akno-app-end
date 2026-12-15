/* AD-35 · Tableau de bord admin (/admin) : comptes, abonnements Stripe en direct, réponses de l'intro.
   Même langage visuel que Clients et Compte : fond #f2f2f7, grand titre, cartes blanches arrondies, boutons PrimaryButton. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Lock, RefreshCw, Search, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { PrimaryButton } from "../components/ui/PrimaryButton";
import { IosActionSheet, type IosSheetAction } from "../components/ui/IosActionSheet";
import { showToast } from "../components/AppToast";
import {
  loadAdminOverview,
  setAdminPlan,
  type AdminAccount,
  type AdminOverview,
  type AdminPlan,
} from "../lib/adminApi";
import { METIER_OPTIONS, SOURCE_OPTIONS, TEAM_SIZE_OPTIONS, TIME_LOSS_OPTIONS } from "../onboarding/Questionnaire";
import "../components/Abonnement/AbonnementPlans.css";
import "./AdminPage.css";

type Tab = "apercu" | "comptes" | "intro";
type LoadState = "loading" | "ready" | "denied" | "signedout" | "error";

const PLAN_NAME: Record<AdminPlan, string> = { lite: "Lite", standard: "Standard", pro: "Pro" };
const PLAN_PRICE: Record<AdminPlan, { month: string; year: string }> = {
  lite: { month: "Gratuit", year: "Gratuit" },
  standard: { month: "89 € / mois", year: "854,40 € / an" },
  pro: { month: "149 € / mois", year: "1 430,40 € / an" },
};
const PLANS: AdminPlan[] = ["lite", "standard", "pro"];
const PAID_STATUSES = ["active", "past_due", "unpaid"];

const nf = new Intl.NumberFormat("fr-FR");
function euros(cents: number, currency = "eur"): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
function pct(n: number, total: number): string {
  if (!total) return "0 %";
  return Math.round((n / total) * 100) + " %";
}
function dateFr(iso: string | null | undefined, withYear = true): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });
}
function timeFr(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}
function initials(a: AdminAccount): string {
  const base = a.name || a.company || a.email;
  const parts = base.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || "?") + (parts[1]?.[0] || "")).toUpperCase();
}
function displayName(a: AdminAccount): string {
  return a.name || a.company || a.email || "Compte sans nom";
}
function normalize(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Statut lisible, toujours tiré de Stripe quand le compte a un abonnement. */
function statusLabel(a: AdminAccount, short = false): string {
  const s = a.stripe;
  if (s) {
    if (s.cancelAtPeriodEnd) return short ? "Résiliation prévue" : "Résiliation le " + dateFr(s.cancelAt || s.currentPeriodEnd, false);
    if (s.status === "active") return "Actif";
    if (s.status === "trialing") return short ? "Essai" : "Essai jusqu’au " + dateFr(s.trialEnd, false);
    if (s.status === "past_due" || s.status === "unpaid") return "Impayé";
    if (s.status === "incomplete") return "Paiement incomplet";
    if (s.status === "paused") return "En pause";
    return s.status;
  }
  if (a.planSource === "offert") return "Offert";
  if (a.ended.length) return "Résilié";
  return "Gratuit";
}

const STRIPE_STATUS_FR: Record<string, string> = {
  active: "Actif",
  trialing: "Essai",
  past_due: "Impayé",
  unpaid: "Impayé",
  incomplete: "Paiement incomplet",
  incomplete_expired: "Expiré",
  paused: "En pause",
  canceled: "Résilié",
};

/* ─── Petits composants (mêmes cartes que Compte) ─── */

function Card({ title, footer, children, className }: { title?: string; footer?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={"admin-page__group" + (className ? " " + className : "")}>
      {title ? <h2 className="admin-page__group-title">{title}</h2> : null}
      <div className="admin-page__card">{children}</div>
      {footer ? <p className="admin-page__footnote">{footer}</p> : null}
    </section>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="admin-page__row">
      <span className="admin-page__row-label">{label}</span>
      <span className={"admin-page__row-value" + (mono ? " admin-page__row-value--mono" : "")}>{value}</span>
    </div>
  );
}

function PlanPill({ plan }: { plan: AdminPlan }) {
  return <span className={"admin-page__pill admin-page__pill--" + plan}>{PLAN_NAME[plan]}</span>;
}

function Segmented({ value, onChange }: { value: Tab; onChange: (t: Tab) => void }) {
  const items: Array<[Tab, string]> = [
    ["apercu", "Aperçu"],
    ["comptes", "Comptes"],
    ["intro", "Intro"],
  ];
  return (
    <div className="abo-segmented admin-page__segmented" role="tablist" aria-label="Sections">
      {items.map(([k, label]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={value === k}
          className={"abo-segmented__item" + (value === k ? " abo-segmented__item--on" : "")}
          onClick={() => onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="admin-page__switch">
      <input type="checkbox" checked={on} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
      <span className="admin-page__switch-track" aria-hidden />
    </label>
  );
}

/* ─── Aperçu ─── */

function computeStats(accounts: AdminAccount[]) {
  const live = accounts.filter((a) => a.stripe);
  const weekAgo = Date.now() - 7 * 86400000;
  const mrr = live.filter((a) => PAID_STATUSES.includes(a.stripe!.status)).reduce((s, a) => s + a.stripe!.monthlyAmount, 0);
  return {
    total: accounts.length,
    done: accounts.filter((a) => a.onboardingDone).length,
    active: live.filter((a) => a.stripe!.status === "active").length,
    trialing: live.filter((a) => a.stripe!.status === "trialing").length,
    pastDue: live.filter((a) => a.stripe!.status === "past_due" || a.stripe!.status === "unpaid").length,
    cancelling: live.filter((a) => a.stripe!.cancelAtPeriodEnd).length,
    canceled: accounts.filter((a) => !a.stripe && a.ended.length > 0).length,
    offered: accounts.filter((a) => a.planSource === "offert").length,
    newWeek: accounts.filter((a) => a.createdAt && new Date(a.createdAt).getTime() >= weekAgo).length,
    mrr,
    currency: live[0]?.stripe?.currency || "eur",
    plans: {
      lite: accounts.filter((a) => a.plan === "lite").length,
      standard: accounts.filter((a) => a.plan === "standard").length,
      pro: accounts.filter((a) => a.plan === "pro").length,
    },
  };
}

function Stat({ value, label, tone }: { value: string; label: string; tone?: "danger" | "accent" }) {
  return (
    <div className="admin-page__stat">
      <span className={"admin-page__stat-value" + (tone ? " admin-page__stat-value--" + tone : "")}>{value}</span>
      <span className="admin-page__stat-label">{label}</span>
    </div>
  );
}

function Overview({ accounts, overview, excludedTests }: { accounts: AdminAccount[]; overview: AdminOverview; excludedTests: number }) {
  const s = useMemo(() => computeStats(accounts), [accounts]);
  const total = s.total || 1;
  return (
    <>
      <div className="admin-page__hero">
        <span className="admin-page__hero-label">Revenu mensuel récurrent</span>
        <span className="admin-page__hero-value">{overview.stripe.ok ? euros(s.mrr, s.currency) : "—"}</span>
        <span className="admin-page__hero-sub">
          {overview.stripe.ok
            ? s.active + s.pastDue === 0
              ? "Aucun abonnement payant pour l’instant"
              : "Soit " + euros(s.mrr * 12, s.currency) + " par an · essais non comptés"
            : "Stripe injoignable"}
        </span>
      </div>

      <div className="admin-page__stats">
        <Stat value={nf.format(s.total)} label="Comptes" />
        <Stat value={nf.format(s.done)} label={"Inscriptions terminées · " + pct(s.done, s.total)} />
        <Stat value={nf.format(s.active)} label="Abonnements actifs" tone="accent" />
        <Stat value={nf.format(s.trialing)} label="En essai" />
        <Stat value={nf.format(s.pastDue)} label="Impayés" tone={s.pastDue ? "danger" : undefined} />
        <Stat value={nf.format(s.cancelling)} label="Résiliations prévues" />
        <Stat value={nf.format(s.canceled)} label="Résiliés" />
        <Stat value={nf.format(s.newWeek)} label="Nouveaux · 7 jours" />
      </div>

      <Card
        title="Forfaits"
        footer={
          (s.offered ? s.offered + (s.offered > 1 ? " comptes ont" : " compte a") + " un forfait offert (sans Stripe). " : "") +
          (excludedTests ? (excludedTests > 1 ? excludedTests + " comptes de test exclus." : "1 compte de test exclu.") : "Comptes de test inclus.")
        }
      >
        <div className="admin-page__bar" role="img" aria-label={PLANS.map((p) => PLAN_NAME[p] + " " + pct(s.plans[p], s.total)).join(", ")}>
          {PLANS.map((p) =>
            s.plans[p] ? (
              <span key={p} className={"admin-page__bar-seg admin-page__bar-seg--" + p} style={{ flexGrow: s.plans[p] / total }} />
            ) : null,
          )}
        </div>
        {PLANS.map((p) => (
          <div key={p} className="admin-page__row">
            <span className="admin-page__row-label admin-page__row-label--dot">
              <span className={"admin-page__dot admin-page__dot--" + p} aria-hidden />
              {PLAN_NAME[p]}
            </span>
            <span className="admin-page__row-value">
              {nf.format(s.plans[p])} · {pct(s.plans[p], s.total)}
            </span>
          </div>
        ))}
      </Card>

      <Card
        title="Stripe"
        footer={
          overview.stripe.ok
            ? "Statuts et montants lus en direct dans Stripe à chaque ouverture. La base Akno n’est qu’une copie."
            : "Les chiffres d’abonnement sont indisponibles tant que Stripe ne répond pas."
        }
      >
        <InfoRow
          label="Connexion"
          value={
            overview.stripe.ok ? (
              <span className="admin-page__ok">
                <Check size={15} strokeWidth={2.6} aria-hidden /> {overview.stripe.mode === "live" ? "Live" : "Mode test"}
              </span>
            ) : (
              <span className="admin-page__danger">Erreur</span>
            )
          }
        />
        {overview.stripe.ok ? (
          <InfoRow label="Abonnements Stripe" value={nf.format(overview.stripe.subscriptions)} />
        ) : (
          <InfoRow label="Détail" value={overview.stripe.error || "—"} />
        )}
        <InfoRow label="Mis à jour" value={"à " + timeFr(overview.stripe.fetchedAt)} />
      </Card>
    </>
  );
}

/* ─── Liste des comptes ─── */

function AccountRow({ a, onOpen }: { a: AdminAccount; onOpen: () => void }) {
  return (
    <li className="admin-page__item">
      <button type="button" className="admin-page__account" onClick={onOpen}>
        <span className="admin-page__avatar" aria-hidden>
          {initials(a)}
        </span>
        <span className="admin-page__account-text">
          <span className="admin-page__account-name">{displayName(a)}</span>
          <span className="admin-page__account-detail">
            {[statusLabel(a, true), a.company && a.company !== displayName(a) ? a.company : a.name ? a.email : ""].filter(Boolean).join(" · ")}
          </span>
        </span>
        <PlanPill plan={a.plan} />
        <ChevronRight className="admin-page__chevron" size={14} strokeWidth={2.4} aria-hidden />
      </button>
    </li>
  );
}

function AccountsList({ accounts, onOpen }: { accounts: AdminAccount[]; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const q = normalize(query.trim());
  const filtered = q
    ? accounts.filter((a) => normalize([a.name, a.company, a.email, PLAN_NAME[a.plan], statusLabel(a)].join(" ")).includes(q))
    : accounts;
  const real = filtered.filter((a) => !a.test);
  const tests = filtered.filter((a) => a.test);
  return (
    <>
      <div className="admin-page__search-row">
        <label className="admin-page__search">
          <Search className="admin-page__search-icon" size={16} strokeWidth={2.4} aria-hidden />
          <input
            ref={inputRef}
            type="search"
            className="admin-page__search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              if (!query.trim()) setFocused(false);
            }}
            placeholder="Nom, entreprise, e-mail"
            aria-label="Rechercher un compte"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          {query ? (
            <button type="button" className="admin-page__search-clear" aria-label="Effacer la recherche" onPointerDown={(e) => e.preventDefault()} onClick={() => setQuery("")}>
              <X size={10} strokeWidth={3.2} aria-hidden />
            </button>
          ) : null}
        </label>
        {focused ? (
          <button
            type="button"
            className="admin-page__search-cancel"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              setQuery("");
              setFocused(false);
              inputRef.current?.blur();
            }}
          >
            Annuler
          </button>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <p className="admin-page__empty">{q ? "Aucun compte ne correspond à « " + query.trim() + " »." : "Aucun compte pour l’instant."}</p>
      ) : null}

      {real.length ? (
        <section className="admin-page__section">
          <h2 className="admin-page__group-title">{real.length > 1 ? real.length + " comptes" : "1 compte"}</h2>
          <ul className="admin-page__list">
            {real.map((a) => (
              <AccountRow key={a.id} a={a} onOpen={() => onOpen(a.id)} />
            ))}
          </ul>
        </section>
      ) : null}
      {tests.length ? (
        <section className="admin-page__section">
          <h2 className="admin-page__group-title">{"Comptes de test · " + tests.length}</h2>
          <ul className="admin-page__list">
            {tests.map((a) => (
              <AccountRow key={a.id} a={a} onOpen={() => onOpen(a.id)} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/* ─── Intro ─── */

function tally(values: Array<string | null>, options: readonly string[]) {
  const counts = new Map<string, number>(options.map((o) => [o, 0]));
  for (const v of values) if (v) counts.set(v, (counts.get(v) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || options.indexOf(a[0]) - options.indexOf(b[0]));
}

function Question({ title, rows, respondents, footer }: { title: string; rows: Array<[string, number]>; respondents: number; footer?: string }) {
  return (
    <Card
      title={title}
      footer={(respondents > 1 ? respondents + " réponses" : respondents + " réponse") + (footer ? " · " + footer : "")}
    >
      {respondents === 0 ? (
        <p className="admin-page__card-empty">Pas encore de réponse.</p>
      ) : (
        rows.map(([label, n]) => (
          <div key={label} className="admin-page__answer">
            <div className="admin-page__answer-head">
              <span className="admin-page__answer-label">{label}</span>
              <span className="admin-page__answer-value">
                {pct(n, respondents)} <span className="admin-page__answer-count">({n})</span>
              </span>
            </div>
            <span className="admin-page__answer-track" aria-hidden>
              <span className="admin-page__answer-fill" style={{ width: (respondents ? (n / respondents) * 100 : 0) + "%" }} />
            </span>
          </div>
        ))
      )}
    </Card>
  );
}

function IntroStats({ accounts }: { accounts: AdminAccount[] }) {
  const metiers = accounts.map((a) => a.intro.metier).filter(Boolean) as string[];
  const answered = accounts.filter((a) => a.intro.taille || a.intro.source || a.intro.pertes.length);
  const pertesBase = answered.filter((a) => a.intro.pertes.length);
  const pertes = new Map<string, number>(TIME_LOSS_OPTIONS.map((o) => [o, 0]));
  for (const a of pertesBase) for (const p of new Set(a.intro.pertes)) pertes.set(p, (pertes.get(p) || 0) + 1);
  return (
    <>
      <p className="admin-page__lead">
        {answered.length} {answered.length > 1 ? "comptes ont" : "compte a"} répondu aux questions de l’intro, sur {accounts.length}. Les
        pourcentages portent sur ceux qui ont répondu.
      </p>
      <Question title="Quel est ton métier ?" rows={tally(metiers, METIER_OPTIONS).filter(([, n]) => n > 0)} respondents={metiers.length} />
      <Question
        title="Combien de personnes dans ton entreprise ?"
        rows={tally(answered.map((a) => a.intro.taille), TEAM_SIZE_OPTIONS)}
        respondents={answered.filter((a) => a.intro.taille).length}
      />
      <Question
        title="Qu’est-ce qui te fait perdre le plus de temps ?"
        rows={[...pertes.entries()].sort((a, b) => b[1] - a[1])}
        respondents={pertesBase.length}
        footer="plusieurs choix possibles, le total dépasse 100 %"
      />
      <Question
        title="Comment as-tu connu Akno ?"
        rows={tally(answered.map((a) => a.intro.source), SOURCE_OPTIONS)}
        respondents={answered.filter((a) => a.intro.source).length}
      />
    </>
  );
}

/* ─── Fiche d'un compte ─── */

type SheetState = { title: string; message: string; actions: IosSheetAction[] } | null;

function AccountFiche({
  a,
  busyPlan,
  onPick,
}: {
  a: AdminAccount;
  busyPlan: AdminPlan | null;
  onPick: (plan: AdminPlan) => void;
}) {
  const s = a.stripe;
  const interval = s?.interval === "year" ? "year" : "month";
  const stripeUrl = a.stripeCustomerId
    ? "https://dashboard.stripe.com/" + (s && !s.livemode ? "test/" : "") + "customers/" + a.stripeCustomerId
    : "";
  return (
    <>
      <div className="admin-page__fiche-head">
        <span className="admin-page__avatar admin-page__avatar--large" aria-hidden>
          {initials(a)}
        </span>
        <h1 className="admin-page__fiche-name">{displayName(a)}</h1>
        {a.company && a.company !== displayName(a) ? <p className="admin-page__fiche-sub">{a.company}</p> : null}
        <p className="admin-page__fiche-sub">{a.email}</p>
      </div>

      <Card
        title="Forfait"
        footer={
          s
            ? "Abonnement Stripe : le changement modifie l’abonnement chez Stripe. Sans prorata, le nouveau prix s’applique au prochain renouvellement."
            : "Pas d’abonnement Stripe : rien n’est facturé. Standard ou Pro sont offerts dans l’app."
        }
      >
        {PLANS.map((p) => {
          const current = a.plan === p;
          const busy = busyPlan === p;
          return (
            <button
              key={p}
              type="button"
              className="admin-page__row admin-page__row--pressable"
              disabled={busyPlan !== null}
              aria-pressed={current}
              onClick={() => onPick(p)}
            >
              <span className="admin-page__row-label">
                {PLAN_NAME[p]}
                <span className="admin-page__row-sub">
                  {current && s && p !== "lite" ? euros(s.amount, s.currency) + (interval === "year" ? " / an" : " / mois") : PLAN_PRICE[p][interval]}
                  {current && a.planSource === "offert" ? " · offert" : ""}
                </span>
              </span>
              {busy ? (
                <span className="admin-page__spinner" aria-label="Changement en cours" />
              ) : current ? (
                <Check className="admin-page__check" size={20} strokeWidth={2.6} aria-label="Forfait actuel" />
              ) : null}
            </button>
          );
        })}
      </Card>

      <Card
        title="Abonnement Stripe"
        footer={
          a.mismatch
            ? "La copie en base (" + (a.db.plan || "aucun forfait") + ", " + (a.db.status || "sans statut") + ") diffère de Stripe. Stripe fait foi ; elle se recale au prochain changement ou webhook."
            : undefined
        }
      >
        {s ? (
          <>
            <InfoRow label="Statut" value={STRIPE_STATUS_FR[s.status] || s.status} />
            <InfoRow label="Forfait Stripe" value={s.plan ? PLAN_NAME[s.plan] : "Prix inconnu"} />
            <InfoRow label="Période" value={s.interval === "year" ? "Annuelle" : "Mensuelle"} />
            <InfoRow label="Montant" value={euros(s.amount, s.currency) + (s.interval === "year" ? " / an" : " / mois")} />
            {s.status === "trialing" ? <InfoRow label="Fin de l’essai" value={dateFr(s.trialEnd)} /> : null}
            {s.cancelAtPeriodEnd ? (
              <InfoRow label="Fin de l’abonnement" value={dateFr(s.cancelAt || s.currentPeriodEnd)} />
            ) : s.status !== "trialing" ? (
              <InfoRow label="Renouvellement" value={dateFr(s.currentPeriodEnd)} />
            ) : null}
            <InfoRow label="Résiliation prévue" value={s.cancelAtPeriodEnd ? "Oui" : "Non"} />
            <InfoRow label="Abonné depuis" value={dateFr(s.created)} />
            <InfoRow label="Client Stripe" value={s.customer} mono />
          </>
        ) : (
          <>
            <InfoRow label="Statut" value="Aucun abonnement Stripe" />
            {a.ended.length ? <InfoRow label="Dernier abonnement" value={"Résilié le " + dateFr(a.ended[0].canceledAt)} /> : null}
            {a.stripeCustomerId ? <InfoRow label="Client Stripe" value={a.stripeCustomerId} mono /> : null}
          </>
        )}
      </Card>

      <Card title="Réponses à l’intro">
        <InfoRow label="Métier" value={a.intro.metier || "—"} />
        <InfoRow label="Taille" value={a.intro.taille || "—"} />
        <InfoRow label="Perd du temps sur" value={a.intro.pertes.length ? a.intro.pertes.join(", ") : "—"} />
        <InfoRow label="A connu Akno par" value={a.intro.source || "—"} />
      </Card>

      <Card title="Compte">
        <InfoRow label="Créé le" value={dateFr(a.createdAt)} />
        <InfoRow label="Dernière connexion" value={dateFr(a.lastSignInAt)} />
        <InfoRow label="Inscription terminée" value={a.onboardingDone ? "Oui" : "Non"} />
        {a.test ? <InfoRow label="Compte de test" value="Oui" /> : null}
      </Card>

      {stripeUrl ? (
        <div className="admin-page__actions">
          <PrimaryButton variant="soft" onClick={() => window.open(stripeUrl, "_blank", "noopener")}>
            Ouvrir dans Stripe
          </PrimaryButton>
        </div>
      ) : null}
    </>
  );
}

/* ─── Page ─── */

export function AdminPage() {
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [data, setData] = useState<AdminOverview | null>(null);
  const [tab, setTab] = useState<Tab>("apercu");
  const [showTests, setShowTests] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [busyPlan, setBusyPlan] = useState<AdminPlan | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [ficheCollapsed, setFicheCollapsed] = useState(false);

  const load = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      setState("signedout");
      return;
    }
    const r = await loadAdminOverview();
    if (r.ok) {
      setData(r.data);
      setState("ready");
      return;
    }
    if (r.status === 401) setState("signedout");
    else if (r.status === 403) setState("denied");
    else {
      setError(r.error);
      setState((s) => (s === "ready" ? s : "error"));
      if (data) showToast(r.error, "error");
    }
  }, [data]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const all = data?.accounts || [];
  const testCount = all.filter((a) => a.test).length;
  const visible = useMemo(
    () =>
      (showTests ? all : all.filter((a) => !a.test)).slice().sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))),
    [all, showTests],
  );
  const opened = openId ? all.find((a) => a.id === openId) || null : null;

  const closeFiche = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setOpenId(null);
      return;
    }
    setLeaving(true);
    window.setTimeout(() => {
      setOpenId(null);
      setLeaving(false);
      setFicheCollapsed(false);
    }, 260);
  };

  const applyPlan = async (a: AdminAccount, plan: AdminPlan, when: "period_end" | "now" = "period_end") => {
    setSheet(null);
    setBusyPlan(plan);
    const r = await setAdminPlan(a.id, plan, when);
    if (!r.ok) {
      setBusyPlan(null);
      showToast(r.error, "error");
      return;
    }
    await load();
    setBusyPlan(null);
    const done = r.data.done;
    showToast(
      r.data.warning ||
        (done === "stripe_cancel_at_period_end"
          ? "Résiliation programmée chez Stripe"
          : done === "stripe_canceled_now"
            ? "Abonnement Stripe résilié, compte en Lite"
            : done === "override_set"
              ? PLAN_NAME[plan] + " offert, sans facturation"
              : done === "override_cleared"
                ? "Compte repassé en Lite"
                : "Abonnement Stripe passé en " + PLAN_NAME[plan]),
    );
  };

  const pickPlan = (a: AdminAccount, plan: AdminPlan) => {
    const s = a.stripe;
    const name = displayName(a);
    if (s) {
      const end = dateFr(s.currentPeriodEnd);
      if (plan === "lite") {
        if (a.plan === "lite") return;
        setSheet({
          title: "Passer " + name + " en Lite ?",
          message: s.cancelAtPeriodEnd
            ? "La résiliation est déjà prévue le " + end + ". Tu peux résilier tout de suite : Lite immédiatement, sans remboursement."
            : "Fin de période : il garde " + (s.plan ? PLAN_NAME[s.plan] : "son forfait") + " jusqu’au " + end + ", puis passe en Lite sans autre prélèvement. Maintenant : Lite tout de suite, sans remboursement.",
          actions: [
            ...(s.cancelAtPeriodEnd ? [] : [{ label: "Résilier à la fin de la période", onSelect: () => void applyPlan(a, "lite", "period_end") }]),
            { label: "Résilier maintenant", destructive: true, onSelect: () => void applyPlan(a, "lite", "now") },
          ],
        });
        return;
      }
      if (a.plan === plan && !s.cancelAtPeriodEnd) return;
      if (a.plan === plan && s.cancelAtPeriodEnd) {
        setSheet({
          title: "Annuler la résiliation ?",
          message: "L’abonnement Stripe continue au-delà du " + end + ", au même prix.",
          actions: [{ label: "Garder " + PLAN_NAME[plan], bold: true, onSelect: () => void applyPlan(a, plan) }],
        });
        return;
      }
      const interval = s.interval === "year" ? "year" : "month";
      setSheet({
        title: "Passer " + name + " en " + PLAN_NAME[plan] + " ?",
        message:
          "L’abonnement Stripe passe au prix " + PLAN_NAME[plan] + " (" + PLAN_PRICE[plan][interval] + "). Aucun prélèvement immédiat ni prorata : le nouveau prix s’applique " + (s.status === "trialing" ? "à la fin de l’essai, le " : "au renouvellement du ") + end + ". Le forfait change tout de suite dans l’app." + (s.cancelAtPeriodEnd ? " La résiliation prévue est annulée." : ""),
        actions: [{ label: "Passer en " + PLAN_NAME[plan], bold: true, onSelect: () => void applyPlan(a, plan) }],
      });
      return;
    }
    if (a.plan === plan) return;
    if (plan === "lite") {
      setSheet({
        title: "Repasser " + name + " en Lite ?",
        message: "Le forfait offert est retiré. Ce compte n’a pas d’abonnement Stripe : rien n’est facturé ni remboursé.",
        actions: [{ label: "Passer en Lite", destructive: true, onSelect: () => void applyPlan(a, "lite") }],
      });
      return;
    }
    setSheet({
      title: "Offrir " + PLAN_NAME[plan] + " à " + name + " ?",
      message: "Ce compte n’a pas d’abonnement Stripe ni de moyen de paiement : rien ne sera facturé. Il a accès à " + PLAN_NAME[plan] + " dans l’app jusqu’à ce que tu changes.",
      actions: [{ label: "Offrir " + PLAN_NAME[plan], bold: true, onSelect: () => void applyPlan(a, plan) }],
    });
  };

  const goApp = () => window.location.assign("/");

  if (state !== "ready" || !data) {
    return (
      <div className="admin-page">
        <div className="admin-page__scroll">
          <h1 className="admin-page__title">Admin</h1>
          {state === "loading" ? (
            <div className="admin-page__loading" role="status">
              <span className="admin-page__spinner" aria-hidden />
              <span>Lecture des comptes et de Stripe…</span>
            </div>
          ) : (
            <div className="admin-page__blocked">
              <span className="admin-page__blocked-icon" aria-hidden>
                <Lock size={26} strokeWidth={2.2} />
              </span>
              <p className="admin-page__blocked-title">
                {state === "denied" ? "Accès réservé" : state === "signedout" ? "Connecte-toi d’abord" : "Chargement impossible"}
              </p>
              <p className="admin-page__blocked-text">
                {state === "denied"
                  ? "Cette page est réservée au compte administrateur d’Akno."
                  : state === "signedout"
                    ? "Ouvre l’app et connecte-toi avec le compte administrateur, puis reviens ici."
                    : error}
              </p>
              <div className="admin-page__actions">
                {state === "error" ? (
                  <PrimaryButton onClick={() => { setState("loading"); void load(); }}>Réessayer</PrimaryButton>
                ) : (
                  <PrimaryButton onClick={goApp}>{state === "signedout" ? "Ouvrir l’app" : "Retour à l’app"}</PrimaryButton>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <header className={"admin-page__nav" + (collapsed ? " admin-page__nav--collapsed" : "")}>
        <button type="button" className="admin-page__glass admin-page__glass--left" aria-label="Retour à l’app" onClick={goApp}>
          <ChevronLeft size={22} strokeWidth={2.4} aria-hidden />
        </button>
        <span className="admin-page__nav-title" aria-hidden={!collapsed}>
          Admin
        </span>
        <button
          type="button"
          className={"admin-page__glass admin-page__glass--right" + (refreshing ? " admin-page__glass--spinning" : "")}
          aria-label="Actualiser"
          disabled={refreshing}
          onClick={() => void refresh()}
        >
          <RefreshCw size={19} strokeWidth={2.3} aria-hidden />
        </button>
      </header>

      <div className="admin-page__scroll admin-page__scroll--nav" onScroll={(e) => setCollapsed(e.currentTarget.scrollTop > 34)}>
        <h1 className="admin-page__title">Admin</h1>
        <p className="admin-page__subtitle">
          {data.stripe.ok ? "Stripe " + (data.stripe.mode === "live" ? "en direct" : "en mode test") : "Stripe injoignable"} · mis à jour à {timeFr(data.stripe.fetchedAt)}
        </p>
        <Segmented value={tab} onChange={setTab} />

        <Card footer={testCount ? (testCount > 1 ? testCount + " comptes" : "1 compte") + " avec « test » ou « demo » dans l’e-mail. " + (showTests ? (testCount > 1 ? "Ils sont comptés" : "Il est compté") + " dans les chiffres." : (testCount > 1 ? "Ils sont exclus" : "Il est exclu") + " des chiffres.") : "Aucun compte de test."}>
          <div className="admin-page__row">
            <span className="admin-page__row-label">Inclure les comptes de test</span>
            <Switch on={showTests} onChange={setShowTests} label="Inclure les comptes de test" />
          </div>
        </Card>

        {tab === "apercu" ? <Overview accounts={visible} overview={data} excludedTests={showTests ? 0 : testCount} /> : null}
        {tab === "comptes" ? <AccountsList accounts={visible} onOpen={setOpenId} /> : null}
        {tab === "intro" ? <IntroStats accounts={visible} /> : null}
      </div>

      {opened ? (
        <div className={"admin-page__fiche" + (leaving ? " admin-page__fiche--leaving" : "")} role="dialog" aria-label={displayName(opened)}>
          <header className={"admin-page__nav" + (ficheCollapsed ? " admin-page__nav--collapsed" : "")}>
            <button type="button" className="admin-page__glass admin-page__glass--left" aria-label="Retour aux comptes" onClick={closeFiche}>
              <ChevronLeft size={22} strokeWidth={2.4} aria-hidden />
            </button>
            <span className="admin-page__nav-title" aria-hidden={!ficheCollapsed}>
              {displayName(opened)}
            </span>
          </header>
          <div className="admin-page__scroll admin-page__scroll--nav" onScroll={(e) => setFicheCollapsed(e.currentTarget.scrollTop > 90)}>
            <AccountFiche a={opened} busyPlan={busyPlan} onPick={(p) => pickPlan(opened, p)} />
          </div>
        </div>
      ) : null}

      <IosActionSheet open={!!sheet} title={sheet?.title} message={sheet?.message} actions={sheet?.actions || []} onCancel={() => setSheet(null)} />
    </div>
  );
}

export default AdminPage;
