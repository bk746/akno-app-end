/* AD-35 · Tableau de bord admin : assemblage des comptes (Supabase) et des abonnements (Stripe en direct).
   Fonctions pures (aucun appel réseau) : testables et réutilisées par /api/admin (api/stripe.ts, action « admin »). */
import { normalizeAknoPlanField, type AknoPlanId } from "./plans.js"

/** Seul ce compte ouvre le tableau de bord (vérifié côté serveur sur l'e-mail du jeton Supabase). */
export const ADMIN_EMAILS = ["keryanbouzerda9@gmail.com"]

export function isAdminEmail(email?: string | null): boolean {
  const e = String(email || "").trim().toLowerCase()
  return !!e && ADMIN_EMAILS.includes(e)
}

/** Comptes de test : « test » ou « demo » dans l'e-mail (mis à part pour ne pas fausser les chiffres). */
export function isTestEmail(email?: string | null): boolean {
  return /test|demo/i.test(String(email || ""))
}

/** Statuts Stripe d'un abonnement encore en cours (non terminé). */
export const LIVE_STATUSES = ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"]

type Obj = Record<string, unknown>

export type AdminUserIn = {
  id: string
  email?: string | null
  created_at?: string | null
  last_sign_in_at?: string | null
  user_metadata?: Obj | null
}

export type AdminArtisanIn = {
  id: string
  prenom?: string | null
  nom_entreprise?: string | null
  entreprise_nom?: string | null
  entreprise_metier?: string | null
  onboarding_done?: boolean | null
  created_at?: string | null
}

export type AdminSubRowIn = {
  artisan_id: string
  stripe_customer_id?: string | null
  stripe_subscription_id?: string | null
  plan?: string | null
  status?: string | null
  plan_override?: string | null
  cancel_at_period_end?: boolean | null
  current_period_end?: string | null
}

export type AdminStripeSub = {
  id: string
  customer: string
  status: string
  plan: AknoPlanId | null
  interval: "month" | "year" | null
  /** Montant mensuel en centimes (annuel / 12), remises Stripe comprises quand elles sont simples. */
  monthlyAmount: number
  amount: number
  currency: string
  cancelAtPeriodEnd: boolean
  cancelAt: string | null
  currentPeriodEnd: string | null
  trialEnd: string | null
  canceledAt: string | null
  created: string | null
  livemode: boolean
  priceIds: string[]
}

export type AdminAccount = {
  id: string
  email: string
  name: string
  company: string
  createdAt: string | null
  lastSignInAt: string | null
  onboardingDone: boolean
  test: boolean
  intro: { metier: string | null; taille: string | null; pertes: string[]; source: string | null }
  /** Forfait réellement appliqué dans l'app (même règle que computeEntitlements). */
  plan: AknoPlanId
  planSource: "stripe" | "offert" | "lite"
  override: AknoPlanId | null
  stripe: AdminStripeSub | null
  /** Abonnements Stripe terminés (résiliés) de ce compte. */
  ended: AdminStripeSub[]
  stripeCustomerId: string | null
  db: { plan: string | null; status: string | null; subscriptionId: string | null }
  /** La copie en base diffère de Stripe (Stripe fait foi). */
  mismatch: boolean
}

const iso = (sec: unknown) => (typeof sec === "number" && sec > 0 ? new Date(sec * 1000).toISOString() : null)
const str = (v: unknown) => (typeof v === "string" ? v : "")

/** Lit un abonnement Stripe brut (API REST) en résumé admin. planOf : prix → forfait. */
export function summarizeStripeSub(raw: Obj, planOf: (priceIds: string[]) => { plan: "bureau" | "clients" | null; interval: "month" | "year" | null }): AdminStripeSub {
  const items = (((raw.items as Obj | undefined)?.data as Obj[] | undefined) || [])
  const priceIds = items.map((i) => str((i.price as Obj | undefined)?.id))
  const fromPrices = planOf(priceIds)
  const meta = (raw.metadata || {}) as Record<string, string>
  const metaPlan = normalizeAknoPlanField(meta.plan)
  const plan: AknoPlanId | null = fromPrices.plan === "clients" ? "pro" : fromPrices.plan === "bureau" ? "standard" : metaPlan && metaPlan !== "lite" ? metaPlan : null
  let amount = 0
  let monthly = 0
  let currency = "eur"
  let interval: "month" | "year" | null = fromPrices.interval
  for (const it of items) {
    const price = (it.price || {}) as Obj
    const unit = typeof price.unit_amount === "number" ? price.unit_amount : 0
    const qty = typeof it.quantity === "number" ? it.quantity : 1
    const rec = (price.recurring || {}) as Obj
    const step = typeof rec.interval_count === "number" && rec.interval_count > 0 ? rec.interval_count : 1
    const per = rec.interval === "year" ? 12 * step : rec.interval === "month" ? step : rec.interval === "week" ? step / 4.345 : rec.interval === "day" ? step / 30.44 : 1
    amount += unit * qty
    if (rec.interval === "year" || rec.interval === "month") interval = interval || (rec.interval as "month" | "year")
    currency = str(price.currency) || currency
    monthly += (unit * qty) / per
  }
  // Remise simple (coupon en % ou montant fixe par facture) appliquée au revenu mensuel.
  const coupon = ((raw.discount as Obj | null | undefined)?.coupon || null) as Obj | null
  if (coupon && coupon.valid !== false) {
    if (typeof coupon.percent_off === "number") monthly = monthly * (1 - coupon.percent_off / 100)
    else if (typeof coupon.amount_off === "number") monthly = Math.max(0, monthly - (interval === "year" ? coupon.amount_off / 12 : coupon.amount_off))
  }
  const firstItem = items[0] || {}
  return {
    id: str(raw.id),
    customer: typeof raw.customer === "string" ? raw.customer : str((raw.customer as Obj | undefined)?.id),
    status: str(raw.status),
    plan,
    interval,
    monthlyAmount: Math.round(monthly),
    amount,
    currency,
    cancelAtPeriodEnd: !!raw.cancel_at_period_end,
    cancelAt: iso(raw.cancel_at),
    currentPeriodEnd: iso(raw.current_period_end) || iso((firstItem as Obj).current_period_end),
    trialEnd: iso(raw.trial_end),
    canceledAt: iso(raw.ended_at) || iso(raw.canceled_at),
    created: iso(raw.created),
    livemode: !!raw.livemode,
    priceIds,
  }
}

/** Abonnement « courant » d'un compte : un abonnement en cours d'abord, le plus récent sinon. */
function pickLive(list: AdminStripeSub[]): AdminStripeSub | null {
  const live = list.filter((s) => LIVE_STATUSES.includes(s.status))
  live.sort((a, b) => String(b.created || "").localeCompare(String(a.created || "")))
  return live[0] || null
}

export function buildAdminAccounts(input: {
  users: AdminUserIn[]
  artisans: AdminArtisanIn[]
  subRows: AdminSubRowIn[]
  stripeSubs: Array<{ summary: AdminStripeSub; userHint: string }>
}): AdminAccount[] {
  const artisans = new Map(input.artisans.map((a) => [a.id, a]))
  const rows = new Map(input.subRows.map((r) => [r.artisan_id, r]))
  const userIds = new Set(input.users.map((u) => u.id))
  const bySubId = new Map<string, string>()
  const byCustomer = new Map<string, string>()
  for (const r of input.subRows) {
    if (r.stripe_subscription_id) bySubId.set(r.stripe_subscription_id, r.artisan_id)
    if (r.stripe_customer_id) byCustomer.set(r.stripe_customer_id, r.artisan_id)
  }
  for (const u of input.users) {
    const c = str((u.user_metadata || {}).stripe_customer_id)
    if (c && !byCustomer.has(c)) byCustomer.set(c, u.id)
  }
  const subsByUser = new Map<string, AdminStripeSub[]>()
  for (const { summary, userHint } of input.stripeSubs) {
    const owner = (userHint && userIds.has(userHint) ? userHint : "") || bySubId.get(summary.id) || byCustomer.get(summary.customer) || ""
    if (!owner) continue
    const list = subsByUser.get(owner) || []
    list.push(summary)
    subsByUser.set(owner, list)
  }

  return input.users.map((u) => {
    const meta = (u.user_metadata || {}) as Obj
    const a = artisans.get(u.id)
    const row = rows.get(u.id)
    const subs = subsByUser.get(u.id) || []
    const live = pickLive(subs)
    const ended = subs.filter((s) => !LIVE_STATUSES.includes(s.status))
    const overrideRaw = normalizeAknoPlanField(row?.plan_override)
    const override = overrideRaw === "standard" || overrideRaw === "pro" ? overrideRaw : null
    const stripeCounts = !!live?.plan && ["active", "trialing", "past_due"].includes(live.status)
    const plan: AknoPlanId = override || (stripeCounts && live?.plan ? live.plan : "lite")
    const planSource: AdminAccount["planSource"] = override ? "offert" : stripeCounts ? "stripe" : "lite"
    const dbStatus = row?.status ?? null
    const dbSubId = row?.stripe_subscription_id ?? null
    const mismatch = live
      ? dbSubId !== live.id || dbStatus !== live.status || !!row?.cancel_at_period_end !== live.cancelAtPeriodEnd
      : !!dbSubId && ["active", "trialing", "past_due"].includes(String(dbStatus || ""))
    const prenom = str(a?.prenom) || str(meta.prenom)
    const nom = str(meta.nom)
    const pertes = Array.isArray(meta.pertes_temps) ? (meta.pertes_temps as unknown[]).map(String).filter(Boolean) : []
    return {
      id: u.id,
      email: str(u.email),
      name: [prenom, nom].filter(Boolean).join(" ").trim(),
      company: str(a?.entreprise_nom) || str(a?.nom_entreprise),
      createdAt: u.created_at || a?.created_at || null,
      lastSignInAt: u.last_sign_in_at || null,
      onboardingDone: !!a?.onboarding_done,
      test: isTestEmail(u.email),
      intro: {
        metier: str(a?.entreprise_metier).trim() || null,
        taille: str(meta.taille_entreprise).trim() || null,
        pertes,
        source: str(meta.source_acquisition).trim() || null,
      },
      plan,
      planSource,
      override,
      stripe: live,
      ended,
      stripeCustomerId: live?.customer || row?.stripe_customer_id || str(meta.stripe_customer_id) || null,
      db: { plan: row?.plan ?? null, status: dbStatus, subscriptionId: dbSubId },
      mismatch,
    }
  })
}
