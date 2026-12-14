import Stripe from "stripe"
import { markPaidFromStripe } from "./_lib/chain.js"
import { adminClient, appUrl, env } from "./_lib/mail.js"
import {
  authed,
  bearer,
  header,
  headersOf,
  isResult,
  jsonResponse,
  nativeCors,
  parseBody,
  readRawNode,
  type ApiResult,
  type Headers,
  type Req,
  type Res,
} from "./_lib/http.js"
import { ensureDefaultPaymentMethod, syncSubscription } from "./_lib/stripeSync.js"
import { AKNO_CHECKOUT_PRICES, planFromPrices, stripe as stripeRest } from "./_lib/stripe.js"
import { notifyArtisan } from "./_lib/push.js"
import { reportError } from "./_lib/monitoring.js"

export const config = { api: { bodyParser: false } }

/* ─── Checkout (onboarding forfaits) ─── */

const CHECKOUT_PRICES = AKNO_CHECKOUT_PRICES

type CheckoutPlan = keyof typeof CHECKOUT_PRICES
type CheckoutPeriode = keyof (typeof CHECKOUT_PRICES)["standard"]

function stripeEnv(name: string) {
  return (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env?.[name]
}

function requestOrigin(headers?: Headers): string {
  const fromAppUrl = appUrl().replace(/\/$/, "")
  if (fromAppUrl) return fromAppUrl
  const origin = header(headers, "origin")
  if (/^https?:\/\/[^/]+$/.test(origin)) return origin.replace(/\/$/, "")
  const host = header(headers, "host")
  if (host) return `https://${host}`.replace(/\/$/, "")
  return ""
}

/** Statuts Stripe considérés comme un abonnement en cours (un second abonnement est refusé). */
const ACTIVE_SUB_STATUSES = ["active", "trialing", "past_due", "unpaid", "incomplete"]

function isCheckoutPlan(v: unknown): v is CheckoutPlan {
  return v === "standard" || v === "pro"
}

function isCheckoutPeriode(v: unknown): v is CheckoutPeriode {
  return v === "mensuel" || v === "annuel"
}

export async function handleStripeCheckout(
  authorization: string | undefined,
  body: unknown,
  headers?: Headers,
): Promise<ApiResult> {
  const session = await authed(authorization)
  if (isResult(session)) return session

  const input = parseBody(body)
  const plan = input.plan
  const periode = input.periode
  if (!isCheckoutPlan(plan) || !isCheckoutPeriode(periode)) {
    return { status: 400, body: { error: "Forfait ou période invalide." } }
  }

  const priceId = CHECKOUT_PRICES[plan][periode]
  const stripeKey = (stripeEnv("STRIPE_SECRET_KEY") || "").trim()
  if (!stripeKey) {
    return { status: 503, body: { error: "Paiement indisponible pour le moment." } }
  }

  const origin = requestOrigin(headers)
  if (!origin) {
    return { status: 503, body: { error: "URL de retour manquante." } }
  }

  const email = session.email
  if (!email) {
    return { status: 400, body: { error: "Ton compte n'a pas d'adresse e-mail." } }
  }

  const userId = session.userId
  const meta = {
    user_id: userId,
    plan,
    periode,
  }

  let admin: ReturnType<typeof adminClient>
  try {
    admin = adminClient()
  } catch {
    return { status: 503, body: { error: "Paiement indisponible pour le moment." } }
  }

  // AD-51 · Un seul abonnement par compte : si un abonnement payant est déjà actif, on renvoie vers le portail Stripe
  // (changement de forfait Standard ↔ Pro, carte, résiliation) au lieu d'en créer un second.
  const { data: sub } = await admin
    .from("subscriptions")
    .select("stripe_customer_id, stripe_subscription_id, status")
    .eq("artisan_id", userId)
    .maybeSingle()
  const subRow = (sub || null) as { stripe_customer_id?: string | null; stripe_subscription_id?: string | null; status?: string | null } | null
  if (subRow?.stripe_subscription_id && ACTIVE_SUB_STATUSES.includes(String(subRow.status || ""))) {
    return {
      status: 409,
      body: { error: "Tu as déjà un abonnement actif. Change de forfait depuis le portail Stripe (Compte › Abonnement).", portal: true },
    }
  }

  // AD-51 · Réutilise le client Stripe existant (table subscriptions, sinon métadonnées) : plus de doublon de client.
  let customer = String(subRow?.stripe_customer_id || "").trim()
  if (!customer) {
    try {
      const { data: u } = await admin.auth.admin.getUserById(userId)
      customer = String(((u?.user?.user_metadata || {}) as Record<string, unknown>).stripe_customer_id || "").trim()
    } catch {
      customer = ""
    }
  }
  if (!customer) {
    const c = await stripeRest("POST", "/customers", {
      email,
      preferred_locales: ["fr"],
      metadata: { artisan_id: userId },
    })
    if (!c.ok || !c.data.id) {
      return { status: 502, body: { error: "Impossible d'ouvrir le paiement. Réessaie dans quelques minutes." } }
    }
    customer = String(c.data.id)
    await admin
      .from("subscriptions")
      .upsert({ artisan_id: userId, stripe_customer_id: customer, updated_at: new Date().toISOString() }, { onConflict: "artisan_id" })
  }

  const s = await stripeRest("POST", "/checkout/sessions", {
    mode: "subscription",
    customer,
    client_reference_id: userId,
    line_items: [{ price: priceId, quantity: 1 }],
    metadata: meta,
    subscription_data: { metadata: meta },
    locale: "fr",
    allow_promotion_codes: true,
    success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/?checkout=cancel`,
  })
  const url = s.ok ? String(s.data.url || "") : ""
  if (!url) {
    return { status: 502, body: { error: "Impossible d'ouvrir le paiement. Réessaie dans quelques minutes." } }
  }
  return { status: 200, body: { url } }
}

/* ─── Webhook ─── */

type UserMetadata = Record<string, unknown>

function stripeKey() {
  return (env("STRIPE_SECRET_KEY") || "").trim()
}

function webhookSecrets(): string[] {
  return [
    (env("STRIPE_WEBHOOK_SECRET") || "").trim(),
    (env("STRIPE_CONNECT_WEBHOOK_SECRET") || "").trim(),
  ].filter(Boolean)
}

function isOnboardingPlan(plan: string) {
  return plan === "standard" || plan === "pro"
}

function isOnboardingMeta(meta: Record<string, string>) {
  return !!meta.user_id && isOnboardingPlan(meta.plan)
}

function subscriptionUserId(sub: Stripe.Subscription): string {
  const meta = (sub.metadata || {}) as Record<string, string>
  return meta.user_id || ""
}

function planStatutFromSubscriptionStatus(status: string): string {
  if (status === "active" || status === "trialing") return "actif"
  if (status === "past_due" || status === "unpaid") return "impaye"
  if (status === "canceled") return "annule"
  return "impaye"
}

function periodEndIso(sec: number | null | undefined): string | null {
  if (typeof sec !== "number" || sec <= 0) return null
  return new Date(sec * 1000).toISOString()
}

async function mergeUserMetadata(
  userId: string,
  patch: UserMetadata,
): Promise<void> {
  const admin = adminClient()
  const { data, error: readErr } = await admin.auth.admin.getUserById(userId)
  if (readErr || !data.user) throw new Error("Utilisateur introuvable.")
  const existing = (data.user.user_metadata || {}) as UserMetadata
  const { error } = await admin.auth.admin.updateUserById(userId, {
    user_metadata: { ...existing, ...patch },
  })
  if (error) throw new Error(error.message)
}

function constructStripeEvent(
  stripe: Stripe,
  raw: string,
  signature: string,
): Stripe.Event {
  const secrets = webhookSecrets()
  if (!secrets.length) throw new Error("missing webhook secret")
  let last: unknown
  for (const secret of secrets) {
    try {
      return stripe.webhooks.constructEvent(raw, signature, secret)
    } catch (e) {
      last = e
    }
  }
  throw last instanceof Error ? last : new Error("Signature invalide.")
}

function safeStripeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : "erreur"
  return raw
    .replace(/sk_(?:live|test)_[A-Za-z0-9]+/g, "[secret]")
    .replace(/whsec_[A-Za-z0-9]+/g, "[secret]")
}

function resolveOnboardingUserId(session: Stripe.Checkout.Session): string {
  const fromRef = String(session.client_reference_id || "").trim()
  if (fromRef) return fromRef
  const meta = (session.metadata || {}) as Record<string, string>
  return String(meta.user_id || "").trim()
}

function onboardingPatchFromCheckoutSession(
  session: Stripe.Checkout.Session,
): UserMetadata {
  const meta = (session.metadata || {}) as Record<string, string>
  const periode = meta.periode === "annuel" ? "annuel" : "mensuel"
  const customerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer?.id
  const subscriptionId =
    typeof session.subscription === "string"
      ? session.subscription
      : session.subscription?.id
  return {
    plan: meta.plan,
    plan_periode: periode,
    plan_statut: "actif",
    onboarding_pending: false,
    onboarding_step: null,
    ...(customerId ? { stripe_customer_id: customerId } : {}),
    ...(subscriptionId ? { stripe_subscription_id: subscriptionId } : {}),
  }
}

async function activateOnboardingFromCheckoutSession(
  userId: string,
  session: Stripe.Checkout.Session,
): Promise<void> {
  const meta = (session.metadata || {}) as Record<string, string>
  if (!isOnboardingPlan(meta.plan)) {
    throw new Error("Metadata forfait onboarding invalide.")
  }
  await mergeUserMetadata(userId, onboardingPatchFromCheckoutSession(session))
}

async function onOnboardingCheckoutCompleted(
  session: Stripe.Checkout.Session,
  eventId: string,
): Promise<boolean> {
  const meta = (session.metadata || {}) as Record<string, string>
  if (!isOnboardingPlan(meta.plan)) return false

  const userId = resolveOnboardingUserId(session)
  if (!userId) {
    console.error(
      `stripe webhook checkout.session.completed: utilisateur introuvable (event ${eventId})`,
    )
    return false
  }

  try {
    await activateOnboardingFromCheckoutSession(userId, session)
    // Table subscriptions (droits serveur : réceptionniste, minutes) alimentée dès le paiement.
    const subId =
      typeof session.subscription === "string"
        ? session.subscription
        : session.subscription?.id
    if (subId) {
      try {
        await syncSubscription(subId, userId)
      } catch (e) {
        console.error(`stripe webhook: synchro abonnement onboarding impossible (event ${eventId}): ${safeStripeError(e)}`)
      }
    }
    return true
  } catch (e) {
    console.error(
      `stripe webhook checkout.session.completed: activation impossible (event ${eventId}): ${safeStripeError(e)}`,
    )
    throw e
  }
}

async function onOnboardingSubscriptionUpdated(
  sub: Stripe.Subscription,
): Promise<void> {
  const userId = subscriptionUserId(sub)
  if (!userId) return
  const meta = (sub.metadata || {}) as Record<string, string>
  if (!isOnboardingMeta(meta)) return

  const patch: UserMetadata = {
    plan_statut: planStatutFromSubscriptionStatus(sub.status),
  }
  // AD-51 · Changement Standard ↔ Pro fait dans le portail Stripe : le forfait affiché suit le prix réel.
  const prices = (sub.items?.data || []).map((i) => String(i.price?.id || ""))
  const fromPrices = planFromPrices(prices).plan
  if (fromPrices) patch.plan = fromPrices === "clients" ? "pro" : "standard"
  const endIso = periodEndIso(sub.current_period_end)
  if (sub.cancel_at_period_end && endIso) {
    patch.plan_fin = endIso
  } else if (!sub.cancel_at_period_end) {
    patch.plan_fin = null
  }

  await mergeUserMetadata(userId, patch)
}

async function onOnboardingSubscriptionDeleted(
  sub: Stripe.Subscription,
): Promise<void> {
  const userId = subscriptionUserId(sub)
  if (!userId) return
  const meta = (sub.metadata || {}) as Record<string, string>
  if (!isOnboardingMeta(meta)) return

  await mergeUserMetadata(userId, {
    plan: "lite",
    plan_statut: "annule",
  })
}

async function onOnboardingInvoicePaymentFailed(
  invoice: Stripe.Invoice,
): Promise<void> {
  const subRef = invoice.subscription
  const subId =
    typeof subRef === "string" ? subRef : subRef?.id || ""
  if (!subId) return

  const stripe = new Stripe(stripeKey())
  const sub = await stripe.subscriptions.retrieve(subId)
  const userId = subscriptionUserId(sub)
  if (!userId) return
  const meta = (sub.metadata || {}) as Record<string, string>
  if (!isOnboardingMeta(meta)) return

  await mergeUserMetadata(userId, { plan_statut: "impaye" })
}

function isOnboardingCheckoutSession(session: Stripe.Checkout.Session) {
  const meta = (session.metadata || {}) as Record<string, string>
  return !!resolveOnboardingUserId(session) && isOnboardingPlan(meta.plan)
}

export async function handleStripeConfirm(
  authorization: string | undefined,
  body: unknown,
): Promise<ApiResult> {
  const session = await authed(authorization)
  if (isResult(session)) return session

  const input = parseBody(body)
  const sessionId =
    typeof input.session_id === "string" ? input.session_id.trim() : ""
  if (!sessionId) {
    return { status: 400, body: { error: "session_id requis." } }
  }

  const stripeKey = (stripeEnv("STRIPE_SECRET_KEY") || "").trim()
  if (!stripeKey) {
    return { status: 503, body: { error: "Paiement indisponible pour le moment." } }
  }

  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
    return { status: 400, body: { error: "Session de paiement invalide." } }
  }
  try {
    const r = await stripeRest("GET", `/checkout/sessions/${sessionId}`)
    if (!r.ok) return { status: 404, body: { error: "Session de paiement introuvable." } }
    const checkoutSession = r.data as unknown as Stripe.Checkout.Session
    const refId = String(checkoutSession.client_reference_id || "").trim()
    if (refId !== session.userId) {
      return { status: 403, body: { error: "Session non autorisée." } }
    }
    // AD-51 · Paiement réellement encaissé (ou rien à payer, ex. code promo 100 %) avant d'activer le forfait.
    const paid = checkoutSession.payment_status === "paid" || checkoutSession.payment_status === "no_payment_required"
    if (checkoutSession.status !== "complete" || !paid) {
      return { status: 402, body: { error: "Paiement non finalisé.", plan_statut: "paiement_en_attente" } }
    }
    await activateOnboardingFromCheckoutSession(session.userId, checkoutSession)
    // Droits serveur (table subscriptions) synchronisés tout de suite, sans attendre le webhook.
    const subId = typeof checkoutSession.subscription === "string" ? checkoutSession.subscription : checkoutSession.subscription?.id
    if (subId) {
      try {
        await syncSubscription(subId, session.userId)
      } catch (e) {
        await reportError(e, { route: "stripe-confirm", action: "sync" })
      }
    }
    const meta = (checkoutSession.metadata || {}) as Record<string, string>
    return { status: 200, body: { plan_statut: "actif", plan: meta.plan || null } }
  } catch {
    return { status: 502, body: { error: "Activation impossible. Réessaie dans un instant." } }
  }
}

export async function handleStripeWebhook(
  raw: string,
  signature: string,
): Promise<ApiResult> {
  if (!stripeKey() || !webhookSecrets().length) {
    return { status: 503, body: { error: "Stripe n'est pas configuré." } }
  }
  if (!signature) {
    return { status: 400, body: { error: "Signature invalide." } }
  }

  const stripe = new Stripe(stripeKey())
  let event: Stripe.Event
  try {
    event = constructStripeEvent(stripe, raw, signature)
  } catch (e) {
    console.error(
      `stripe webhook: signature invalide: ${safeStripeError(e)}`,
    )
    return { status: 400, body: { error: "Signature invalide." } }
  }

  const obj = event.data.object

  try {
    const factureMeta = ((obj as Stripe.Checkout.Session).metadata ||
      {}) as Record<string, string>
    if (
      factureMeta.akno_facture_id &&
      (event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded")
    ) {
      const session = obj as Stripe.Checkout.Session
      if (
        event.type === "checkout.session.completed" &&
        session.payment_status !== "paid"
      ) {
        return { status: 200, body: { ok: true, pending: true } }
      }
      const r = await markPaidFromStripe(
        adminClient(),
        obj as unknown as Record<string, unknown>,
        (event as { account?: string }).account,
      )
      if ("paid" in r && r.paid) {
        await notifyArtisan(
          String(r.artisan),
          {
            title: "Facture payée",
            body: `${r.numero} réglée en ligne`,
            url: "/factures",
            tag: `facture-${r.paid}`,
            kind: "devis",
          },
          1,
        )
      }
      return { status: 200, body: { ok: true, ...r } }
    }

    switch (event.type) {
      case "checkout.session.completed": {
        const session = obj as Stripe.Checkout.Session
        if (isOnboardingCheckoutSession(session)) {
          await onOnboardingCheckoutCompleted(session, event.id)
          return { status: 200, body: { ok: true, onboarding: true } }
        }
        const artisan = String(
          session.client_reference_id ||
            ((session.metadata || {}) as Record<string, string>).artisan_id ||
            "",
        )
        if (artisan && session.customer) {
          const customerId =
            typeof session.customer === "string"
              ? session.customer
              : session.customer.id
          await adminClient()
            .from("subscriptions")
            .upsert(
              {
                artisan_id: artisan,
                stripe_customer_id: customerId,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "artisan_id" },
            )
        }
        const subId =
          typeof session.subscription === "string"
            ? session.subscription
            : session.subscription?.id
        if (subId) {
          const res = await syncSubscription(subId, artisan)
          await ensureDefaultPaymentMethod(subId)
          return { status: 200, body: { ok: true, ...res } }
        }
        return { status: 200, body: { ok: true } }
      }
      case "customer.subscription.updated": {
        const sub = obj as Stripe.Subscription
        if (isOnboardingMeta((sub.metadata || {}) as Record<string, string>)) {
          await onOnboardingSubscriptionUpdated(sub)
        }
        return {
          status: 200,
          body: { ok: true, ...(await syncSubscription(sub.id)) },
        }
      }
      case "customer.subscription.created":
      case "customer.subscription.trial_will_end":
        return {
          status: 200,
          body: {
            ok: true,
            ...(await syncSubscription(String((obj as Stripe.Subscription).id))),
          },
        }
      case "customer.subscription.deleted": {
        const sub = obj as Stripe.Subscription
        if (isOnboardingMeta((sub.metadata || {}) as Record<string, string>)) {
          await onOnboardingSubscriptionDeleted(sub)
        }
        return {
          status: 200,
          body: { ok: true, ...(await syncSubscription(sub.id)) },
        }
      }
      case "invoice.payment_failed": {
        const invoice = obj as Stripe.Invoice
        await onOnboardingInvoicePaymentFailed(invoice)
        const subRef = invoice.subscription
        const subId =
          typeof subRef === "string" ? subRef : subRef?.id || ""
        const res = subId ? await syncSubscription(subId) : {}
        if ("artisanId" in res && res.artisanId) {
          await notifyArtisan(
            String(res.artisanId),
            {
              title: "Paiement Akno refusé",
              body: "Mets à jour ta carte dans Compte › Abonnement pour garder ton forfait.",
              url: "/?billing=portal",
              tag: "billing",
            },
          )
        }
        return { status: 200, body: { ok: true } }
      }
      case "invoice.paid": {
        const invoice = obj as Stripe.Invoice
        const subRef = invoice.subscription
        const subId =
          typeof subRef === "string" ? subRef : subRef?.id || ""
        const res = subId ? await syncSubscription(subId) : {}
        return { status: 200, body: { ok: true, ...res } }
      }
      default:
        return { status: 200, body: { ok: true, ignored: event.type } }
    }
  } catch (e) {
    console.error(
      `stripe webhook error (event ${event.id}, ${event.type}): ${safeStripeError(e)}`,
    )
    await reportError(e, {
      route: "stripe-webhook",
      type: event.type,
      id: event.id,
    })
    return { status: 500, body: { error: "Traitement impossible." } }
  }
}

/* ─── Handler unique ─── */

function actionOf(req: {
  query?: Record<string, string | string[] | undefined>
  url?: string
}): string {
  const q = req.query?.action
  if (q !== undefined) {
    return Array.isArray(q) ? q[0] || "" : q
  }
  if (req.url) {
    try {
      return new URL(req.url, "http://localhost").searchParams.get("action") || ""
    } catch {
      return ""
    }
  }
  return ""
}

function signatureFromHeaders(headers: Headers) {
  return header(headers, "stripe-signature")
}

async function readRawBody(req: Req): Promise<string> {
  const body = req.body
  if (typeof body === "string") return body
  if (body instanceof Uint8Array) {
    return new TextDecoder().decode(body)
  }
  return readRawNode(req as Parameters<typeof readRawNode>[0])
}

async function routeCheckout(
  raw: string,
  req: Req,
  res: Res,
): Promise<void> {
  nativeCors(req.headers, res)
  if (req.method === "OPTIONS") {
    res.status(204).end()
    return
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Méthode non autorisée." })
    return
  }
  const parsed = raw.trim() ? parseBody(raw) : {}
  const { status, body } = await handleStripeCheckout(
    bearer(req.headers),
    parsed,
    req.headers,
  )
  res.status(status).json(body)
}

async function routeConfirm(raw: string, req: Req, res: Res): Promise<void> {
  nativeCors(req.headers, res)
  if (req.method === "OPTIONS") {
    res.status(204).end()
    return
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Méthode non autorisée." })
    return
  }
  const parsed = raw.trim() ? parseBody(raw) : {}
  const { status, body } = await handleStripeConfirm(
    bearer(req.headers),
    parsed,
  )
  res.status(status).json(body)
}

async function routeWebhook(raw: string, req: Req, res: Res): Promise<void> {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Méthode non autorisée." })
    return
  }
  const { status, body } = await handleStripeWebhook(
    raw,
    signatureFromHeaders(req.headers),
  )
  res.status(status).json(body)
}

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store")
  const action = actionOf(req)
  const raw = await readRawBody(req)

  if (action === "checkout") {
    await routeCheckout(raw, req, res)
    return
  }
  if (action === "webhook") {
    await routeWebhook(raw, req, res)
    return
  }
  if (action === "confirm") {
    await routeConfirm(raw, req, res)
    return
  }
  res.status(404).json({ error: "Action inconnue." })
}

export async function POST(request: Request) {
  const url = new URL(request.url)
  const action = url.searchParams.get("action") || ""
  const raw = await request.text()
  const headers = headersOf(request)

  if (action === "webhook") {
    const { status, body } = await handleStripeWebhook(
      raw,
      signatureFromHeaders(headers),
    )
    return jsonResponse(status, body)
  }
  if (action === "checkout") {
    const parsed = raw.trim() ? parseBody(raw) : {}
    const { status, body } = await handleStripeCheckout(
      header(headers, "authorization") || undefined,
      parsed,
      headers,
    )
    return jsonResponse(status, body)
  }
  if (action === "confirm") {
    const parsed = raw.trim() ? parseBody(raw) : {}
    const { status, body } = await handleStripeConfirm(
      header(headers, "authorization") || undefined,
      parsed,
    )
    return jsonResponse(status, body)
  }
  return jsonResponse(404, { error: "Action inconnue." })
}

export function GET() {
  return jsonResponse(405, { error: "Méthode non autorisée." })
}