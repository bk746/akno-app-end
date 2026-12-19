/* AD-51 · Écran « Abonnement » : forfait réel (lu côté serveur), statut, usage du mois, passage Lite → Standard / Pro
   et portail Stripe pour les abonnés. Remplace le simple lien vers le portail qui échouait en silence et
   l'ancien renvoi vers l'onboarding. */
import { useCallback, useEffect, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { api, reloadAccount, useAccountState, type AccountStatus, type AknoPlan, type BillingStatut } from "../../lib/accountApi";
import { PLAN_ANNUAL_PRICING, PLAN_LIMITS, type PlanPeriode } from "../../onboarding/plans";
import { supabase } from "../../lib/supabase";
import { PushPage } from "../StablePushPage";
import "../TabBar/AccountPage.css";
import "./AbonnementPlans.css";
import { fmtDate, numberFormatter } from "../../lib/intlCache";
import { isNative } from "../../lib/native";
import { IAP_DISCLOSURE, IAP_ELSEWHERE_TEXT, iapAvailable, manageIap, purchaseIap, restoreIap, useIapPrices, type IapPrices } from "../../lib/iap";
import { openLegalDoc } from "../../onboarding/Welcome";

export const PLAN_NAME: Record<AknoPlan, string> = { lite: "Lite", standard: "Standard", pro: "Pro" };

const STATUT_LABEL: Record<BillingStatut, string> = {
  gratuit: "Gratuit",
  actif: "Actif",
  impaye: "Paiement en échec",
  resiliation: "Résiliation programmée",
  annule: "Annulé",
};

const euro = (n: number) =>
  `${numberFormatter("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n).replace(/\u202f/g, " ")} €`;

export function priceLabel(plan: "standard" | "pro", periode: PlanPeriode): string {
  if (periode === "annuel") {
    const a = PLAN_ANNUAL_PRICING[plan];
    if (a) return `${euro(a.yearlyTotalHt)} HT / an`;
  }
  return plan === "standard" ? "89 € HT / mois" : "149 € HT / mois";
}

/** « 4 / 10 » ou « 4 · illimités ». */
export function usageLabel(used: number, limit: number | null, unit = ""): string {
  const u = unit ? ` ${unit}` : "";
  return limit == null || limit <= 0 ? `${used}${u} · illimité` : `${used} / ${limit}${u}`;
}

function shortDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : fmtDate(d, "fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });
}

function InfoRow({ label, detail }: { label: string; detail: string }) {
  return (
    <div className="account-page__row" style={{ cursor: "default" }}>
      <span className="account-page__row-label">{label}</span>
      <span className="account-page__row-detail">{detail}</span>
    </div>
  );
}

function ActionRow({ label, detail, onClick, disabled }: { label: string; detail?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="account-page__row" onClick={onClick} disabled={disabled}>
      <span className="account-page__row-label" style={{ color: "#007aff" }}>{label}</span>
      {detail ? <span className="account-page__row-detail">{detail}</span> : null}
      <ChevronRight className="account-page__chevron" size={14} strokeWidth={2.4} aria-hidden />
    </button>
  );
}

/** Ouvre le paiement Stripe d'un forfait (aucun essai gratuit). */
export async function startCheckout(plan: "standard" | "pro", periode: PlanPeriode): Promise<{ url?: string; error?: string; portal?: boolean }> {
  // App Store 3.1.1 · jamais de paiement Stripe depuis l'app native.
  if (isNative()) return { error: "Paiement indisponible dans l'app." };
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return { error: "Session expirée. Reconnecte-toi." };
  try {
    const res = await fetch("/api/stripe-checkout", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ plan, periode }),
    });
    const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string; portal?: boolean };
    if (res.ok && body.url) return { url: body.url };
    return { error: body.error || "Impossible d'ouvrir le paiement. Réessaie.", portal: body.portal === true };
  } catch {
    return { error: "Connexion impossible. Vérifie ton réseau." };
  }
}

/** AD-57 · Cartes d'offres : mêmes tarifs et limites que l'onboarding (plans.ts), rien d'inventé. */
const PLAN_CARDS: { id: AknoPlan; features: string[] }[] = [
  {
    id: "lite",
    features: [
      "Toute l'app sauf la réceptionniste IA",
      "Devis et factures illimités",
      `${PLAN_LIMITS.lite.envoisParMois} envois par mois depuis l'app`,
      `${PLAN_LIMITS.lite.chantiersActifs} chantier actif`,
    ],
  },
  {
    id: "standard",
    features: [
      "Réceptionniste IA · 300 min",
      "Envois illimités",
      "SMS et relances automatiques",
      "Chantiers illimités",
    ],
  },
  {
    id: "pro",
    features: [
      "Tout Standard",
      "Réceptionniste IA · 1 000 min",
      "Site vitrine inclus",
      "Fiche Google Business incluse",
      "Données analytiques du site web",
    ],
  },
];

export function planPrice(plan: AknoPlan, annuel: boolean): { amount: string; suffix: string; note: string } {
  if (plan === "lite") return { amount: "0 €", suffix: "/ mois", note: "Gratuit, sans carte bancaire" };
  const monthly = plan === "standard" ? 89 : 149;
  const a = PLAN_ANNUAL_PRICING[plan];
  if (annuel && a) {
    return { amount: euro(a.monthlyEquivalentHt), suffix: "HT / mois", note: `Soit ${euro(a.yearlyTotalHt)} HT facturés par an` };
  }
  return { amount: euro(monthly), suffix: "HT / mois", note: "Facturé chaque mois, sans engagement" };
}

/* AD-58 · dernier compte valide gardé en mémoire : la page n'est JAMAIS remplacée par « Chargement… » ni par une
   erreur quand un rafraîchissement tourne ou échoue en arrière-plan (c'est ce qui faisait « se relancer » la page). */
let lastGoodAccount: AccountStatus | null = null;

export function AbonnementScreen() {
  const { a: liveAccount, state, error: loadError, retry } = useAccountState();
  if (liveAccount) lastGoodAccount = liveAccount;
  const a = liveAccount ?? lastGoodAccount;
  const [annuel, setAnnuel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Rafraîchissement silencieux, APRÈS la fin de la transition (500 ms) : pas de re-rendu en plein glissement.
  useEffect(() => {
    const t = window.setTimeout(() => void reloadAccount(), 700);
    return () => window.clearTimeout(t);
  }, []);

  const openPortal = useCallback(async () => {
    // App Store 3.1.1 · jamais de portail Stripe depuis l'app native.
    if (isNative()) return;
    setErr(null);
    setBusy(true);
    const r = await api("/api/account", { action: "billing_portal" });
    setBusy(false);
    if (r.ok && typeof r.url === "string") {
      window.location.href = r.url;
      return;
    }
    setErr(r.error || "Le portail d'abonnement est indisponible. Réessaie dans quelques minutes.");
  }, []);

  const choose = useCallback(
    async (plan: "standard" | "pro") => {
      setErr(null);
      setBusy(true);
      const r = await startCheckout(plan, annuel ? "annuel" : "mensuel");
      if (r.url) {
        window.location.href = r.url;
        return;
      }
      setBusy(false);
      if (r.portal) {
        await openPortal();
        return;
      }
      setErr(r.error || "Impossible d'ouvrir le paiement.");
    },
    [annuel, openPortal],
  );

  if (state === "loading" && !a) {
    return <div className="abo-page"><p className="account-page__footnote" role="status">Chargement de ton abonnement…</p></div>;
  }
  if (!a) {
    return (
      <div className="abo-page account-page__group">
        <p className="account-page__footnote" role="alert" style={{ color: "#ff3b30" }}>
          {loadError || "Abonnement indisponible pour le moment."}
        </p>
        <section className="account-page__card" style={{ marginTop: 12 }}>
          <ActionRow label="Réessayer" onClick={() => void retry()} />
        </section>
      </div>
    );
  }
  // App Store · app iPhone avec l'achat Apple intégré : forfaits, prix App Store et paiement Apple (comme Grok).
  // Ancienne version de l'app (sans module d'achat) : forfait actuel et usage seulement, sans prix ni bouton.
  if (isNative()) return iapAvailable() ? <AbonnementAppleScreen a={a} /> : <AbonnementNativeContent a={a} />;
  // Web · abonnement souscrit dans l'app iPhone : géré par Apple, pas de portail Stripe ni de second abonnement.
  if (a.billing?.provider === "apple" && (a.billing.plan ?? "lite") !== "lite") return <AbonnementNativeContent a={a} note={IAP_ELSEWHERE_TEXT} />;
  return <AbonnementContent a={a} annuel={annuel} setAnnuel={setAnnuel} busy={busy} err={err} onChoose={choose} onPortal={openPortal} />;
}

export function AbonnementNativeContent({ a, note, embedded }: { a: AccountStatus; note?: string; embedded?: boolean }) {
  const b = a.billing;
  const u = a.usage;
  const plan = b?.plan ?? a.entitlements.aknoPlan ?? "lite";
  const statut = b?.statut ?? (plan === "lite" ? "gratuit" : "actif");
  const lite = plan === "lite";
  const end = shortDate(b?.period_end ?? null);
  const groups = (
    <>
      <div className="account-page__group">
        <section className="account-page__card" aria-label="Forfait">
          <InfoRow label="Forfait" detail={PLAN_NAME[plan]} />
          <InfoRow label="Statut" detail={STATUT_LABEL[statut]} />
          {!lite && end ? <InfoRow label={statut === "resiliation" ? "Fin de l'abonnement" : "Prochaine échéance"} detail={end} /> : null}
        </section>
        {statut === "impaye" ? (
          <p className="account-page__footnote" role="alert" style={{ color: "#ff3b30" }}>
            Ton dernier paiement a échoué.
          </p>
        ) : null}
        {note ? <p className="account-page__footnote">{note}</p> : null}
      </div>

      <div className="account-page__group">
        <section className="account-page__card" aria-label="Ce mois-ci">
          <InfoRow label="Envois" detail={usageLabel(u?.envois ?? 0, b?.limits?.envois ?? (lite ? PLAN_LIMITS.lite.envoisParMois : null))} />
          <InfoRow label="Chantiers actifs" detail={usageLabel(u?.chantiers_actifs ?? 0, b?.limits?.chantiers_actifs ?? (lite ? PLAN_LIMITS.lite.chantiersActifs : null))} />
          {lite ? (
            <InfoRow label="Réceptionniste IA" detail="Non incluse" />
          ) : (
            <InfoRow label="Minutes de réceptionniste" detail={String(u?.voice_minutes ?? 0) + " / " + String(b?.limits?.voice_minutes ?? a.entitlements.quotas.voice_minutes) + " min"} />
          )}
        </section>
        <p className="account-page__footnote">Compteurs du mois en cours, remis à zéro le 1er.</p>
      </div>
    </>
  );
  // App Store · intégré à l'écran d'achat Apple : mêmes blocs, sans second conteneur de page.
  if (embedded) return groups;
  return (
    <div className="abo-page" style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      {groups}
    </div>
  );
}

/** App Store · prix d'une carte depuis StoreKit (jamais écrit en dur dans l'app iPhone). */
function storePrice(plan: AknoPlan, prices: IapPrices | null | undefined): { amount: string; suffix: string; note: string } {
  if (plan === "lite") return planPrice("lite", false);
  // Sur iPhone (paiement Apple), uniquement des abonnements mensuels.
  const amount = prices?.[plan]?.mensuel;
  return {
    amount: amount ?? (prices === undefined ? "…" : "—"),
    suffix: "/ mois",
    note: amount
      ? "Renouvelé chaque mois, sans engagement"
      : prices === undefined ? "Chargement des prix App Store…" : "Prix App Store indisponibles pour le moment",
  };
}

function AbonnementAppleScreen({ a }: { a: AccountStatus }) {
  const prices = useIapPrices();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const buy = useCallback(async (plan: "standard" | "pro") => {
    setErr(null);
    setInfo(null);
    setBusy(true);
    const r = await purchaseIap(plan, "mensuel");
    setBusy(false);
    if (!r.ok && !r.cancelled) setErr(r.error || "L'achat n'a pas pu aboutir. Réessaie.");
  }, []);

  const restore = useCallback(async () => {
    setErr(null);
    setInfo(null);
    setBusy(true);
    const r = await restoreIap();
    setBusy(false);
    if (!r.ok) {
      if (!r.cancelled) setErr(r.error || "Restauration impossible. Réessaie.");
      return;
    }
    setInfo(r.restored ? "Achats restaurés." : "Aucun abonnement App Store à restaurer.");
  }, []);

  return <AbonnementAppleContent a={a} prices={prices} busy={busy} err={err} info={info} onBuy={buy} onRestore={restore} onManage={() => void manageIap()} />;
}

/** App Store · écran Abonnement de l'app iPhone : mêmes cartes et styles que le web, prix StoreKit, achat Apple,
    « Restaurer les achats », mentions d'abonnement et liens légaux. Abonnement web (Stripe) : forfait seulement. */
export function AbonnementAppleContent({
  a,
  prices,
  busy,
  err,
  info,
  onBuy,
  onRestore,
  onManage,
}: {
  a: AccountStatus;
  prices: IapPrices | null | undefined;
  busy: boolean;
  err: string | null;
  info: string | null;
  onBuy: (p: "standard" | "pro") => void;
  onRestore: () => void;
  onManage: () => void;
}) {
  const b = a.billing;
  const plan = b?.plan ?? a.entitlements.aknoPlan ?? "lite";
  const lite = plan === "lite";
  // Abonnement web (Stripe) ou forfait offert : aucun achat Apple proposé (pas de double facturation).
  if (!lite && (b?.provider === "stripe" || a.entitlements.override)) {
    return <AbonnementNativeContent a={a} note={b?.provider === "stripe" ? IAP_ELSEWHERE_TEXT : undefined} />;
  }
  return (
    <div className="abo-page" style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      <AbonnementNativeContent a={a} embedded />

      <div className="account-page__group">
        <div className="abo-plans">
          {PLAN_CARDS.map((card) => {
            const current = card.id === plan;
            const highlight = current || (lite && card.id === "standard");
            const target = card.id;
            const pr = storePrice(card.id, prices);
            let cta: { label: string; onClick?: () => void; kind: "primary" | "secondary" | "none" };
            if (current) {
              cta = lite ? { label: "Forfait actuel", kind: "none" } : { label: "Gérer mon abonnement", onClick: onManage, kind: "secondary" };
            } else if (target === "lite") {
              cta = { label: "Inclus gratuitement", kind: "none" };
            } else {
              cta = {
                label: busy ? "Ouverture…" : `Passer en ${PLAN_NAME[target]}`,
                onClick: prices?.[target]?.mensuel ? () => onBuy(target) : undefined,
                kind: lite ? "primary" : "secondary",
              };
            }
            return (
              <section
                key={card.id}
                className={`abo-plan${highlight ? " abo-plan--highlight" : ""}`}
                aria-label={`Forfait ${PLAN_NAME[card.id]}`}
              >
                <div className="abo-plan__head">
                  <h3 className="abo-plan__name">{PLAN_NAME[card.id]}</h3>
                  {current ? (
                    <span className="abo-plan__badge abo-plan__badge--current">Forfait actuel</span>
                  ) : lite && card.id === "standard" ? (
                    <span className="abo-plan__badge">Populaire</span>
                  ) : null}
                </div>
                <p className="abo-plan__price">
                  <span className="abo-plan__amount">{pr.amount}</span>
                  <span className="abo-plan__suffix">{pr.suffix}</span>
                </p>
                <p className="abo-plan__billing">{pr.note}</p>
                <ul className="abo-plan__features">
                  {card.features.map((f) => (
                    <li key={f} className="abo-plan__feature">
                      <Check className="abo-plan__check" size={16} strokeWidth={2.6} aria-hidden />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                {cta.kind === "none" ? (
                  <div className="abo-plan__cta abo-plan__cta--static" aria-disabled="true">{cta.label}</div>
                ) : (
                  <button
                    type="button"
                    className={`abo-plan__cta abo-plan__cta--${cta.kind}`}
                    onClick={cta.onClick}
                    disabled={busy || !cta.onClick}
                  >
                    {cta.label}
                  </button>
                )}
              </section>
            );
          })}
        </div>
        <p className="account-page__footnote">{IAP_DISCLOSURE}</p>
      </div>

      <div className="account-page__group">
        <section className="account-page__card" aria-label="App Store">
          <ActionRow label="Restaurer les achats" onClick={onRestore} disabled={busy} />
          <ActionRow label="Conditions d'utilisation" onClick={() => openLegalDoc("/cgv")} />
          <ActionRow label="Politique de confidentialité" onClick={() => openLegalDoc("/confidentialite")} />
        </section>
        {info ? <p className="account-page__footnote" role="status">{info}</p> : null}
        {err ? (
          <p className="account-page__footnote" role="alert" style={{ color: "#ff3b30" }}>
            {err}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function AbonnementContent({
  a,
  annuel,
  setAnnuel,
  busy,
  err,
  onChoose,
  onPortal,
}: {
  a: AccountStatus;
  annuel: boolean;
  setAnnuel: (v: boolean) => void;
  busy: boolean;
  err: string | null;
  onChoose: (p: "standard" | "pro") => void;
  onPortal: () => void;
}) {
  const b = a.billing;
  const u = a.usage;
  const plan = b?.plan ?? a.entitlements.aknoPlan ?? "lite";
  const statut = b?.statut ?? (plan === "lite" ? "gratuit" : "actif");
  const lite = plan === "lite";
  const end = shortDate(b?.period_end ?? null);
  return (
    <div className="abo-page" style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      <div className="account-page__group">
        <section className="account-page__card" aria-label="Forfait">
          <InfoRow label="Forfait" detail={PLAN_NAME[plan]} />
          <InfoRow label="Statut" detail={STATUT_LABEL[statut]} />
          {!lite && end ? <InfoRow label={statut === "resiliation" ? "Fin de l'abonnement" : "Prochaine échéance"} detail={end} /> : null}
        </section>
        {statut === "impaye" ? (
          <p className="account-page__footnote" role="alert" style={{ color: "#ff3b30" }}>
            Ton dernier paiement a échoué. Mets à jour ta carte pour garder ton forfait.
          </p>
        ) : null}
      </div>

      <div className="account-page__group">
        <section className="account-page__card" aria-label="Ce mois-ci">
          <InfoRow label="Envois" detail={usageLabel(u?.envois ?? 0, b?.limits?.envois ?? (lite ? PLAN_LIMITS.lite.envoisParMois : null))} />
          <InfoRow label="Chantiers actifs" detail={usageLabel(u?.chantiers_actifs ?? 0, b?.limits?.chantiers_actifs ?? (lite ? PLAN_LIMITS.lite.chantiersActifs : null))} />
          {lite ? (
            <InfoRow label="Réceptionniste IA" detail="Non incluse" />
          ) : (
            <InfoRow label="Minutes de réceptionniste" detail={`${u?.voice_minutes ?? 0} / ${b?.limits?.voice_minutes ?? a.entitlements.quotas.voice_minutes} min`} />
          )}
        </section>
        <p className="account-page__footnote">Compteurs du mois en cours, remis à zéro le 1er.</p>
      </div>

      <div className="account-page__group">
        {/* AD-57 · sélecteur segmenté iOS (remplace l'interrupteur sans style qui s'affichait en rectangle noir). */}
        <div className="abo-segmented" role="radiogroup" aria-label="Période de paiement">
          <button
            type="button"
            role="radio"
            aria-checked={!annuel}
            className={`abo-segmented__item${!annuel ? " abo-segmented__item--on" : ""}`}
            onClick={() => setAnnuel(false)}
            disabled={busy}
          >
            Mensuel
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={annuel}
            className={`abo-segmented__item${annuel ? " abo-segmented__item--on" : ""}`}
            onClick={() => setAnnuel(true)}
            disabled={busy}
          >
            Annuel <span className="abo-segmented__save">−20 %</span>
          </button>
        </div>

        <div className="abo-plans">
          {PLAN_CARDS.map((card) => {
            const current = card.id === plan;
            const highlight = current || (lite && card.id === "standard");
            const pr = planPrice(card.id, annuel);
            let cta: { label: string; onClick?: () => void; kind: "primary" | "secondary" | "none" };
            if (current) {
              cta = lite
                ? { label: "Forfait actuel", kind: "none" }
                : { label: busy ? "Ouverture…" : "Gérer mon abonnement", onClick: onPortal, kind: "secondary" };
            } else if (card.id === "lite") {
              cta = { label: "Inclus gratuitement", kind: "none" };
            } else if (lite) {
              const target = card.id;
              cta = { label: busy ? "Ouverture…" : `Passer en ${PLAN_NAME[target]}`, onClick: () => onChoose(target), kind: "primary" };
            } else {
              cta = { label: `Passer en ${PLAN_NAME[card.id]}`, onClick: onPortal, kind: "secondary" };
            }
            return (
              <section
                key={card.id}
                className={`abo-plan${highlight ? " abo-plan--highlight" : ""}`}
                aria-label={`Forfait ${PLAN_NAME[card.id]}`}
              >
                <div className="abo-plan__head">
                  <h3 className="abo-plan__name">{PLAN_NAME[card.id]}</h3>
                  {current ? (
                    <span className="abo-plan__badge abo-plan__badge--current">Forfait actuel</span>
                  ) : lite && card.id === "standard" ? (
                    <span className="abo-plan__badge">Populaire</span>
                  ) : null}
                </div>
                <p className="abo-plan__price">
                  <span className="abo-plan__amount">{pr.amount}</span>
                  <span className="abo-plan__suffix">{pr.suffix}</span>
                </p>
                <p className="abo-plan__billing">{pr.note}</p>
                <ul className="abo-plan__features">
                  {card.features.map((f) => (
                    <li key={f} className="abo-plan__feature">
                      <Check className="abo-plan__check" size={16} strokeWidth={2.6} aria-hidden />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                {cta.kind === "none" ? (
                  <div className="abo-plan__cta abo-plan__cta--static" aria-disabled="true">{cta.label}</div>
                ) : (
                  <button
                    type="button"
                    className={`abo-plan__cta abo-plan__cta--${cta.kind}`}
                    onClick={cta.onClick}
                    disabled={busy}
                  >
                    {cta.label}
                  </button>
                )}
              </section>
            );
          })}
        </div>
        <p className="account-page__footnote">
          {lite
            ? "Sans engagement, sans essai gratuit. Prix HT, TVA en sus."
            : "Changer de forfait (Standard ↔ Pro), mettre à jour ta carte, télécharger tes factures ou résilier, sur la page sécurisée Stripe. Prix HT, TVA en sus."}
        </p>
      </div>

      {err ? (
        <p className="account-page__footnote" role="alert" style={{ color: "#ff3b30", marginTop: -16 }}>
          {err}
        </p>
      ) : null}
    </div>
  );
}

/** Monté une fois dans main.tsx : ouvre l'écran Abonnement depuis n'importe quel onglet (openAbonnement()). */
export function AbonnementHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener("akno-open-abonnement", on);
    return () => window.removeEventListener("akno-open-abonnement", on);
  }, []);
  return (
    <PushPage open={open} onClose={() => setOpen(false)} title="Abonnement">
      {open ? <AbonnementScreen /> : null}
    </PushPage>
  );
}
