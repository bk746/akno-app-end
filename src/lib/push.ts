import { getAuthUser, supabase } from "./supabase"

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

function vapidPublicKey(): string | null {
  const key = String(import.meta.env.VITE_VAPID_PUBLIC_KEY ?? "").trim()
  return key || null
}

async function pushApi(body: Record<string, unknown>, accessToken?: string): Promise<{ ok: boolean; error?: string }> {
  let token = accessToken
  if (!token) {
    const { data: { session } } = await supabase.auth.getSession()
    token = session?.access_token
  }
  if (!token) return { ok: false, error: "Connecte-toi pour gérer les notifications." }
  try {
    const res = await fetch("/api/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!res.ok || payload.ok === false) return { ok: false, error: payload.error || "Service de notifications indisponible." }
    return { ok: true }
  } catch {
    return { ok: false, error: "Connexion impossible. Vérifie ton réseau." }
  }
}

/** AD-51 · Inscription côté serveur : un iPhone déjà utilisé par un autre compte est réattribué proprement
    (avant, l'upsert direct échouait en silence à cause des droits de la table). */
async function upsertPushSubscription(sub: PushSubscription) {
  const json = sub.toJSON()
  const endpoint = json.endpoint || sub.endpoint
  const p256dh = json.keys?.p256dh
  const auth = json.keys?.auth
  if (!endpoint || !p256dh || !auth) {
    throw new Error("Abonnement push incomplet.")
  }
  const r = await pushApi({ action: "subscribe", endpoint, p256dh, auth, ua: navigator.userAgent })
  if (!r.ok) throw new Error(r.error || "Inscription aux notifications impossible.")
}

export type PushDeviceState = {
  supported: boolean
  permission: NotificationPermission | "unsupported"
  subscribed: boolean
}

/** État réel de l'appareil : notifications supportées, permission iOS, abonnement actif. */
export async function pushDeviceState(): Promise<PushDeviceState> {
  if (typeof window === "undefined" || !("PushManager" in window) || !("Notification" in window) || !("serviceWorker" in navigator)) {
    return { supported: false, permission: "unsupported", subscribed: false }
  }
  const permission = Notification.permission
  if (permission !== "granted") return { supported: true, permission, subscribed: false }
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js")
    const sub = await reg?.pushManager.getSubscription()
    return { supported: true, permission, subscribed: !!sub }
  } catch {
    return { supported: true, permission, subscribed: false }
  }
}

/** Envoie une notification test sur les appareils du compte. */
export async function sendTestPush(): Promise<PushActionResult> {
  const r = await pushApi({ type: "test" })
  return r.ok ? { ok: true } : { ok: false, error: r.error || "La notification test n'a pas pu partir." }
}

/** Déconnexion : désinscrit cet appareil (serveur puis navigateur). Ne lève jamais d'erreur. */
export async function unsubscribeDeviceOnSignOut(accessToken?: string): Promise<void> {
  try {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return
    const reg = await navigator.serviceWorker.getRegistration("/sw.js")
    const sub = await reg?.pushManager.getSubscription()
    if (!sub) return
    if (accessToken) await pushApi({ action: "unsubscribe", endpoint: sub.endpoint }, accessToken)
    await sub.unsubscribe()
  } catch (e) {
    console.warn("[push] unsubscribeDeviceOnSignOut", e)
  }
}

export const PENDING_NAV_CACHE = "akno-pending-nav"
export const PENDING_NAV_KEY = "/__pending-nav"
const PENDING_NAV_TTL_MS = 120_000

async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!("serviceWorker" in navigator)) {
    throw new Error("Service Worker non supporté sur cet appareil.")
  }
  const reg = await navigator.serviceWorker.register("/sw.js")
  try {
    await reg.update()
  } catch {
    /* hors-ligne ou SW inchangé */
  }
  return reg
}

/** Enregistre / met à jour le SW au démarrage de l'app (pas seulement à l'activation push). */
export async function ensurePushServiceWorker(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return
  try {
    await registerServiceWorker()
  } catch (e) {
    console.warn("[push] ensurePushServiceWorker", e)
  }
}

/** Lecture unique de l'URL notif stockée par le SW (cold start iOS). */
export async function consumePendingNotificationNav(): Promise<string | null> {
  if (typeof window === "undefined" || !("caches" in window)) return null
  try {
    const cache = await caches.open(PENDING_NAV_CACHE)
    const res = await cache.match(PENDING_NAV_KEY)
    if (!res) return null
    await cache.delete(PENDING_NAV_KEY)
    const data = (await res.json()) as { url?: string; at?: number }
    if (!data.url || typeof data.at !== "number") return null
    if (Date.now() - data.at > PENDING_NAV_TTL_MS) return null
    return data.url
  } catch {
    return null
  }
}

async function getPushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null
  const existing = await navigator.serviceWorker.getRegistration("/sw.js")
  if (existing) {
    try {
      await existing.update()
    } catch {
      /* ignore */
    }
    return existing
  }
  try {
    return await registerServiceWorker()
  } catch {
    return null
  }
}

async function subscribeWithVapid(
  registration: ServiceWorkerRegistration,
): Promise<PushSubscription> {
  const publicKey = vapidPublicKey()
  if (!publicKey) throw new Error("Clé VAPID publique indisponible.")

  const existing = await registration.pushManager.getSubscription()
  if (existing) return existing

  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
  })
}

export type PushActionResult = { ok: true } | { ok: false; error: string }

export async function enablePush(): Promise<PushActionResult> {
  try {
    if (!("PushManager" in window) || !("Notification" in window)) {
      return { ok: false, error: "Sur iPhone, ajoute Akno à l'écran d'accueil depuis Safari pour recevoir les notifications." }
    }

    const user = await getAuthUser()
    if (!user) return { ok: false, error: "Connecte-toi pour activer les notifications." }

    await registerServiceWorker()
    const permission = await Notification.requestPermission()
    if (permission !== "granted") {
      return { ok: false, error: "Notifications refusées. Autorise-les dans Réglages iPhone › Notifications › Akno." }
    }

    const registration = await getPushRegistration()
    if (!registration) {
      return { ok: false, error: "Impossible d'enregistrer le service worker." }
    }

    const sub = await subscribeWithVapid(registration)
    await upsertPushSubscription(sub)
    return { ok: true }
  } catch (e) {
    const message = e instanceof Error ? e.message : "Activation push impossible."
    return { ok: false, error: message }
  }
}

export async function disablePush(): Promise<PushActionResult> {
  try {
    const registration = await getPushRegistration()
    const sub = await registration?.pushManager.getSubscription()
    const endpoint = sub?.endpoint

    if (endpoint) {
      const r = await pushApi({ action: "unsubscribe", endpoint })
      if (!r.ok) throw new Error(r.error)
    }
    if (sub) await sub.unsubscribe()

    return { ok: true }
  } catch (e) {
    const message = e instanceof Error ? e.message : "Désactivation push impossible."
    return { ok: false, error: message }
  }
}

/** Si la permission est déjà accordée, resynchronise l'abonnement navigateur avec Supabase. */
export async function syncPushIfGranted(): Promise<void> {
  if (typeof window === "undefined") return
  if (!("Notification" in window) || Notification.permission !== "granted") return
  if (!("PushManager" in window) || !("serviceWorker" in navigator)) return

  try {
    const user = await getAuthUser()
    if (!user) return

    const registration = await getPushRegistration()
    if (!registration) return

    let sub = await registration.pushManager.getSubscription()
    if (!sub) sub = await subscribeWithVapid(registration)

    await upsertPushSubscription(sub)
  } catch (e) {
    console.warn("[push] syncPushIfGranted", e)
  }
}