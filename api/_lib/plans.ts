import type { SupabaseClient } from "@supabase/supabase-js"
import { adminClient, env } from "./mail.js"

/** Offres Akno. Les prix sont indicatifs : la vérité est dans Stripe (STRIPE_PRICE_*). */
export type PlanId = "bureau" | "clients"
export type Feature =
  | "devis" | "relances_devis" | "factures" | "relances_impayes" | "conformite" | "agenda"
  | "avis" | "leads" | "rapport_mensuel" | "sms" | "reception"

export const PLAN_FEATURES: Record<PlanId, Feature[]> = {
  bureau: ["devis", "relances_devis", "factures", "relances_impayes", "conformite", "agenda", "sms"],
  clients: ["devis", "relances_devis", "factures", "relances_impayes", "conformite", "agenda", "sms", "avis", "leads", "rapport_mensuel"],
}

/** Noms affichés : « bureau » = Standard, « clients » = Pro (anciens identifiants Stripe / base conservés). */
export const PLAN_LABEL: Record<PlanId, string> = { bureau: "Standard", clients: "Pro" }

/** AD-51 · Lite (aucun abonnement payant) : toute l'app sauf réceptionniste IA, SMS et relances automatiques. */
export const LITE_FEATURES: Feature[] = ["devis", "factures", "conformite", "agenda"]

/** Quotas mensuels (0 = illimité). Standard et Pro : envois, SMS et brouillons illimités (tarifs Akno).
    Seuls restent des plafonds techniques anti-abus (sessions vocales par jour) et le plafond de minutes IA. */
export const QUOTAS = {
  lite: { devis_drafts: 100, voice_sessions_day: 0, voice_minutes: 0, sms: 0 },
  bureau: { devis_drafts: 0, voice_sessions_day: 20, voice_minutes: 0, sms: 0 },
  clients: { devis_drafts: 0, voice_sessions_day: 20, voice_minutes: 0, sms: 0 },
  reception: { voice_minutes: 100, voice_sessions_day: 120 },
} as const

/** Minutes de réceptionniste IA par mois selon le forfait Akno (Lite : aucune). */
export const VOICE_MINUTES_BY_PLAN: Record<"lite" | "standard" | "pro", number> = { lite: 0, standard: 300, pro: 1000 }

export type Entitlements = {
  billingEnabled: boolean
  access: boolean
  /** AD-51 · "lite" = aucun abonnement payant actif : forfait Lite (gratuit), accès ouvert hors réceptionniste / SMS / relances auto. */
  status: "trial" | "active" | "past_due" | "free" | "lite"
  plan: PlanId | null
  /** Forfait effectif lu en base (jamais dans user_metadata). */
  aknoPlan: AknoPlanId
  reception: boolean
  features: Feature[]
  trialEndsAt: string | null
  periodEnd: string | null
  cancelAtPeriodEnd: boolean
  hasStripeCustomer: boolean
  /** update48 · plan_override (compte offert / équipe) : l'interface ne verrouille rien. */
  override: boolean
  quotas: { devis_drafts: number; voice_sessions_day: number; voice_minutes: number; sms: number }
}

const ALL: Feature[] = [...PLAN_FEATURES.clients, "reception"]

export function billingEnabled() {
  return !!(env("STRIPE_SECRET_KEY") || "").trim()
}

type SubRow = {
  plan?: string | null; reception_option?: boolean | null; status?: string | null; trial_end?: string | null
  current_period_end?: string | null; cancel_at_period_end?: boolean | null; plan_override?: string | null
  override_reception?: boolean | null; stripe_customer_id?: string | null
}

/** Forfaits Lite / Standard / Pro (onboarding Akno). */
export type AknoPlanId = "lite" | "standard" | "pro"

/** Anciens noms Stripe / base → lite | standard | pro (valeur inconnue non vide → standard). */
export function normalizeAknoPlanField(x?: string | null): AknoPlanId | null {
  const s = String(x ?? "").trim()
  if (!s) return null
  const k = s.toLowerCase()
  if (k === "lite") return "lite"
  if (k === "standard" || k === "bureau") return "standard"
  if (k === "pro" || k === "clients") return "pro"
  return "standard"
}

function legacyPlanFromField(x?: string | null): PlanId | null {
  const n = normalizeAknoPlanField(x)
  if (n === "standard") return "bureau"
  if (n === "pro") return "clients"
  return null
}

function asPlan(x?: string | null): PlanId | null {
  return legacyPlanFromField(x)
}

/** Plan effectif : plan_override, sinon plan si abonnement actif ou en essai, sinon lite. */
export function effectiveAknoPlan(sub: Pick<SubRow, "plan" | "plan_override" | "status"> | null): AknoPlanId {
  const override = normalizeAknoPlanField(sub?.plan_override)
  if (override) return override
  const plan = normalizeAknoPlanField(sub?.plan)
  const st = String(sub?.status || "")
  if (plan && (st === "active" || st === "trialing")) return plan
  return "lite"
}

export async function loadEffectiveAknoPlan(sb: SupabaseClient, artisanId: string): Promise<AknoPlanId> {
  let { data, error } = await sb.from("subscriptions").select("plan, plan_override, status").eq("artisan_id", artisanId).maybeSingle()
  if (error) { // AD-101 · erreur de lecture : relecture avec la clé service plutôt que « Lite » par défaut
    try { ({ data } = await adminClient().from("subscriptions").select("plan, plan_override, status").eq("artisan_id", artisanId).maybeSingle()) } catch { /* inchangé */ }
  }
  return effectiveAknoPlan((data || null) as Pick<SubRow, "plan" | "plan_override" | "status"> | null)
}

/** Droits d'un artisan. Tant que Stripe n'est pas configuré, tout est ouvert (comportement d'avant l'update44). */
export function computeEntitlements(sub: SubRow | null, artisanCreatedAt?: string | null, now = new Date()): Entitlements {
  const enabled = billingEnabled()
  const base = { billingEnabled: enabled, override: !!normalizeAknoPlanField(sub?.plan_override), hasStripeCustomer: !!sub?.stripe_customer_id, cancelAtPeriodEnd: !!sub?.cancel_at_period_end, periodEnd: sub?.current_period_end || null }
  const override = legacyPlanFromField(sub?.plan_override)
  if (!enabled) {
    return { ...base, access: true, status: "free", plan: override || "clients", aknoPlan: override === "bureau" ? "standard" : "pro", reception: true, features: ALL, trialEndsAt: null, quotas: { ...QUOTAS.clients, voice_minutes: VOICE_MINUTES_BY_PLAN.pro, voice_sessions_day: QUOTAS.reception.voice_sessions_day } }
  }
  if (override) {
    // Standard et Pro incluent la réceptionniste IA (plus besoin de l'ancienne option override_reception).
    const reception = true
    return { ...base, access: true, status: "active", plan: override, aknoPlan: override === "bureau" ? "standard" : "pro", reception, features: [...PLAN_FEATURES[override], "reception"], trialEndsAt: null, quotas: quotasFor(override, reception) }
  }
  const plan = asPlan(sub?.plan)
  const st = String(sub?.status || "")
  if (plan && (st === "active" || st === "trialing" || st === "past_due")) {
    // Standard (« bureau ») et Pro (« clients ») incluent la réceptionniste IA, avec ou sans l'ancienne option payante.
    const reception = true
    return {
      ...base, access: true, status: st === "trialing" ? "trial" : st === "past_due" ? "past_due" : "active", plan, aknoPlan: plan === "bureau" ? "standard" : "pro", reception,
      features: [...PLAN_FEATURES[plan], "reception"],
      trialEndsAt: st === "trialing" ? sub?.trial_end || null : null,
      quotas: quotasFor(plan, reception),
    }
  }
  // AD-51 · Sans abonnement payant actif (jamais abonné, résilié, expiré) : forfait Lite gratuit.
  // L'app et la facturation restent ouvertes (10 envois / mois et 1 chantier actif, contrôlés côté serveur) ;
  // réceptionniste IA, SMS et relances automatiques sont fermés.
  void artisanCreatedAt; void now
  return { ...base, access: true, status: "lite", plan: null, aknoPlan: "lite", reception: false, features: [...LITE_FEATURES], trialEndsAt: null, quotas: { ...QUOTAS.lite } }
}

/** Minutes IA du forfait : Standard (« bureau ») 300, Pro (« clients ») 1 000. */
export function voiceMinutesFor(plan: PlanId | null): number {
  if (plan === "clients") return VOICE_MINUTES_BY_PLAN.pro
  if (plan === "bureau") return VOICE_MINUTES_BY_PLAN.standard
  return VOICE_MINUTES_BY_PLAN.lite
}

function quotasFor(plan: PlanId, reception: boolean) {
  const q = QUOTAS[plan]
  return {
    devis_drafts: q.devis_drafts,
    sms: q.sms,
    voice_minutes: reception ? voiceMinutesFor(plan) : 0,
    voice_sessions_day: reception ? QUOTAS.reception.voice_sessions_day : q.voice_sessions_day,
  }
}

/** Plafond de minutes IA atteint ? Un quota à 0 = pas de minutes (jamais « illimité » pour la réceptionniste). */
export function voiceQuotaReached(e: Entitlements, usedSeconds: number): boolean {
  const max = e.quotas.voice_minutes
  return !(max > 0) || usedSeconds >= max * 60
}

/** update70 · Accès bêta (TestFlight / test interne Play) sans écriture en base :
    AKNO_BETA_ACCESS = liste d'e-mails séparés par des virgules (ou « * » pour tous les comptes, à éviter en production).
    Un compte listé a tous les droits (offre Clients + Réceptionniste), comme un plan_override. */
export function betaAccess(email?: string | null, raw = env("AKNO_BETA_ACCESS") || "") {
  const list = raw.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean)
  if (!list.length) return false
  if (list.includes("*")) return true
  return !!email && list.includes(email.trim().toLowerCase())
}

/** AD-101 · Lecture de la ligne abonnement. Avant, une erreur de lecture (jeton expiré une seconde plus tôt, coupure
    réseau, erreur 5xx de la base) renvoyait `data = null` sans que personne ne regarde `error` : l'artisan passait en
    Lite (réceptionniste verrouillée) alors que la base contient bien son forfait. Maintenant : en cas d'erreur on relit avec
    la clé service (aucun jeton à expirer), et si ça échoue aussi on le dit (null + error) au lieu d'inventer « Lite ». */
const SUB_COLUMNS = "plan, reception_option, status, trial_end, current_period_end, cancel_at_period_end, plan_override, override_reception, stripe_customer_id"
async function readSubscriptionAndArtisan(sb: SupabaseClient, artisanId: string) {
  const run = (c: SupabaseClient) => Promise.all([
    c.from("subscriptions").select(SUB_COLUMNS).eq("artisan_id", artisanId).maybeSingle(),
    c.from("artisans").select("created_at, email").eq("id", artisanId).maybeSingle(),
  ])
  let [s, a] = await run(sb)
  if (s.error || a.error) {
    try { [s, a] = await run(adminClient()) } catch { /* pas de clé service (local) : on garde la première réponse */ }
  }
  return { sub: s.data, subError: s.error, artisan: a.data, artisanError: a.error }
}

/** Lit l'abonnement (table protégée, lecture autorisée à l'artisan) et calcule les droits.
    `strict` : si la ligne abonnement est illisible, lève une erreur (l'API répond 500, l'app ne verrouille rien)
    au lieu de retomber sur Lite. */
export async function loadEntitlements(sb: SupabaseClient, artisanId: string, opts: { strict?: boolean } = {}): Promise<Entitlements> {
  const { sub, subError, artisan } = await readSubscriptionAndArtisan(sb, artisanId)
  if (subError && opts.strict) throw new Error(`subscription_read_failed: ${subError.message || subError.code || "erreur"}`)
  const a = artisan as { created_at?: string; email?: string | null } | null
  let row = (sub || null) as SubRow | null
  if (!asPlan(row?.plan_override) && betaAccess(a?.email)) row = { ...(row || {}), plan_override: "clients", override_reception: true }
  return computeEntitlements(row, a?.created_at)
}

export function can(e: Entitlements, f: Feature) {
  return e.access && e.features.includes(f)
}

/** Message d'upsell (tutoiement, forfaits Lite / Standard / Pro, jamais d'essai gratuit). */
export function upgradeError(f: Feature, e: Entitlements) {
  void e
  const what = f === "reception" ? "La réceptionniste IA est incluse"
    : f === "sms" ? "Les SMS sont inclus"
    : f === "relances_devis" || f === "relances_impayes" ? "Les relances automatiques sont incluses"
    : PLAN_FEATURES.bureau.includes(f) ? "Cette fonction est incluse" : "Cette fonction est incluse"
  const plan = PLAN_FEATURES.bureau.includes(f) || f === "reception" ? "Standard et Pro" : "Pro"
  return `${what} dans les forfaits ${plan}. Change de forfait dans Compte › Abonnement.`
}
