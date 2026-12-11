/* AD-51 · Écran « Abonnement » : forfait réel (lu côté serveur), statut, usage du mois, passage Lite → Standard / Pro
   et portail Stripe pour les abonnés. Remplace le simple lien vers le portail qui échouait en silence et
   l'ancien renvoi vers l'onboarding. */
import { useCallback, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { api, reloadAccount, useAccountState, type AccountStatus, type AknoPlan, type BillingStatut } from "../../lib/accountApi";
import { PLAN_ANNUAL_PRICING, PLAN_LIMITS, type PlanPeriode } from "../../onboarding/plans";
import { supabase } from "../../lib/supabase";
import { SwitchRow } from "../Facturation/ReglageChamp";
import { PushPage } from "../PushPage/PushPage";
import "../TabBar/AccountPage.css";

export const PLAN_NAME: Record<AknoPlan, string> = { lite: "Lite", standard: "Standard", pro: "Pro" };

const STATUT_LABEL: Record<BillingStatut, string> = {
  gratuit: "Gratuit",
  actif: "Actif",
  impaye: "Paiement en échec",
  resiliation: "Résiliation programmée",
  annule: "Annulé",
};

const euro = (n: number) =>
  `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n).replace(/\u202f/g, " ")} €`;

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
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });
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

export function AbonnementScreen() {
  const { a, state, error: loadError, retry } = useAccountState();
  const [annuel, setAnnuel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void reloadAccount();
  }, []);

  const openPortal = useCallback(async () => {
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
    return <p className="account-page__footnote" role="status">Chargement de ton abonnement…</p>;
  }
  if (!a) {
    return (
      <div className="account-page__group">
        <p className="account-page__footnote" role="alert" style={{ color: "#ff3b30" }}>
          {loadError || "Abonnement indisponible pour le moment."}
        </p>
        <section className="account-page__card" style={{ marginTop: 12 }}>
          <ActionRow label="Réessayer" onClick={() => void retry()} />
        </section>
      </div>
    );
  }
  return <AbonnementContent a={a} annuel={annuel} setAnnuel={setAnnuel} busy={busy} err={err} onChoose={choose} onPortal={openPortal} />;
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
    <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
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

      {lite ? (
        <div className="account-page__group">
          <section className="account-page__card" aria-label="Changer de forfait">
            <SwitchRow label="Paiement annuel (−20 %)" checked={annuel} onChange={setAnnuel} disabled={busy} />
            <ActionRow label="Passer en Standard" detail={priceLabel("standard", annuel ? "annuel" : "mensuel")} onClick={() => onChoose("standard")} disabled={busy} />
            <ActionRow label="Passer en Pro" detail={priceLabel("pro", annuel ? "annuel" : "mensuel")} onClick={() => onChoose("pro")} disabled={busy} />
          </section>
          <p className="account-page__footnote">
            Standard : réceptionniste IA 300 min, envois, SMS, relances et chantiers illimités. Pro : tout Standard avec 1 000 min.
            Sans engagement, sans essai gratuit. Prix HT, TVA en sus.
          </p>
        </div>
      ) : (
        <div className="account-page__group">
          <section className="account-page__card" aria-label="Gérer">
            <ActionRow label={busy ? "Ouverture…" : "Gérer mon abonnement"} onClick={onPortal} disabled={busy} />
          </section>
          <p className="account-page__footnote">
            Changer de forfait (Standard ↔ Pro), mettre à jour ta carte, télécharger tes factures ou résilier, sur la page sécurisée Stripe.
          </p>
        </div>
      )}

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
