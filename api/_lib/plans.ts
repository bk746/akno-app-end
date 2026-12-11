import type { SupabaseClient } from "@supabase/supabase-js"
import { env } from "./mail.js"

/** Offres Akno. Les prix sont indicatifs : la vérité est dans Stripe (STRIPE_PRICE_*). */
export type PlanId = "bureau" | "clients"
export type Feature =
  | "devis" | "relances_devis" | "factures" | "relances_impayes" | "conformite" | "agenda"
  | "avis" | "leads" | "rapport_mensuel" | "sms" | "reception"

export const PLAN_FEATURES: Record<PlanId, Feature[]> = {
  bureau: ["devis", "relances_devis", "factures", "relances_impayes", "conformite", "agenda", "sms"],
  clients: ["devis", "relances_devis", "factures", "relances_impayes", "conformite", "agenda", "sms", "avis", "leads", "rapport_mensuel"],
}

export const PLAN_LABEL: Record<PlanId, string> = { bureau: "Akno Bureau", clients: "Akno Clients + Bureau" }

/** Quotas mensuels (0 = illimité). */
export const QUOTAS = {
  trial: { devis_drafts: 30, voice_sessions_day: 30, voice_minutes: 60, sms: 50 },
  bureau: { devis_drafts: 300, voice_sessions_day: 20, voice_minutes: 0, sms: 200 },
  clients: { devis_drafts: 600, voice_sessions_day: 20, voice_minutes: 0, sms: 500 },
  reception: { voice_minutes: 100, voice_sessions_day: 120 },
} as const

/** Minutes de réceptionniste IA par mois selon le forfait Akno (Lite : aucune). */
export const VOICE_MINUTES_BY_PLAN: Record<"lite" | "standard" | "pro", number> = { lite: 0, standard: 300, pro: 1000 }

export const TRIAL_DAYS = () => Math.max(1, Number(env("STRIPE_TRIAL_DAYS") || 30) || 30)

export type Entitlements = {
  billingEnabled: boolean
  access: boolean
  /** update46 · "none" = aucune offre choisie (nouvel inscrit) : écran « Choisissez votre offre » avant l'app. */
  status: "trial" | "active" | "past_due" | "expired" | "free" | "none"
  plan: PlanId | null
  reception: boolean
  features: Feature[]
  trialEndsAt: string | null
  periodEnd: string | null
  cancelAtPeriodEnd: boolean
  hasStripeCustomer: boolean
  /** update46 · essai de 30 jours possible (jamais eu d'abonnement Stripe). */
  trialEligible: boolean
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
  const { data } = await sb.from("subscriptions").select("plan, plan_override, status").eq("artisan_id", artisanId).maybeSingle()
  return effectiveAknoPlan((data || null) as Pick<SubRow, "plan" | "plan_override" | "status"> | null)
}

/** Droits d'un artisan. Tant que Stripe n'est pas configuré, tout est ouvert (comportement d'avant l'update44). */
export function computeEntitlements(sub: SubRow | null, artisanCreatedAt?: string | null, now = new Date()): Entitlements {
  const enabled = billingEnabled()
  const base = { billingEnabled: enabled, override: !!normalizeAknoPlanField(sub?.plan_override), hasStripeCustomer: !!sub?.stripe_customer_id, trialEligible: !sub?.status, cancelAtPeriodEnd: !!sub?.cancel_at_period_end, periodEnd: sub?.current_period_end || null }
  const override = legacyPlanFromField(sub?.plan_override)
  if (!enabled) {
    return { ...base, access: true, status: "free", plan: override || "clients", reception: true, features: ALL, trialEndsAt: null, quotas: { ...QUOTAS.clients, voice_minutes: VOICE_MINUTES_BY_PLAN.pro, voice_sessions_day: QUOTAS.reception.voice_sessions_day } }
  }
  if (override) {
    // Standard et Pro incluent la réceptionniste IA (plus besoin de l'ancienne option override_reception).
    const reception = true
    return { ...base, access: true, status: "active", plan: override, reception, features: [...PLAN_FEATURES[override], "reception"], trialEndsAt: null, quotas: quotasFor(override, reception) }
  }
  const plan = asPlan(sub?.plan)
  const st = String(sub?.status || "")
  if (plan && (st === "active" || st === "trialing" || st === "past_due")) {
    // Standard (« bureau ») et Pro (« clients ») incluent la réceptionniste IA, avec ou sans l'ancienne option payante.
    const reception = true
    return {
      ...base, access: true, status: st === "trialing" ? "trial" : st === "past_due" ? "past_due" : "active", plan, reception,
      features: [...PLAN_FEATURES[plan], "reception"],
      trialEndsAt: st === "trialing" ? sub?.trial_end || null : null,
      quotas: quotasFor(plan, reception),
    }
  }
  // update46 · plus d'essai interne sans carte : l'essai de 30 jours démarre chez Stripe quand l'artisan choisit son offre.
  // Sans abonnement actif ou en essai (et sans plan_override), l'accès est fermé et l'app affiche le choix d'offre.
  void artisanCreatedAt; void now
  return { ...base, access: false, status: st ? "expired" : "none", plan: plan || null, reception: false, features: [], trialEndsAt: null, quotas: { devis_drafts: 0, voice_sessions_day: 0, voice_minutes: 0, sms: 0 } }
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

/** Lit l'abonnement (table protégée, lecture autorisée à l'artisan) et calcule les droits. */
export async function loadEntitlements(sb: SupabaseClient, artisanId: string): Promise<Entitlements> {
  const [{ data: sub }, { data: artisan }] = await Promise.all([
    sb.from("subscriptions").select("plan, reception_option, status, trial_end, current_period_end, cancel_at_period_end, plan_override, override_reception, stripe_customer_id").eq("artisan_id", artisanId).maybeSingle(),
    sb.from("artisans").select("created_at, email").eq("id", artisanId).maybeSingle(),
  ])
  const a = artisan as { created_at?: string; email?: string | null } | null
  let row = (sub || null) as SubRow | null
  if (!asPlan(row?.plan_override) && betaAccess(a?.email)) row = { ...(row || {}), plan_override: "clients", override_reception: true }
  return computeEntitlements(row, a?.created_at)
}

export function can(e: Entitlements, f: Feature) {
  return e.access && e.features.includes(f)
}

export function upgradeError(f: Feature, e: Entitlements) {
  if (!e.access) return e.status === "none" ? "Choisissez votre offre (30 jours d'essai gratuit) pour commencer à utiliser Akno." : "Votre période d'essai est terminée. Choisissez une offre dans Réglages → Abonnement pour continuer."
  const need = f === "reception" ? "l'option Réceptionniste IA" : PLAN_FEATURES.bureau.includes(f) ? "l'offre Akno Bureau" : "l'offre Akno Clients + Bureau"
  return `Cette fonctionnalité est incluse dans ${need}. Rendez-vous dans Réglages → Abonnement.`
}
