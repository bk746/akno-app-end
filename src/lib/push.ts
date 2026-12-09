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

async function upsertPushSubscription(sub: PushSubscription, userId: string) {
  const json = sub.toJSON()
  const endpoint = json.endpoint || sub.endpoint
  const p256dh = json.keys?.p256dh
  const auth = json.keys?.auth
  if (!endpoint || !p256dh || !auth) {
    throw new Error("Abonnement push incomplet.")
  }

  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      artisan_id: userId,
      user_id: userId,
      endpoint,
      p256dh,
      auth,
      keys: { p256dh, auth },
      ua: navigator.userAgent,
    },
    { onConflict: "endpoint" },
  )
  if (error) throw error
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
      return { ok: false, error: "Notifications push non supportées." }
    }

    const user = await getAuthUser()
    if (!user) return { ok: false, error: "Connectez-vous pour activer les notifications." }

    await registerServiceWorker()
    const permission = await Notification.requestPermission()
    if (permission !== "granted") {
      return { ok: false, error: "Permission de notification refusée." }
    }

    const registration = await getPushRegistration()
    if (!registration) {
      return { ok: false, error: "Impossible d'enregistrer le service worker." }
    }

    const sub = await subscribeWithVapid(registration)
    await upsertPushSubscription(sub, user.id)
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

    if (sub) await sub.unsubscribe()

    if (endpoint) {
      const { error } = await supabase
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", endpoint)
      if (error) throw error
    }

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

    await upsertPushSubscription(sub, user.id)
  } catch (e) {
    console.warn("[push] syncPushIfGranted", e)
  }
}