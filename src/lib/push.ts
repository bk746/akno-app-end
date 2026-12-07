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

async function fetchVapidPublicKey(): Promise<string | null> {
  const res = await fetch("/api/vapid-public-key", { cache: "no-store" })
  if (!res.ok) return null
  const data = (await res.json()) as { key?: string }
  const key = typeof data.key === "string" ? data.key.trim() : ""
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

async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!("serviceWorker" in navigator)) {
    throw new Error("Service Worker non supporté sur cet appareil.")
  }
  return navigator.serviceWorker.register("/sw.js")
}

async function getPushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null
  const existing = await navigator.serviceWorker.getRegistration("/sw.js")
  if (existing) return existing
  try {
    return await registerServiceWorker()
  } catch {
    return null
  }
}

async function subscribeWithVapid(
  registration: ServiceWorkerRegistration,
): Promise<PushSubscription> {
  const publicKey = await fetchVapidPublicKey()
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