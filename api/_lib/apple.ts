/* App Store · abonnements achetés dans l'app iPhone (StoreKit 2, paiement Apple).
   Le web garde Stripe. Ici : vérification des transactions signées par Apple (JWS, chaîne x5c jusqu'à Apple Root CA G3),
   mise à jour de la même table subscriptions que Stripe (provider = 'apple') et des métadonnées du compte,
   notifications serveur App Store V2 (idempotentes sur notificationUUID) et numéro automatique (AD-128).
   Aucune clé d'API App Store n'est nécessaire : seule la signature Apple fait foi. */
import type { SupabaseClient } from "@supabase/supabase-js"
import type {
  JWSRenewalInfoDecodedPayload,
  JWSTransactionDecodedPayload,
  ResponseBodyV2DecodedPayload,
} from "@apple/app-store-server-library"
import { adminClient, env } from "./mail.js"
import { authed, isResult, parseBody, type ApiResult } from "./http.js"
import { reportError } from "./monitoring.js"
import { notifyArtisan } from "./push.js"

/* ─── Produits (App Store Connect, groupe « Akno ») ─── */

export type AppleProduct = { plan: "bureau" | "clients"; aknoPlan: "standard" | "pro"; interval: "month" | "year" }
export const APPLE_PRODUCTS: Record<string, AppleProduct> = {
  akno_standard_monthly: { plan: "bureau", aknoPlan: "standard", interval: "month" },
  akno_standard_yearly: { plan: "bureau", aknoPlan: "standard", interval: "year" },
  akno_pro_monthly: { plan: "clients", aknoPlan: "pro", interval: "month" },
  akno_pro_yearly: { plan: "clients", aknoPlan: "pro", interval: "year" },
}

/** Apple Root CA - G3 (DER, base64). SHA-256 : 63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79 */
const APPLE_ROOT_CA_G3 = "MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA=="

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STRIPE_LIVE = ["active", "trialing", "past_due", "unpaid", "incomplete"]

/* ─── Vérification des signatures Apple ─── */

export type AppleVerifier = {
  transaction(jws: string): Promise<JWSTransactionDecodedPayload>
  renewal(jws: string): Promise<JWSRenewalInfoDecodedPayload>
  notification(signedPayload: string): Promise<ResponseBodyV2DecodedPayload>
}

/** Lit le contenu d'un JWS SANS le vérifier : sert seulement à choisir le vérificateur (Production / Sandbox). */
export function peekJws(jws: string): Record<string, unknown> {
  try {
    const part = String(jws || "").split(".")[1] || ""
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>
  } catch {
    return {}
  }
}

/** APPLE_ENVIRONMENT = Production (défaut : Production ET Sandbox acceptés, la validation Apple et TestFlight passent par
    le Sandbox) ou Sandbox (Sandbox seulement). La Production exige APPLE_APP_APPLE_ID (identifiant numérique de l'app). */
export function acceptedEnvironments(): ("Production" | "Sandbox")[] {
  const mode = (env("APPLE_ENVIRONMENT") || "Production").trim().toLowerCase()
  return mode === "sandbox" ? ["Sandbox"] : ["Production", "Sandbox"]
}

let verifierPromise: Promise<AppleVerifier> | null = null

export function appleVerifier(): Promise<AppleVerifier> {
  if (!verifierPromise) {
    verifierPromise = (async (): Promise<AppleVerifier> => {
      // Import à la demande : le paiement Stripe ne charge jamais cette bibliothèque.
      const lib = await import("@apple/app-store-server-library")
      const roots = [Buffer.from(APPLE_ROOT_CA_G3, "base64")]
      const bundleId = (env("APPLE_BUNDLE_ID") || "com.akno.app").trim()
      const appAppleId = Number((env("APPLE_APP_APPLE_ID") || "").trim()) || undefined
      const accepted = acceptedEnvironments()
      const sandbox = accepted.includes("Sandbox") ? new lib.SignedDataVerifier(roots, false, lib.Environment.SANDBOX, bundleId) : null
      const production = accepted.includes("Production") && appAppleId
        ? new lib.SignedDataVerifier(roots, false, lib.Environment.PRODUCTION, bundleId, appAppleId)
        : null
      const pick = (environment: unknown) => {
        const v = environment === "Production" ? production : environment === "Sandbox" ? sandbox : null
        if (!v) throw new Error("Environnement App Store refusé : " + String(environment || "inconnu"))
        return v
      }
      return {
        transaction: (jws) => pick(peekJws(jws).environment).verifyAndDecodeTransaction(jws),
        renewal: (jws) => pick(peekJws(jws).environment).verifyAndDecodeRenewalInfo(jws),
        notification: (p) => pick((peekJws(p).data as Record<string, unknown> | undefined)?.environment).verifyAndDecodeNotification(p),
      }
    })().catch((e) => {
      verifierPromise = null
      throw e
    })
  }
  return verifierPromise
}

/* ─── État de l'abonnement déduit de la transaction Apple ─── */

export type AppleSubState = AppleProduct & {
  status: "active" | "past_due" | "unpaid" | "canceled"
  current_period_end: string | null
  /** null : inconnu (pas d'info de renouvellement), on garde la valeur enregistrée. */
  cancel_at_period_end: boolean | null
}

const iso = (ms: unknown) => (typeof ms === "number" && ms > 0 ? new Date(ms).toISOString() : null)

/** Même vocabulaire que Stripe (active / past_due / unpaid / canceled) pour réutiliser les droits existants :
    active et past_due (délai de grâce Apple) gardent le forfait, unpaid (relance de paiement) et canceled → Lite. */
export function appleSubState(tx: JWSTransactionDecodedPayload, renewal: JWSRenewalInfoDecodedPayload | undefined, now: Date): AppleSubState | null {
  const product = APPLE_PRODUCTS[String(tx.productId || "")]
  if (!product) return null
  const t = now.getTime()
  let status: AppleSubState["status"]
  if (tx.revocationDate) status = "canceled" // remboursement ou révocation (REFUND / REVOKE)
  else if (typeof tx.expiresDate === "number" && tx.expiresDate > t) status = "active"
  else if (typeof renewal?.gracePeriodExpiresDate === "number" && renewal.gracePeriodExpiresDate > t) status = "past_due"
  else if (renewal?.isInBillingRetryPeriod) status = "unpaid"
  else status = "canceled"
  return {
    ...product,
    status,
    current_period_end: iso(tx.expiresDate),
    cancel_at_period_end: renewal ? Number(renewal.autoRenewStatus) === 0 : null,
  }
}

/** Patch user_metadata (forfait affiché dans l'app), même logique que le webhook Stripe. */
export function appleMetadataPatch(st: AppleSubState): Record<string, unknown> {
  if (st.status === "canceled") return { plan: "lite", plan_statut: "annule", plan_fin: null }
  const patch: Record<string, unknown> = {
    plan: st.aknoPlan,
    plan_periode: st.interval === "year" ? "annuel" : "mensuel",
    plan_statut: st.status === "active" ? "actif" : "impaye",
  }
  if (st.cancel_at_period_end === true) patch.plan_fin = st.current_period_end
  else if (st.cancel_at_period_end === false) patch.plan_fin = null
  return patch
}

/** Numéro automatique : seulement pour un abonnement Apple réel (Production). Le Sandbox (validation Apple, TestFlight)
    donne le forfait mais n'achète pas de numéro Twilio, sauf APPLE_SANDBOX_PROVISION=1. */
export function appleProvisionAllowed(environment: unknown): boolean {
  return environment === "Production" || (env("APPLE_SANDBOX_PROVISION") || "").trim() === "1"
}

/* ─── Dépendances (injectables pour les tests) ─── */

type Session = { userId: string; email?: string }
export type AppleDeps = {
  sb: SupabaseClient
  verifier: () => Promise<AppleVerifier>
  mergeMeta: (artisanId: string, patch: Record<string, unknown>) => Promise<void>
  provision: (artisanId: string) => Promise<void>
  notify: (artisanId: string, payload: { title: string; body: string; url: string; tag?: string }) => Promise<unknown>
  auth: (authorization?: string) => Promise<Session | ApiResult>
  now: () => Date
}

async function mergeUserMetadata(artisanId: string, patch: Record<string, unknown>) {
  const admin = adminClient()
  const { data, error: readErr } = await admin.auth.admin.getUserById(artisanId)
  if (readErr || !data.user) throw new Error("Utilisateur introuvable.")
  const { error } = await admin.auth.admin.updateUserById(artisanId, { user_metadata: { ...(data.user.user_metadata || {}), ...patch } })
  if (error) throw new Error(error.message)
}

export function defaultAppleDeps(provision: (artisanId: string) => Promise<void>): AppleDeps {
  return {
    sb: adminClient(),
    verifier: appleVerifier,
    mergeMeta: mergeUserMetadata,
    provision,
    notify: (id, p) => notifyArtisan(id, p),
    auth: authed,
    now: () => new Date(),
  }
}

/* ─── Écriture en base ─── */

type SubRow = {
  artisan_id: string
  status?: string | null
  stripe_subscription_id?: string | null
  provider?: string | null
  apple_original_transaction_id?: string | null
  apple_signed_at?: string | null
  cancel_at_period_end?: boolean | null
}
const ROW_COLS = "artisan_id, status, stripe_subscription_id, provider, apple_original_transaction_id, apple_signed_at, cancel_at_period_end"

async function rowOf(sb: SupabaseClient, artisanId: string): Promise<SubRow | null> {
  const { data, error } = await sb.from("subscriptions").select(ROW_COLS).eq("artisan_id", artisanId).maybeSingle()
  if (error) throw new Error("subscriptions : " + error.message)
  return (data || null) as SubRow | null
}

async function artisanOfOriginal(sb: SupabaseClient, originalId: string): Promise<string> {
  if (!originalId) return ""
  const { data, error } = await sb.from("subscriptions").select("artisan_id").eq("apple_original_transaction_id", originalId).maybeSingle()
  if (error) throw new Error("subscriptions : " + error.message)
  return String((data as { artisan_id?: string } | null)?.artisan_id || "")
}

/** Abonnement Stripe encore en cours : on ne le remplace jamais par Apple (pas de double facturation). */
export function stripeLive(row: SubRow | null): boolean {
  return !!row?.stripe_subscription_id && row.provider !== "apple" && STRIPE_LIVE.includes(String(row.status || ""))
}

export type ApplyResult =
  | { ok: true; artisanId: string; plan: "lite" | "standard" | "pro"; status: string; skipped?: "stale" }
  | { ok: false; artisanId: string; error: "stripe_active" | "unknown_product" }

export async function applyAppleTransaction(
  deps: AppleDeps,
  input: { artisanId: string; tx: JWSTransactionDecodedPayload; renewal?: JWSRenewalInfoDecodedPayload; signedAt?: number },
): Promise<ApplyResult> {
  const { sb } = deps
  const { artisanId, tx, renewal } = input
  const st = appleSubState(tx, renewal, deps.now())
  if (!st) return { ok: false, artisanId, error: "unknown_product" }
  const originalId = String(tx.originalTransactionId || "")
  const row = await rowOf(sb, artisanId)
  if (stripeLive(row)) return { ok: false, artisanId, error: "stripe_active" }
  const sameSub = row?.provider === "apple" && row.apple_original_transaction_id === originalId
  const signedAt = input.signedAt || tx.signedDate || 0
  // Notifications reçues dans le désordre : une information plus ancienne n'écrase jamais une plus récente.
  if (sameSub && row?.apple_signed_at && signedAt && Date.parse(row.apple_signed_at) > signedAt) {
    return { ok: true, artisanId, plan: st.status === "canceled" || st.status === "unpaid" ? "lite" : st.aknoPlan, status: String(row.status || ""), skipped: "stale" }
  }
  const cancel = st.cancel_at_period_end ?? (sameSub ? !!row?.cancel_at_period_end : false)
  const { error } = await sb.from("subscriptions").upsert({
    artisan_id: artisanId,
    plan: st.plan,
    reception_option: true,
    status: st.status,
    trial_end: null,
    current_period_end: st.current_period_end,
    cancel_at_period_end: cancel,
    // Un ancien identifiant Stripe terminé ne doit plus faire croire à un abonnement Stripe.
    stripe_subscription_id: null,
    provider: "apple",
    apple_original_transaction_id: originalId || null,
    apple_product_id: String(tx.productId || ""),
    apple_environment: String(tx.environment || ""),
    apple_signed_at: iso(signedAt),
    updated_at: new Date().toISOString(),
  }, { onConflict: "artisan_id" })
  if (error) throw new Error("subscriptions : " + error.message)
  try {
    await deps.mergeMeta(artisanId, appleMetadataPatch({ ...st, cancel_at_period_end: cancel }))
  } catch (e) {
    // La table subscriptions reste la référence des droits ; on signale sans bloquer.
    await reportError(e, { route: "apple", step: "metadata", artisanId })
  }
  if (st.status === "active" && appleProvisionAllowed(tx.environment)) await deps.provision(artisanId)
  return { ok: true, artisanId, plan: st.status === "canceled" || st.status === "unpaid" ? "lite" : st.aknoPlan, status: st.status }
}

/* ─── POST /api/apple-verify : après un achat ou « Restaurer les achats » dans l'app ─── */

export async function handleAppleVerify(authorization: string | undefined, body: unknown, deps: AppleDeps): Promise<ApiResult> {
  const session = await deps.auth(authorization)
  if (isResult(session)) return session
  const userId = session.userId
  const input = parseBody(body)
  const list = (Array.isArray(input.transactions) ? input.transactions : [input.jws])
    .filter((x): x is string => typeof x === "string" && x.length > 20 && x.length < 20_000)
    .slice(0, 20)
  if (!list.length) return { status: 200, body: { ok: true, restored: 0 } }

  let verifier: AppleVerifier
  try {
    verifier = await deps.verifier()
  } catch (e) {
    await reportError(e, { route: "apple-verify", step: "verifier" })
    return { status: 503, body: { error: "Vérification App Store indisponible pour le moment." } }
  }
  const txs: JWSTransactionDecodedPayload[] = []
  for (const jws of list) {
    try {
      txs.push(await verifier.transaction(jws))
    } catch {
      /* signature invalide ou environnement refusé : ignorée */
    }
  }
  if (!txs.length) return { status: 400, body: { error: "Achat App Store invalide." } }
  const known = txs.filter((t) => APPLE_PRODUCTS[String(t.productId || "")])
  if (!known.length) return { status: 200, body: { ok: true, restored: 0 } }
  // appAccountToken = identifiant du compte Akno passé à l'achat : un achat lié à un autre compte est refusé.
  const mine = known.filter((t) => !t.appAccountToken || String(t.appAccountToken).toLowerCase() === userId.toLowerCase())
  if (!mine.length) return { status: 403, body: { error: "Cet abonnement App Store est lié à un autre compte Akno." } }
  // La transaction la plus récente (expiration la plus lointaine) fait foi.
  mine.sort((a, b) => (b.expiresDate || 0) - (a.expiresDate || 0) || (b.signedDate || 0) - (a.signedDate || 0))
  const tx = mine[0]
  const owner = await artisanOfOriginal(deps.sb, String(tx.originalTransactionId || ""))
  if (owner && owner !== userId) return { status: 409, body: { error: "Cet abonnement App Store est déjà utilisé par un autre compte Akno." } }

  const r = await applyAppleTransaction(deps, { artisanId: userId, tx })
  if (!r.ok) {
    if (r.error === "stripe_active") {
      await reportError(new Error("Achat App Store alors qu'un abonnement Stripe est actif (double facturation possible)"), { route: "apple-verify", artisanId: userId, originalTransactionId: tx.originalTransactionId })
      return { status: 409, body: { error: "Tu as déjà un abonnement actif souscrit sur le web.", stripe: true } }
    }
    return { status: 200, body: { ok: true, restored: 0 } }
  }
  return { status: 200, body: { ok: true, restored: 1, plan: r.plan, status: r.status } }
}

/* ─── POST /api/apple-notifications : App Store Server Notifications V2 ─── */

const HANDLED = new Set([
  "SUBSCRIBED", "DID_RENEW", "DID_CHANGE_RENEWAL_PREF", "DID_CHANGE_RENEWAL_STATUS", "DID_FAIL_TO_RENEW",
  "EXPIRED", "GRACE_PERIOD_EXPIRED", "REFUND", "REVOKE", "REFUND_REVERSED", "RENEWAL_EXTENDED", "OFFER_REDEEMED",
])

async function claimNotification(sb: SupabaseClient, row: Record<string, unknown>): Promise<"new" | "duplicate" | "untracked"> {
  const { error } = await sb.from("apple_notifications").insert(row)
  if (!error) return "new"
  if ((error as { code?: string }).code === "23505") return "duplicate"
  // Table absente (migration non passée) : on traite quand même, le traitement est idempotent (état recalculé).
  console.error("[apple] notifications non journalisées :", error.message)
  return "untracked"
}

export async function handleAppleNotification(raw: string, deps: AppleDeps): Promise<ApiResult> {
  const signedPayload = String(parseBody(raw).signedPayload || "")
  if (!signedPayload) return { status: 400, body: { error: "signedPayload manquant." } }
  let payload: ResponseBodyV2DecodedPayload
  try {
    payload = await (await deps.verifier()).notification(signedPayload)
  } catch (e) {
    console.error("[apple] notification refusée :", e instanceof Error ? e.message : e)
    return { status: 400, body: { error: "Signature App Store invalide." } }
  }
  const type = String(payload.notificationType || "")
  const subtype = String(payload.subtype || "")
  const uuid = String(payload.notificationUUID || "")
  if (type === "TEST") return { status: 200, body: { ok: true, test: true } }
  const data = payload.data
  if (!HANDLED.has(type) || !data?.signedTransactionInfo) return { status: 200, body: { ok: true, ignored: type } }

  const claim = uuid
    ? await claimNotification(deps.sb, { notification_uuid: uuid, notification_type: type, subtype: subtype || null, environment: String(data.environment || "") || null })
    : "untracked"
  if (claim === "duplicate") return { status: 200, body: { ok: true, duplicate: true } }

  try {
    const verifier = await deps.verifier()
    const tx = await verifier.transaction(data.signedTransactionInfo)
    const renewal = data.signedRenewalInfo ? await verifier.renewal(data.signedRenewalInfo) : undefined
    const originalId = String(tx.originalTransactionId || "")
    // Compte : d'abord le lien déjà enregistré (originalTransactionId), sinon l'appAccountToken passé à l'achat.
    let artisanId = await artisanOfOriginal(deps.sb, originalId)
    if (!artisanId) {
      const token = String(tx.appAccountToken || "").toLowerCase()
      if (UUID_RE.test(token)) {
        const { data: a } = await deps.sb.from("artisans").select("id").eq("id", token).maybeSingle()
        if (a) artisanId = token
      }
    }
    if (claim === "new" && originalId) await deps.sb.from("apple_notifications").update({ original_transaction_id: originalId }).eq("notification_uuid", uuid)
    if (!artisanId) return { status: 200, body: { ok: true, ignored: "artisan inconnu" } }

    const r = await applyAppleTransaction(deps, { artisanId, tx, renewal, signedAt: payload.signedDate })
    if (!r.ok && r.error === "stripe_active") {
      await reportError(new Error("Notification App Store pour un compte avec abonnement Stripe actif"), { route: "apple-notify", artisanId, type })
    }
    if (type === "DID_FAIL_TO_RENEW") {
      await deps.notify(artisanId, {
        title: "Paiement App Store refusé",
        body: "Mets à jour ton moyen de paiement dans les réglages de ton compte Apple pour garder ton forfait.",
        url: "/",
        tag: "billing",
      })
    }
    return { status: 200, body: { ok: true, type, subtype: subtype || undefined, ...(r.ok ? { plan: r.plan, status: r.status } : { error: r.error }) } }
  } catch (e) {
    // Apple renverra la notification : on libère l'identifiant pour la retraiter.
    if (claim === "new") {
      try { await deps.sb.from("apple_notifications").delete().eq("notification_uuid", uuid) } catch { /* ignoré */ }
    }
    console.error("[apple] notification", type, e instanceof Error ? e.message : e)
    await reportError(e, { route: "apple-notify", type, uuid })
    return { status: 500, body: { error: "Traitement impossible." } }
  }
}
