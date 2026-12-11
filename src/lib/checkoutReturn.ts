/* AD-51 · Retour de Stripe (paiement ou portail) pour un compte DÉJÀ onboardé.
   Pendant l'onboarding, OnboardingApp gère lui-même ?checkout=… ; ici on gère le passage Lite → Standard / Pro
   depuis Compte › Abonnement : confirmation serveur, message clair, droits rechargés. */
import { supabase } from "./supabase"

export type CheckoutReturn = { kind: "success"; sessionId: string } | { kind: "cancel" } | { kind: "portal" } | null

export function parseCheckoutReturn(search: string): CheckoutReturn {
  const p = new URLSearchParams(search)
  const c = p.get("checkout")
  if (c === "success" && p.get("session_id")) return { kind: "success", sessionId: String(p.get("session_id")) }
  if (c === "cancel") return { kind: "cancel" }
  if (p.get("billing") === "portal") return { kind: "portal" }
  return null
}

function stripParams() {
  const url = new URL(window.location.href)
  for (const k of ["checkout", "session_id", "billing"]) url.searchParams.delete(k)
  window.history.replaceState(window.history.state, "", url.pathname + (url.searchParams.toString() ? `?${url.searchParams}` : "") + url.hash)
}

const PLAN_NAME: Record<string, string> = { standard: "Standard", pro: "Pro" }

export async function handleCheckoutReturn(toast: (text: string, tone?: "ok" | "error") => void): Promise<void> {
  const r = parseCheckoutReturn(window.location.search)
  if (!r) return
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return
  // Onboarding en cours : l'écran Forfaits d'OnboardingApp s'en charge.
  if ((session.user.user_metadata as Record<string, unknown> | undefined)?.onboarding_pending === true) return
  stripParams()
  const refresh = () => window.dispatchEvent(new Event("akno-account-refresh"))
  if (r.kind === "cancel") {
    toast("Paiement annulé : rien n'a été débité.")
    return
  }
  if (r.kind === "portal") {
    await supabase.auth.refreshSession().catch(() => undefined)
    refresh()
    return
  }
  try {
    const res = await fetch("/api/stripe-confirm", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: r.sessionId }),
    })
    const body = (await res.json().catch(() => ({}))) as { plan?: string; error?: string }
    if (res.ok) {
      await supabase.auth.refreshSession().catch(() => undefined)
      refresh()
      toast(`Forfait ${PLAN_NAME[String(body.plan)] || ""} activé. Merci !`.replace("  ", " "))
      return
    }
    toast(res.status === 402 ? "Paiement en cours de validation. Ton forfait s'activera dès sa confirmation." : body.error || "Activation impossible pour le moment.", res.status === 402 ? "ok" : "error")
  } catch {
    toast("Connexion impossible pour confirmer le paiement. Rouvre l'app dans un instant.", "error")
  }
}
