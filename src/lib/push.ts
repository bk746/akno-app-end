import { Capacitor } from "@capacitor/core"
import { getAuthUser, supabase } from "./supabase"
import { peekSessionUserId } from "./sessionUser"
import { isNative, PROD_ORIGIN } from "./native"
import { isOnboardingPending } from "../onboarding/onboardingPending"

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

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(fallback), ms)
    promise.then(
      (value) => { window.clearTimeout(timer); resolve(value) },
      () => { window.clearTimeout(timer); resolve(fallback) },
    )
  })
}

export async function pushApi(body: Record<string, unknown>, accessToken?: string): Promise<{ ok: boolean; error?: string }> {
  let token = accessToken
  if (!token) {
    const session = await withTimeout(
      supabase.auth.getSession().then((r) => r.data.session),
      8000,
      null,
    )
    token = session?.access_token
  }
  if (!token) return { ok: false, error: "Connecte-toi pour gérer les notifications." }
  try {
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => ctrl.abort(), 12000)
    // L'app de test locale est servie sur capacitor://localhost : /api/notify n'y existe pas.
    // On appelle alors le serveur en ligne. Sur le site https, l'appel reste relatif.
    const notifyUrl = /^https?:$/.test(window.location.protocol) ? "/api/notify" : `${PROD_ORIGIN}/api/notify`
    const res = await fetch(notifyUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    window.clearTimeout(timer)
    const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!res.ok || payload.ok === false) return { ok: false, error: payload.error || "Service de notifications indisponible." }
    return { ok: true }
  } catch {
    return { ok: false, error: "Connexion impossible. Vérifie ton réseau." }
  }
}

/* ───────── AD-104 · Notifications natives iOS (APNs) dans l'app Capacitor ─────────
   La webview native n'a ni Notification ni service worker : on passe par @capacitor/push-notifications.
   Le jeton APNs est enregistré côté serveur (/api/notify, action register_device). Le PWA (Safari) garde le push web. */
const APNS_TOKEN_KEY = "akno-apns-token"
const NATIVE_NAV_KEY = "akno-pending-nav-native"

const isNativeIos = (): boolean => {
  if (isNative() && Capacitor.getPlatform() === "ios") return true
  // La webview native expose le pont iOS même si la détection Capacitor répond « web ».
  try {
    return !!(window as Window & { webkit?: { messageHandlers?: { bridge?: unknown } } }).webkit?.messageHandlers?.bridge
  } catch {
    return false
  }
}

type NativePerm = "prompt" | "denied" | "granted" | "unknown"

async function nativePlugin() {
  return (await import("@capacitor/push-notifications")).PushNotifications
}

async function nativePermission(): Promise<NativePerm> {
  try {
    const r = await (await nativePlugin()).checkPermissions()
    if (r.receive === "granted") return "granted"
    if (r.receive === "denied") return "denied"
    if (r.receive === "prompt" || r.receive === "prompt-with-rationale") return "prompt"
    return "unknown"
  } catch {
    // Un échec du module n'est pas un refus iOS. Ne pas afficher « Notifications refusées ».
    return "unknown"
  }
}

function storedApnsToken(): string {
  try { return localStorage.getItem(APNS_TOKEN_KEY) || "" } catch { return "" }
}
function storeApnsToken(token: string) {
  try { if (token) localStorage.setItem(APNS_TOKEN_KEY, token); else localStorage.removeItem(APNS_TOKEN_KEY) } catch { /* stockage indisponible */ }
}

/** Toucher une notification : on garde le lien (RDV, chantier…) ; App.tsx l'ouvre via consumePendingNotificationNav, comme pour le push web. */
function stashNativeNav(url: string) {
  try { localStorage.setItem(NATIVE_NAV_KEY, JSON.stringify({ url, at: Date.now() })) } catch { /* stockage indisponible */ }
  // App.tsx relit la navigation en attente au focus de la fenêtre.
  try { window.dispatchEvent(new Event("focus")) } catch { /* ignoré */ }
}

function takeNativeNav(): string | null {
  try {
    const raw = localStorage.getItem(NATIVE_NAV_KEY)
    if (!raw) return null
    localStorage.removeItem(NATIVE_NAV_KEY)
    const data = JSON.parse(raw) as { url?: string; at?: number }
    if (!data.url || typeof data.at !== "number" || Date.now() - data.at > PENDING_NAV_TTL_MS) return null
    return data.url
  } catch {
    return null
  }
}

let tokenWaiters: Array<(r: PushActionResult) => void> = []
function settleTokenWaiters(r: PushActionResult) {
  const waiters = tokenWaiters
  tokenWaiters = []
  waiters.forEach((w) => w(r))
}

async function onNativeToken(value: string) {
  const token = String(value || "").trim().toLowerCase()
  if (!token) return
  const r = await pushApi({ action: "register_device", token, platform: "ios" })
  if (r.ok) {
    storeApnsToken(token)
    settleTokenWaiters({ ok: true })
  } else {
    settleTokenWaiters({ ok: false, error: r.error || "Inscription aux notifications impossible." })
  }
}

let nativeListeners: Promise<void> | null = null
/** Écouteurs posés une seule fois, dès le démarrage : un toucher sur une notification app fermée est retenu par le plugin jusqu'ici. */
function ensureNativeListeners(): Promise<void> {
  if (!nativeListeners) {
    nativeListeners = (async () => {
      const P = await nativePlugin()
      // Capacitor : si addListener échoue, la promesse renvoyée ne se termine jamais.
      // Sans délai, l'activation reste bloquée et le bouton reste sur « Envoi… ».
      await withTimeout(P.addListener("registration", (t) => { void onNativeToken(t.value) }).then(() => undefined), 4000, undefined)
      await withTimeout(P.addListener("registrationError", () => {
        settleTokenWaiters({ ok: false, error: "Cet iPhone n'a pas pu être enregistré pour les notifications. Réessaie dans un instant." })
      }).then(() => undefined), 4000, undefined)
      await withTimeout(P.addListener("pushNotificationActionPerformed", (action) => {
        const url = (action.notification?.data as { url?: unknown } | undefined)?.url
        if (typeof url === "string" && url) stashNativeNav(url)
      }).then(() => undefined), 4000, undefined)
    })().catch((e) => { nativeListeners = null; console.warn("[push] écouteurs natifs", e) })
  }
  return nativeListeners
}

/** Demande à iOS le jeton APNs et attend son enregistrement côté serveur. */
async function registerNative(): Promise<PushActionResult> {
  const P = await withTimeout(nativePlugin(), 4000, null)
  if (!P) return { ok: false, error: "Activation des notifications impossible." }
  return new Promise<PushActionResult>((resolve) => {
    let finished = false
    const done = (r: PushActionResult) => {
      if (finished) return
      finished = true
      window.clearTimeout(timer)
      tokenWaiters = tokenWaiters.filter((w) => w !== done)
      resolve(r)
    }
    const timer = window.setTimeout(() => {
      done({ ok: false, error: "Apple n'a pas répondu. Vérifie ta connexion et réessaie." })
    }, 15000)
    void withTimeout(ensureNativeListeners(), 5000, undefined).then(() => {
      if (finished) return
      tokenWaiters.push(done)
      P.register().catch(() => done({ ok: false, error: "Activation des notifications impossible." }))
    })
  })
}

type NativePushDetail = { permission?: string; token?: string; error?: string }

function nativePushHandler(): { postMessage: (value: string) => void } | null {
  try {
    const handler = (window as Window & { webkit?: { messageHandlers?: { aknoPush?: { postMessage: (value: string) => void } } } }).webkit?.messageHandlers?.aknoPush
    return handler ?? null
  } catch {
    return null
  }
}

/** Demande l'autorisation Apple par le pont natif, pour que la fenêtre « Autoriser » s'affiche même si le module JS ne répond pas. */
function enableViaNativeBridge(): Promise<PushActionResult> | null {
  const handler = nativePushHandler()
  if (!handler) return null
  return new Promise((resolve) => {
    let finished = false
    const done = (r: PushActionResult) => {
      if (finished) return
      finished = true
      window.clearTimeout(timer)
      window.removeEventListener("akno-native-push", onEvent as EventListener)
      resolve(r)
    }
    const timer = window.setTimeout(() => {
      done({ ok: false, error: "Apple n'a pas répondu. Vérifie ta connexion et réessaie." })
    }, 60000)
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<NativePushDetail>).detail || {}
      if (detail.error) {
        done({ ok: false, error: "Cet iPhone n'a pas pu être enregistré pour les notifications. Réessaie dans un instant." })
        return
      }
      if (detail.permission === "denied") {
        done({ ok: false, error: "Notifications refusées. Autorise-les dans Réglages iPhone › Notifications › Akno." })
        return
      }
      if (detail.token) {
        void onNativeToken(detail.token).then(() => {
          if (storedApnsToken()) done({ ok: true })
          else done({ ok: false, error: "Inscription aux notifications impossible." })
        })
      }
    }
    window.addEventListener("akno-native-push", onEvent as EventListener)
    try {
      handler.postMessage("enable")
    } catch {
      done({ ok: false, error: "Activation des notifications impossible." })
    }
  })
}

async function enableNativePush(): Promise<PushActionResult> {
  const bridged = enableViaNativeBridge()
  if (bridged) return bridged
  try {
    const user = await withTimeout(getAuthUser(), 8000, null)
    if (!user) return { ok: false, error: "Connecte-toi pour activer les notifications." }
    let perm = await withTimeout(nativePermission(), 8000, "unknown" as NativePerm)
    if (perm === "prompt" || perm === "unknown") {
      const plugin = await withTimeout(nativePlugin(), 4000, null)
      if (plugin) {
        const r = await withTimeout(
          plugin.requestPermissions().then(
            (value) => value,
            () => ({ receive: "unknown" }),
          ),
          60000,
          { receive: "unknown" },
        )
        if (r.receive === "granted") perm = "granted"
        else if (r.receive === "denied" && perm === "prompt") perm = "denied"
        else perm = "unknown"
      }
    }
    if (perm === "denied") {
      return { ok: false, error: "Notifications refusées. Autorise-les dans Réglages iPhone › Notifications › Akno." }
    }
    // Autorisé, ou contrôle impossible : on demande quand même le jeton Apple.
    // Les réglages iPhone peuvent être activés alors que ce contrôle a échoué.
    return await registerNative()
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Activation push impossible." }
  }
}

async function unregisterNativeDevice(accessToken?: string): Promise<boolean> {
  const token = storedApnsToken()
  if (!token) return true
  const r = await pushApi({ action: "unregister_device", token }, accessToken)
  if (r.ok) storeApnsToken("")
  return r.ok
}

/** À appeler une fois au démarrage (main.tsx). App native iOS : écouteurs + demande d'autorisation dès que le compte est
    connecté et l'onboarding terminé (même moment que le push web), puis enregistrement du jeton à chaque ouverture. */
let nativePushInstalled = false
export function installNativePush(): void {
  if (nativePushInstalled || !isNativeIos()) return
  nativePushInstalled = true
  void ensureNativeListeners()
  let doneFor = ""
  const consider = (session: { user?: { id: string; user_metadata?: Record<string, unknown> } } | null) => {
    const user = session?.user
    if (!user) { doneFor = ""; return }
    if (isOnboardingPending(user.user_metadata) || doneFor === user.id) return
    doneFor = user.id
    // Laisse l'écran d'accueil de l'app se poser avant la fenêtre d'iOS.
    window.setTimeout(() => {
      void (async () => {
        const perm = await nativePermission()
        if (perm === "denied") return
        const r = await enableNativePush()
        if (!r.ok) console.warn("[push] notifications natives", r.error)
      })()
    }, 1500)
  }
  void supabase.auth.getSession().then(({ data: { session } }) => consider(session))
  supabase.auth.onAuthStateChange((_event, session) => consider(session))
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
/** App native : le jeton APNs déjà reçu suffit à savoir que cet iPhone peut recevoir les notifications.
    Lecture synchrone, pour que les interrupteurs ne restent pas gris si le contrôle du module ne répond pas. */
export function nativePushAlreadyOn(): boolean {
  return isNativeIos() && !!storedApnsToken()
}

export async function pushDeviceState(): Promise<PushDeviceState> {
  if (isNativeIos()) {
    const perm = await withTimeout(nativePermission(), 2500, "unknown" as NativePerm)
    const token = storedApnsToken()
    return { supported: true, permission: perm === "granted" ? "granted" : perm === "denied" ? "denied" : "default", subscribed: perm !== "denied" && !!token }
  }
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
  if (isNativeIos()) {
    try { await unregisterNativeDevice(accessToken) } catch (e) { console.warn("[push] unsubscribeDeviceOnSignOut (natif)", e) }
    return
  }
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
  // AD-9 · app native : pas de Service Worker (les notifications natives passeront par APNs / FCM)
  if ((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) return
  try {
    await registerServiceWorker()
  } catch (e) {
    console.warn("[push] ensurePushServiceWorker", e)
  }
}

/** Lecture unique de l'URL notif stockée par le SW (cold start iOS). */
export async function consumePendingNotificationNav(): Promise<string | null> {
  const nativeUrl = takeNativeNav() // AD-104 · toucher une notification iOS native
  if (nativeUrl) return nativeUrl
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
  if (existing) {
    // Un abonnement créé avec une autre clé VAPID est refusé par Apple (403) sans jamais être supprimé : on le refait.
    const current = existing.options?.applicationServerKey
    const wanted = urlBase64ToUint8Array(publicKey)
    const same = !!current && current.byteLength === wanted.length && new Uint8Array(current).every((b, i) => b === wanted[i])
    if (same || !current) return existing
    try { await existing.unsubscribe() } catch { /* on tente quand même un nouvel abonnement */ }
  }

  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
  })
}

export type PushActionResult = { ok: true } | { ok: false; error: string }

/** Une fois la permission accordée : service worker, abonnement push et enregistrement côté serveur. */
async function completePushSubscription(): Promise<PushActionResult> {
  try {
    const user = await getAuthUser()
    if (!user) return { ok: false, error: "Connecte-toi pour activer les notifications." }
    const registration = await getPushRegistration()
    if (!registration) return { ok: false, error: "Impossible d'enregistrer le service worker." }
    const sub = await subscribeWithVapid(registration)
    await upsertPushSubscription(sub)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Activation push impossible." }
  }
}

export async function enablePush(): Promise<PushActionResult> {
  if (isNativeIos()) {
    // Garde-fou : même si un appel natif ne répond jamais, l'écran ne reste pas sur « Envoi… ».
    return withTimeout(enableNativePush(), 90000, { ok: false, error: "L'activation des notifications n'a pas abouti. Réessaie." })
  }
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
    return await completePushSubscription()
  } catch (e) {
    const message = e instanceof Error ? e.message : "Activation push impossible."
    return { ok: false, error: message }
  }
}

export async function disablePush(): Promise<PushActionResult> {
  if (isNativeIos()) {
    const ok = await unregisterNativeDevice().catch(() => false)
    return ok ? { ok: true } : { ok: false, error: "Désactivation push impossible." }
  }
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
  if (isNativeIos()) return // app native : installNativePush() s'en charge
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

/** Réinstallation de l'icône sur iOS : l'abonnement et la permission sont perdus (permission redevenue « default »)
    et aucun écran ne la redemandait, donc plus aucune notification (devis signé, appel, RDV…). Sans rien ajouter à
    l'interface : au premier toucher dans l'app installée et connectée, on déclenche la demande native d'iOS
    (elle exige un geste de l'utilisateur). Refus = on ne redemande plus ; réactivation dans Réglages › Réceptionniste › Notifications. */
export function installPushPromptOnFirstGesture(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return
  if (isNativeIos()) return // app native : installNativePush() s'en charge
  if (!("Notification" in window) || !("PushManager" in window) || !("serviceWorker" in navigator)) return
  if (Notification.permission !== "default") return
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true
  if (!standalone) return
  const events = ["touchend", "click"] as const
  const remove = () => events.forEach((ev) => document.removeEventListener(ev, onGesture, true))
  function onGesture() {
    if (Notification.permission !== "default") { remove(); return }
    if (!peekSessionUserId()) return // pas connecté : on attend le prochain toucher
    remove()
    let asked: Promise<NotificationPermission>
    try { asked = Promise.resolve(Notification.requestPermission()) } catch { return }
    void asked.then(async (permission) => {
      if (permission === "granted") await completePushSubscription()
    }).catch(() => undefined)
  }
  events.forEach((ev) => document.addEventListener(ev, onGesture, true))
}
