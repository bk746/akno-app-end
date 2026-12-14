import { adminClient, env, stopDevisReminders } from "./_lib/mail.js"
import { notifyArtisan } from "./_lib/push.js"

type Json = Record<string, unknown>
type ApiResult = { status: number; body: Json }
type Headers = Record<string, string | string[] | undefined>

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

function header(h: Headers, name: string) {
  const key = Object.keys(h).find(k => k.toLowerCase() === name.toLowerCase())
  if (!key) return ""
  const v = h[key]
  return (Array.isArray(v) ? v[0] : v) || ""
}

function b64ToBytes(b64: string) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function bytesToB64(buf: ArrayBuffer) {
  const b = new Uint8Array(buf)
  let s = ""
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s)
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

async function verifySvix(secret: string, raw: string, headers: Headers) {
  const id = header(headers, "svix-id")
  const ts = header(headers, "svix-timestamp")
  const sig = header(headers, "svix-signature")
  if (!id || !ts || !sig) return false
  const age = Math.abs(Date.now() - Number(ts) * 1000)
  if (!Number.isFinite(Number(ts)) || age > 5 * 60 * 1000) return false
  try {
    const keyBytes = secret.startsWith("whsec_") ? b64ToBytes(secret.slice(6)) : new TextEncoder().encode(secret)
    const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${raw}`))
    const expected = bytesToB64(signed)
    return sig.split(" ").some(part => {
      const value = part.includes(",") ? part.slice(part.indexOf(",") + 1) : part
      return !!value && timingSafeEqual(value, expected)
    })
  } catch {
    return false
  }
}

function extractToken(addresses: string[]) {
  for (const a of addresses) {
    const plus = a.match(/devis\+([0-9a-f-]{36})@/i)
    if (plus) return plus[1]
    const any = a.match(UUID)
    if (any) return any[0]
  }
  return ""
}

function stripHtml(s: string) {
  return s.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
}

async function fetchReceivedBody(emailId: string) {
  const key = env("RESEND_API_KEY")
  if (!key) return ""
  const res = await fetch(`https://api.resend.com/emails/receiving/${emailId}`, {
    headers: { Authorization: `Bearer ${key}` },
  })
  if (!res.ok) return ""
  const data = await res.json() as { text?: string; html?: string }
  return (data.text || stripHtml(data.html || "")).trim()
}

export async function handleResendWebhook(raw: string, headers: Headers): Promise<ApiResult> {
  const secret = env("RESEND_WEBHOOK_SECRET")
  if (!secret) return { status: 503, body: { error: "RESEND_WEBHOOK_SECRET n'est pas configuré." } }
  if (!await verifySvix(secret, raw, headers)) return { status: 401, body: { error: "Signature invalide." } }

  let event: { type?: string; data?: Record<string, unknown> }
  try { event = JSON.parse(raw) }
  catch { return { status: 400, body: { error: "Payload invalide." } } }
  if (event.type !== "email.received") return { status: 200, body: { ok: true, ignored: true } }

  const data = event.data || {}
  const to = [...(Array.isArray(data.to) ? data.to : []), ...(Array.isArray(data.received_for) ? data.received_for : [])].map(String)
  const token = extractToken(to)
  let sb
  try { sb = adminClient() }
  catch { return { status: 503, body: { error: "Configuration Supabase manquante." } } }

  let devis: { id: string; statut: string; client_email?: string | null; artisan_id?: string | null; numero?: string | null; client_nom?: string | null } | null = null
  if (token) {
    const { data: found } = await sb.from("devis").select("id, statut, client_email, artisan_id, numero, client_nom").eq("token", token).maybeSingle()
    devis = found
  }
  if (!devis && data.subject) {
    const num = String(data.subject).match(/devis\s*n[°o]?\s*(\d+)/i)
    const from = String(data.from || "").toLowerCase()
    if (num) {
      const { data: rows } = await sb.from("devis").select("id, statut, client_email, artisan_id, numero, client_nom").ilike("numero", `%${num[1]}%`).limit(10)
      devis = (rows || []).find(r => r.client_email && from.includes(String(r.client_email).toLowerCase())) || null
    }
  }
  if (!devis) return { status: 200, body: { ok: true, unmatched: true } }

  const emailId = String(data.email_id || "")
  const text = (emailId ? await fetchReceivedBody(emailId) : "") || (data.subject ? `Re: ${data.subject}` : "Réponse reçue par e-mail.")
  const now = new Date().toISOString()
  await sb.from("devis").update({ reponse_client: text.slice(0, 4000), repondu_le: now }).eq("id", devis.id)
  await stopDevisReminders(sb, devis.id, { markResponded: true })
  if (devis.artisan_id) {
    await notifyArtisan(devis.artisan_id, {
      title: "Réponse client",
      body: `${devis.numero || "Devis"} · ${devis.client_nom || "Client"}`,
      url: "/devis",
      tag: `reply-${devis.id}`,
      kind: "devis",
    })
  }
  return { status: 200, body: { ok: true, devis_id: devis.id } }
}

/* update44 : la signature Svix est calculée sur le corps BRUT. L'ancien handler Node relisait
   req.body déjà parsé puis le re-sérialisait (JSON.stringify) : espaces / ordre des clés différents,
   donc signature invalide. On utilise maintenant le format Web standard de Vercel (Request → Response)
   qui donne accès au texte exact reçu. */
export async function POST(request: Request) {
  const raw = await request.text()
  const headers: Headers = {}
  request.headers.forEach((v, k) => { headers[k] = v })
  const { status, body } = await handleResendWebhook(raw, headers)
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })
}

export function GET() {
  return new Response(JSON.stringify({ error: "Méthode non autorisée." }), { status: 405, headers: { "Content-Type": "application/json" } })
}
