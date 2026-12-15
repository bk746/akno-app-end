import { supabase } from "./supabase"

/* AD-35 · Tableau de bord admin : appels à /api/admin (api/stripe.ts, action « admin »). Accès vérifié côté serveur. */

/** Affichage seulement (ligne « Tableau de bord admin » dans Compte) : le serveur refuse tout autre compte (403). */
export function isAdminEmail(email?: string | null): boolean {
  return String(email || "").trim().toLowerCase() === "keryanbouzerda9@gmail.com"
}

export type AdminPlan = "lite" | "standard" | "pro"

export type AdminStripeSub = {
  id: string
  customer: string
  status: string
  plan: AdminPlan | null
  interval: "month" | "year" | null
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
  plan: AdminPlan
  planSource: "stripe" | "offert" | "lite"
  override: AdminPlan | null
  stripe: AdminStripeSub | null
  ended: AdminStripeSub[]
  stripeCustomerId: string | null
  db: { plan: string | null; status: string | null; subscriptionId: string | null }
  mismatch: boolean
}

export type AdminOverview = {
  accounts: AdminAccount[]
  stripe: { ok: boolean; error: string | null; mode: "live" | "test" | null; subscriptions: number; fetchedAt: string }
}

export type AdminRes<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: string }

async function call<T>(body: Record<string, unknown>): Promise<AdminRes<T>> {
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) return { ok: false, status: 401, error: "Non connecté." }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 45000)
  try {
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok || payload.ok === false) {
      return { ok: false, status: res.status, error: typeof payload.error === "string" ? payload.error : `Service indisponible (erreur ${res.status}).` }
    }
    return { ok: true, status: res.status, data: payload as unknown as T }
  } catch {
    return { ok: false, status: 0, error: ctrl.signal.aborted ? "Le serveur met trop de temps à répondre." : "Connexion impossible. Vérifie ton réseau." }
  } finally {
    clearTimeout(timer)
  }
}

export function loadAdminOverview() {
  return call<AdminOverview>({ op: "overview" })
}

export function setAdminPlan(userId: string, plan: AdminPlan, when: "period_end" | "now" = "period_end") {
  return call<{ done: string; warning?: string }>({ op: "set_plan", userId, plan, when })
}
