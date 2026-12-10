import { adminClient, env, escapeHtml } from "./mail.js"
import { toE164 } from "./sms.js"
import { timingSafeEqual } from "./http.js"

/* update56 · Helpers purs (testés par scripts/test-twilio.ts) pour les vrais appels :
   Twilio → /api/twilio-voice → TwiML <Connect><Stream> → relais voice-bridge → xAI Grok Voice. */

export const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`
export const say = (t: string) => `<Say language="fr-FR" voice="Polly.Lea">${escapeHtml(t)}</Say>`

/** Message vocal poli puis raccroche (hors forfait, numéro inconnu, panne). */
export function sayHangup(text: string) {
  return xml(`${say(text)}<Hangup/>`)
}

/** Messagerie vocale (enregistrement sur /api/twilio?event=voicemail). */
export function voicemail(base: string, company: string) {
  const entreprise = company.trim() || "votre artisan"
  const text = `Bonjour, vous êtes bien chez ${entreprise}. Nous ne pouvons pas vous répondre pour le moment. Laissez votre message après le bip, nous vous rappellerons.`
  return xml(
    `${say(text)}<Record maxLength="120" playBeep="true" timeout="5" action="${escapeHtml(`${base}/api/twilio?event=voicemail`)}" />${say("Nous n'avons pas reçu de message. Au revoir.")}`,
  )
}

/** Fait sonner un numéro (portable de l'artisan) puis revient sur action. Jamais de relais IA. */
export function dialNumberTwiml(to: string, opts: { callerId: string; action: string; timeout?: number }) {
  const t = Math.min(30, Math.max(5, Number(opts.timeout) || 25))
  return xml(`<Dial timeout="${t}" answerOnBridge="true" callerId="${escapeHtml(opts.callerId)}" action="${escapeHtml(opts.action)}"><Number>${escapeHtml(to)}</Number></Dial>`)
}

async function hmacHex(secret: string, data: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data))
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("")
}

/** Jeton court (2 min) prouvant au relais que le flux vient bien de notre webhook. */
export async function signBridgeToken(secret: string, artisanId: string, callSid: string, exp: number) {
  return hmacHex(secret, `${artisanId}.${callSid}.${exp}`)
}

export async function verifyBridgeToken(secret: string, artisanId: string, callSid: string, exp: number, token: string, now = Date.now()) {
  if (!secret || !token || !Number.isFinite(exp) || exp * 1000 < now) return false
  return timingSafeEqual(await signBridgeToken(secret, artisanId, callSid, exp), token)
}

/** TwiML qui relie l'appel au relais WebSocket (audio μ-law 8 kHz). */
export function connectStreamTwiml(bridgeUrl: string, params: Record<string, string>) {
  const p = Object.entries(params).map(([k, v]) => `<Parameter name="${escapeHtml(k)}" value="${escapeHtml(v)}"/>`).join("")
  return xml(`<Connect><Stream url="${escapeHtml(bridgeUrl)}">${p}</Stream></Connect>`)
}

/** URL wss du relais : VOICE_BRIDGE_URL peut être https://… ou wss://… ; on vise /twilio. */
export function bridgeStreamUrl(raw = env("VOICE_BRIDGE_URL") || "") {
  const t = raw.trim().replace(/\/$/, "")
  if (!t) return ""
  const ws = t.replace(/^http(s?):\/\//i, (_m, s) => `ws${s}://`)
  if (!/^wss?:\/\//i.test(ws)) return ""
  return /\/twilio$/.test(ws) ? ws : `${ws}/twilio`
}

/** Appel serveur à serveur du relais (prise de RDV, notification) : en-têtes x-akno-bridge + x-akno-artisan. */
/** Numéro appelé → artisan : artisan_phone_numbers (actif), sinon artisan_secrets.twilio_number. */
export async function artisanForNumber(to: string): Promise<string | null> {
  const num = toE164(to) || to
  if (!num) return null
  const sb = adminClient()
  const { data } = await sb
    .from("artisan_phone_numbers")
    .select("artisan_id")
    .eq("phone_number", num)
    .eq("active", true)
    .maybeSingle()
  if (data?.artisan_id) return String(data.artisan_id)
  const { data: old } = await sb
    .from("artisan_secrets")
    .select("artisan_id")
    .eq("twilio_number", num)
    .maybeSingle()
  return old?.artisan_id ? String(old.artisan_id) : null
}

export function bridgeArtisan(headers: Record<string, string | string[] | undefined> | undefined): string | null {
  const secret = (env("BRIDGE_SECRET") || "").trim()
  if (!secret || !headers) return null
  const get = (n: string) => { const k = Object.keys(headers).find(x => x.toLowerCase() === n); const v = k ? headers[k] : ""; return (Array.isArray(v) ? v[0] : v) || "" }
  const given = get("x-akno-bridge"), artisan = get("x-akno-artisan")
  if (!given || !/^[0-9a-f-]{36}$/i.test(artisan)) return null
  return timingSafeEqual(given, secret) ? artisan : null
}
