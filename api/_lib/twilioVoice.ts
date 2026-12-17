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

/** Repli vocal (vouvoiement) quand la réceptionniste IA est coupée : l'appel est noté, message possible, puis fin. */
export const STREAM_LOST_TEXT = "Nous rencontrons un souci technique. Votre appel a bien été noté et l'artisan vous rappelle au plus vite. Si vous le souhaitez, laissez-lui un message après le bip."
/** Repli quand le webhook principal est en panne (voice_fallback_url) : rien n'est encore noté. */
export const FALLBACK_TEXT = "Bonjour, nous rencontrons un souci technique. Laissez votre nom, votre numéro et l'objet de votre appel après le bip : l'artisan vous rappelle au plus vite."

/** Message de secours + messagerie (/api/twilio?event=voicemail) + raccroché. Aucun appel au relais ni à la base. */
export function technicalFallbackVerbs(base: string, text = STREAM_LOST_TEXT) {
  return `${say(text)}<Record maxLength="120" playBeep="true" timeout="5" action="${escapeHtml(`${base}/api/twilio?event=voicemail`)}" />${say("Merci, au revoir.")}<Hangup/>`
}

/** TwiML de secours complet (route ?event=fallback, voice_fallback_url du numéro). */
export function fallbackTwiml(base: string) {
  return xml(technicalFallbackVerbs(base, FALLBACK_TEXT))
}

/** TwiML qui relie l'appel au relais WebSocket (audio μ-law 8 kHz).
    « after » n'est joué que si le flux se ferme côté relais (xAI coupé ou muet, relais injoignable),
    jamais quand l'appelant raccroche. */
export function connectStreamTwiml(bridgeUrl: string, params: Record<string, string>, after = "") {
  const p = Object.entries(params).map(([k, v]) => `<Parameter name="${escapeHtml(k)}" value="${escapeHtml(v)}"/>`).join("")
  return xml(`<Connect><Stream url="${escapeHtml(bridgeUrl)}">${p}</Stream></Connect>${after}`)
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

/* ─── Helpers purs : horaires (heure de Paris), numéro masqué ─── */

const DAY_IDS: Record<string, string> = { Mon: "lun", Tue: "mar", Wed: "mer", Thu: "jeu", Fri: "ven", Sat: "sam", Sun: "dim" }
const DEFAULT_HOURS: Record<string, [string, string] | null> = {
  lun: ["08:00", "18:00"], mar: ["08:00", "18:00"], mer: ["08:00", "18:00"], jeu: ["08:00", "18:00"], ven: ["08:00", "18:00"], sam: null, dim: null,
}

function hmMinutes(v: unknown): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? "").trim())
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2])
  return h >= 0 && h <= 24 && min >= 0 && min < 60 ? h * 60 + min : null
}

/** L'artisan est-il dans ses horaires d'ouverture (artisans.horaires, heure de Paris) ? */
export function isWithinOpeningHours(horairesRaw: unknown, now = new Date()): boolean {
  const raw = horairesRaw && typeof horairesRaw === "object" && !Array.isArray(horairesRaw) ? horairesRaw as Record<string, unknown> : null
  const map = raw && Object.keys(DEFAULT_HOURS).some(k => k in raw) ? raw : DEFAULT_HOURS
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Paris", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now).map(p => [p.type, p.value]),
  ) as Record<string, string>
  const day = DAY_IDS[parts.weekday || ""]
  const pair = day ? map[day] : null
  if (!Array.isArray(pair) || pair.length < 2) return false
  const open = hmMinutes(pair[0]), close = hmMinutes(pair[1])
  if (open == null || close == null) return false
  const cur = Number(parts.hour) * 60 + Number(parts.minute)
  return close > open ? cur >= open && cur < close : false
}

const MASKED = /^(anonymous|private|restricted|unknown|unavailable|blocked|masked)$/i

/** Numéro de l'appelant pour la base : null si masqué (Twilio envoie « anonymous », « +266696687 »…). */
export function callerNumber(from?: string | null): string | null {
  const v = String(from ?? "").trim()
  if (!v || MASKED.test(v.replace(/^\+/, "")) || v === "+266696687" || v === "+7378742833" || v === "+2562533" || v === "+8656696") return null
  return v
}

/** Libellé de l'appelant dans un résumé ou une notification. */
export function callerLabel(from?: string | null): string {
  return callerNumber(from) || "Numéro masqué"
}

/** Message vocal rattaché à l'appel Twilio (CallSid) : une seule fiche par appel, même si Twilio renvoie le webhook. */
export async function saveVoicemail(artisanId: string, params: Record<string, string>): Promise<{ id: string | null; isNew: boolean }> {
  const sb = adminClient()
  const seconds = Number(params.RecordingDuration) || 0
  const recording = `${params.RecordingUrl}.mp3`
  const fields = {
    nom_client: "Appel téléphonique",
    motif: "Message vocal",
    resume: `Message vocal laissé sur la ligne (${seconds} s). Écoute l'enregistrement et rappelle le client.`,
    recording_url: recording,
    statut: "a_rappeler",
    rappel_souhaite: true,
  }
  const sid = String(params.CallSid || "").trim()
  if (sid) {
    const { data: existing } = await sb.from("calls").select("id, recording_url").eq("twilio_call_sid", sid).maybeSingle()
    if (existing?.id) {
      if (existing.recording_url === recording) return { id: String(existing.id), isNew: false }
      await sb.from("calls").update({ ...fields, source: "telephone" }).eq("id", existing.id)
      return { id: String(existing.id), isNew: !existing.recording_url }
    }
  }
  const { data: call } = await sb.from("calls").upsert({
    artisan_id: artisanId,
    ...(sid ? { twilio_call_sid: sid } : {}),
    telephone_client: callerNumber(params.From),
    ...fields,
    duration: seconds,
    source: "telephone",
  }, sid ? { onConflict: "twilio_call_sid" } : undefined).select("id").maybeSingle()
  return { id: call?.id != null ? String(call.id) : null, isNew: true }
}
