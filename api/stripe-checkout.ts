import Stripe from "stripe"
import { appUrl } from "./_lib/mail.js"
import {
  authed,
  bearer,
  header,
  isResult,
  nativeCors,
  parseBody,
  type ApiResult,
  type Headers,
  type Req,
  type Res,
} from "./_lib/http.js"

const CHECKOUT_PRICES = {
  standard: {
    mensuel: "price_1UjSN1HQlWBpKYwuArhBTgu5",
    annuel: "price_1UjSOVHQlWBpKYwuEPoWhF8L",
  },
  pro: {
    mensuel: "price_1UjSQrHQlWBpKYwuyGXW57Q7",
    annuel: "price_1UjSRFHQlWBpKYwuOVbntcmF",
  },
} as const

type CheckoutPlan = keyof typeof CHECKOUT_PRICES
type CheckoutPeriode = keyof (typeof CHECKOUT_PRICES)["standard"]

function env(name: string) {
  return (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env?.[name]
}

/** URLs de retour Checkout : APP_URL (via appUrl) en priorité. */
function requestOrigin(headers?: Headers): string {
  const fromAppUrl = appUrl().replace(/\/$/, "")
  if (fromAppUrl) return fromAppUrl
  const origin = header(headers, "origin")
  if (/^https?:\/\/[^/]+$/.test(origin)) return origin.replace(/\/$/, "")
  const host = header(headers, "host")
  if (host) return `https://${host}`.replace(/\/$/, "")
  return ""
}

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
  const stripeKey = (env("STRIPE_SECRET_KEY") || "").trim()
  if (!stripeKey) {
    return { status: 503, body: { error: "Paiement indisponible pour le moment." } }
  }

  const origin = requestOrigin(headers)
  if (!origin) {
    return { status: 503, body: { error: "URL de retour manquante." } }
  }

  const email = session.email
  if (!email) {
    return { status: 400, body: { error: "E-mail utilisateur manquant." } }
  }

  const stripe = new Stripe(stripeKey)
  const userId = session.userId
  const meta = {
    user_id: userId,
    plan,
    periode,
  }

  try {
    const checkoutSession = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer_email: email,
      client_reference_id: userId,
      line_items: [{ price: priceId, quantity: 1 }],
      metadata: meta,
      subscription_data: { metadata: meta },
      locale: "fr",
      success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?checkout=cancel`,
    })
    const url = checkoutSession.url
    if (!url) {
      return {
        status: 502,
        body: { error: "Impossible d'ouvrir le paiement." },
      }
    }
    return { status: 200, body: { url } }
  } catch {
    return { status: 502, body: { error: "Impossible d'ouvrir le paiement." } }
  }
}

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store")
  nativeCors(req.headers, res)
  if (req.method === "OPTIONS") {
    res.status(204).end()
    return
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Méthode non autorisée." })
    return
  }
  const { status, body } = await handleStripeCheckout(
    bearer(req.headers),
    req.body,
    req.headers,
  )
  res.status(status).json(body)
}