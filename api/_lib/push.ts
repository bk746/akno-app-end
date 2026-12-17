import type { SupabaseClient } from "@supabase/supabase-js"
import * as webPushNs from "web-push"
import { adminClient, env } from "./mail.js"
import { apnsConfigured, loadApnsTokens, sendApns } from "./apns.js"
import { loadEntitlements } from "./plans.js"

type WebPush = {
  setVapidDetails: (subject: string, publicKey: string, privateKey: string) => void
  sendNotification: (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string, options?: { timeout?: number; TTL?: number; urgency?: "very-low" | "low" | "normal" | "high" }) => Promise<unknown>
}

const webpush = ((webPushNs as { default?: WebPush }).default || webPushNs) as WebPush

export type PushPayload = {
  title: string
  body: string
  url: string
  tag?: string
  icon?: string
  badge?: number
  /** AD-51 · Catégorie soumise aux préférences de l'artisan (Réglages › Notifications). */
  kind?: PushKind
}

/** AD-104b · devis = devis et factures (signé, accepté, refusé, réponse client, brouillon à valider, facture payée) ;
    relance = relances d'impayés ; demande = nouvelles demandes du site. */
export type PushKind = "call" | "rdv" | "devis" | "relance" | "demande"

/** Préférences enregistrées dans artisans.reception_config.ui.notifications (par défaut : tout activé).
    AD-104b · une préférence absente ou illisible (compte Lite qui n'a jamais ouvert les réglages, anciennes valeurs)
    laisse toujours passer la notification : seul un « false » explicite la coupe. */
const KIND_PREF: Record<PushKind, string> = {
  call: "nouvelAppel",
  rdv: "nouveauRdv",
  devis: "devisFactures",
  relance: "relances",
  demande: "demandes",
}
export async function pushAllowed(sb: SupabaseClient, artisanId: string, kind?: PushKind): Promise<boolean> {
  if (!kind) return true
  try {
    const { data } = await sb.from("artisans").select("reception_config").eq("id", artisanId).maybeSingle()
    const ui = ((data as { reception_config?: { ui?: { notifications?: Record<string, unknown> } } } | null)?.reception_config?.ui) || {}
    const prefs = ui.notifications || {}
    return prefs[KIND_PREF[kind]] !== false
  } catch { /* préférence illisible : on notifie quand même */ }
  return true
}

/** AD-51 · Inscrit l'appareil pour le compte connecté. Un même endpoint (même iPhone) utilisé avant par un autre
    compte est réattribué au compte courant : l'ancien compte ne reçoit plus les notifications de cet appareil. */
export async function savePushSubscription(sb: SupabaseClient, userId: string, input: { endpoint?: unknown; p256dh?: unknown; auth?: unknown; ua?: unknown }) {
  const endpoint = String(input.endpoint || "").trim()
  const p256dh = String(input.p256dh || "").trim()
  const auth = String(input.auth || "").trim()
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return { ok: false as const, error: "Abonnement push incomplet." }
  const { error: delErr } = await sb.from("push_subscriptions").delete().eq("endpoint", endpoint).neq("artisan_id", userId)
  if (delErr) return { ok: false as const, error: delErr.message }
  const { error } = await sb.from("push_subscriptions").upsert(
    { artisan_id: userId, user_id: userId, endpoint, p256dh, auth, keys: { p256dh, auth }, ua: String(input.ua || "").slice(0, 300) },
    { onConflict: "endpoint" },
  )
  return error ? { ok: false as const, error: error.message } : { ok: true as const }
}

/** Désinscrit l'appareil (déconnexion, changement de compte). */
export async function deletePushSubscription(sb: SupabaseClient, endpoint: string) {
  const ep = String(endpoint || "").trim()
  if (!ep) return { ok: true as const }
  const { error } = await sb.from("push_subscriptions").delete().eq("endpoint", ep)
  return error ? { ok: false as const, error: error.message } : { ok: true as const }
}

function vapid() {
  const publicKey = (env("VITE_VAPID_PUBLIC_KEY") || env("VAPID_PUBLIC_KEY") || "").trim()
  const privateKey = (env("VAPID_PRIVATE_KEY") || "").trim()
  const subject = (env("VAPID_SUBJECT") || "mailto:aknoweb.contact@gmail.com").trim()
  if (!publicKey || !privateKey) return null
  return { publicKey, privateKey, subject }
}

/** AD-129 · Pastille de l'icône iPhone posée par une notification quand l'app est fermée.
    Choix : le serveur ne connaît pas l'état « vu » des onglets (mémorisé dans le localStorage de chaque appareil,
    AD-125). On ne compte donc que ce que la barre d'onglets compte à coup sûr côté serveur : les appels encore
    « à rappeler » de Réception (même règle que tabBadges.ts : rappel_souhaite = true ou statut = a_rappeler, hors
    notes rapides), et 0 si la Réception est verrouillée (forfait Lite). Les nouveaux RDV, chantiers et devis signés
    ne sont pas comptés ici : ils peuvent déjà avoir été vus. L'app remet ensuite la pastille au total exact des
    pastilles de la barre dès son ouverture ou son retour au premier plan (src/lib/iconBadge.ts).
    Avant : devis « aval » + brouillons d'appel + appels a_rappeler + réponses client, sans lien avec la barre. */
export async function artisanBadgeCount(sb: SupabaseClient, artisanId: string) {
  if (await receptionLockedOnServer(sb, artisanId)) return 0
  const { data, error } = await sb
    .from("calls")
    .select("statut, rappel_souhaite, source")
    .eq("artisan_id", artisanId)
    .or("rappel_souhaite.eq.true,statut.eq.a_rappeler")
  if (error || !Array.isArray(data)) return 0
  return (data as { statut: string | null; rappel_souhaite: boolean | null; source: string | null }[]).filter(
    (r) =>
      (r.source ?? "").toLowerCase() !== "note" &&
      (r.rappel_souhaite === true || (r.statut ?? "").toLowerCase() === "a_rappeler"),
  ).length
}

/** Même règle que isLitePlan (src/lib/receptionLock.ts) : paiement actif, pas de plan_override, forfait Lite.
    En cas d'erreur de lecture, on ne verrouille pas (on compte les appels). */
async function receptionLockedOnServer(sb: SupabaseClient, artisanId: string): Promise<boolean> {
  try {
    const e = await loadEntitlements(sb, artisanId)
    return e.billingEnabled && !e.override && e.aknoPlan === "lite"
  } catch {
    return false
  }
}

export type PushSendResult = { ok: boolean; sent: number; skipped?: boolean; muted?: boolean; error?: string }

export async function sendPushToArtisan(artisanId: string, payload: PushPayload, extraBadge = 0): Promise<PushSendResult> {
  const keys = vapid()
  const apnsOn = apnsConfigured() // AD-104 · app native iOS (APNs), en plus du push web
  if (!keys && !apnsOn) return { ok: false, sent: 0, skipped: true, error: "Clés VAPID manquantes sur le serveur (VITE_VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY)." }
  let sb: SupabaseClient
  try { sb = adminClient() }
  catch { return { ok: false, sent: 0, skipped: true, error: "Configuration Supabase service (SUPABASE_SERVICE_ROLE_KEY) manquante." } }

  if (!await pushAllowed(sb, artisanId, payload.kind)) return { ok: true, sent: 0, muted: true }

  const { data } = keys ? await sb.from("push_subscriptions").select("id, endpoint, p256dh, auth, keys").or(`artisan_id.eq.${artisanId},user_id.eq.${artisanId}`) : { data: [] }
  const subs = data || []
  const apnsTokens = apnsOn ? await loadApnsTokens(sb, artisanId) : []
  if (!subs.length && !apnsTokens.length) return { ok: false, sent: 0, error: "Aucun appareil inscrit aux notifications. Active-les dans Réglages › Notifications (sur iPhone : depuis l'app ajoutée à l'écran d'accueil)." }

  let badge = payload.badge
  if (badge == null) {
    // AD-129 · extraBadge (ajouté par certains appels) n'est plus additionné : il comptait des éléments
    // que la barre d'onglets ne compte pas (demande du site, devis refusé…).
    void extraBadge
    try { badge = await artisanBadgeCount(sb, artisanId) } catch { badge = 0 }
  }

  let webReady = !!keys && subs.length > 0
  if (webReady && keys) {
    try { webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey) }
    catch (e) {
      console.error("[push] clés VAPID invalides (VAPID_SUBJECT, VITE_VAPID_PUBLIC_KEY ou VAPID_PRIVATE_KEY)", e instanceof Error ? e.message : e)
      if (!apnsTokens.length) return { ok: false, sent: 0, skipped: true, error: "Clés VAPID invalides sur le serveur." }
      webReady = false
    }
  }
  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url,
    tag: payload.tag || "akno",
    icon: payload.icon || "/icons/icon-192.png",
    badge,
  })

  let sent = 0
  let lastError = ""
  // AD-104 · iPhone avec l'app native : notification APNs (même titre, texte et lien que le push web).
  const apnsPromise = apnsTokens.length
    ? sendApns(sb, apnsTokens, { title: payload.title, body: payload.body, url: payload.url, tag: payload.tag, badge })
    : Promise.resolve({ sent: 0, error: "" })
  for (const row of webReady ? subs : []) {
    const rec = row as { id: string; endpoint?: string; p256dh?: string; auth?: string; keys?: { p256dh?: string; auth?: string } }
    const p256dh = rec.p256dh || rec.keys?.p256dh || ""
    const auth = rec.auth || rec.keys?.auth || ""
    if (!rec.endpoint || !p256dh || !auth) {
      lastError = "Abonnement incomplet (clés manquantes). Désactive puis réactive les notifications."
      continue
    }
    try {
      // Délai borné : un service push qui ne répond pas ne doit jamais bloquer la réponse (signature, paiement…).
      await webpush.sendNotification({ endpoint: rec.endpoint, keys: { p256dh, auth } }, body, { timeout: 8000, TTL: 86_400, urgency: "high" })
      sent++
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      let host = "?"
      try { host = new URL(rec.endpoint).host } catch { /* endpoint illisible */ }
      console.error("[push] envoi refusé", { artisanId, tag: payload.tag, host, status: status ?? null, message: e instanceof Error ? e.message.slice(0, 160) : "" })
      if (status === 404 || status === 410) {
        await sb.from("push_subscriptions").delete().eq("endpoint", rec.endpoint)
        lastError = "Abonnement expiré. Réactive les notifications dans Réglages."
      } else if (status === 401 || status === 403) {
        lastError = "Envoi refusé par le service de notifications (clés VAPID ou abonnement invalide)."
      } else {
        lastError = `Échec d'envoi${status ? ` (${status})` : ""}.`
      }
    }
  }
  const apns = await apnsPromise
  sent += apns.sent
  if (!sent) return { ok: false, sent: 0, error: lastError || apns.error || "La notification n'a pas pu être envoyée." }
  return { ok: true, sent }
}

/** Ne lève jamais d'exception et journalise l'échec : une notification ratée ne doit pas casser l'action qui l'a déclenchée. */
export async function notifyArtisan(artisanId: string, payload: PushPayload, extraBadge = 0): Promise<PushSendResult> {
  try {
    const r = await sendPushToArtisan(artisanId, payload, extraBadge)
    if (!r.ok && !r.muted) console.error("[push] notification non envoyée", { artisanId, tag: payload.tag, title: payload.title, error: r.error })
    return r
  } catch (e) {
    console.error("[push] notification : erreur inattendue", { artisanId, tag: payload.tag, message: e instanceof Error ? e.message : String(e) })
    return { ok: false, sent: 0, error: "Erreur inattendue à l'envoi de la notification." }
  }
}
