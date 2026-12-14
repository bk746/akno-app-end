import { nativeCors } from "./_lib/http.js"
import { createClient } from "@supabase/supabase-js"
import { adminClient, env } from "./_lib/mail.js"
import { deletePushSubscription, savePushSubscription, sendPushToArtisan, type PushPayload } from "./_lib/push.js"
import { deleteDeviceToken, saveDeviceToken } from "./_lib/apns.js"
import { bridgeArtisan, callerLabel } from "./_lib/twilioVoice.js"
import { sendArtisanBookingRecap, sendArtisanCallRecap } from "./_lib/artisanRecap.js"
import {
  SILENT_CLIENT_CALL_SUMMARY,
  isSilentClientCall,
} from "../src/lib/voice/callSummary.js"

type Json = Record<string, unknown>
type ApiResult = { status: number; body: Json }

async function authed(authorization?: string): Promise<{ userId: string } | { status: number; body: Json }> {
  const access = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : ""
  if (!access) return { status: 401, body: { error: "Non authentifié." } }
  const supabaseUrl = env("VITE_SUPABASE_URL") || env("SUPABASE_URL")
  const supabaseKey = env("VITE_SUPABASE_ANON_KEY") || env("SUPABASE_ANON_KEY")
  if (!supabaseUrl || !supabaseKey) return { status: 503, body: { error: "Configuration Supabase manquante." } }
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: { user }, error } = await supabase.auth.getUser(access)
  if (error || !user) return { status: 401, body: { error: "Session invalide." } }
  return { userId: user.id }
}

const GENERIC_CLIENT = /^$|^client$|^appel inconnu$|^l['\u2019]entreprise$/i

function isGenericClient(name: string): boolean {
  return GENERIC_CLIENT.test(name.trim())
}

function callPartyLabel(body: Json): string {
  const client = String(body.client ?? body.nom_client ?? "").trim()
  const phone = String(body.telephone ?? body.telephone_client ?? "").trim()
  if (!isGenericClient(client)) return client
  return callerLabel(phone)
}

function formatRdvFrench(value: string): string {
  const t = value.trim()
  if (!t) return ""
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) return t
  return d.toLocaleString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
  })
}

async function rdvTextForCall(body: Json, artisanId: string): Promise<string | null> {
  // Le relais vocal envoie rdv_start (ISO) ; rdv / rdv_date restent acceptés.
  const fromPayload = String(body.rdv_start ?? body.rdv ?? body.rdv_date ?? "").trim()
  if (fromPayload) return formatRdvFrench(fromPayload)

  const callId = body.call_id
  if (callId == null || callId === "") return null

  try {
    const sb = adminClient()
    const { data } = await sb
      .from("appointments")
      .select("start")
      .eq("artisan_id", artisanId)
      .eq("call_id", callId)
      .order("start", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (data?.start) return formatRdvFrench(String(data.start))
  } catch {
    /* ignore */
  }
  return null
}

async function patchSilentCallSummary(artisanId: string, callId: unknown) {
  const id = Number(callId)
  if (!Number.isFinite(id) || id <= 0) return
  try {
    const sb = adminClient()
    const { data: call } = await sb
      .from("calls")
      .select("id, artisan_id, resume, motif, transcript")
      .eq("id", id)
      .maybeSingle()
    if (!call || String(call.artisan_id) !== artisanId) return
    if ((call.resume ?? "").trim() === SILENT_CLIENT_CALL_SUMMARY) return
    const { data: artisan } = await sb
      .from("artisans")
      .select("message_accueil")
      .eq("id", artisanId)
      .maybeSingle()
    const accueil =
      typeof artisan?.message_accueil === "string" ? artisan.message_accueil : ""
    if (
      !isSilentClientCall({
        transcript: call.transcript,
        resume: call.resume,
        motif: call.motif,
        accueil,
      })
    ) {
      return
    }
    await sb
      .from("calls")
      .update({
        resume: SILENT_CLIENT_CALL_SUMMARY,
        motif: SILENT_CLIENT_CALL_SUMMARY,
        statut: "a_rappeler",
        rappel_souhaite: true,
      })
      .eq("id", id)
  } catch {
    /* ne bloque pas la notification */
  }
}

async function callPushPayload(body: Json, artisanId: string): Promise<PushPayload> {
  const parts: string[] = [`De ${callPartyLabel(body)}`]

  const motif = String(body.motif ?? "").trim()
  if (motif) parts.push(`Objet : ${motif}`)

  const rdv = await rdvTextForCall(body, artisanId)
  if (rdv) parts.push(`RDV pris pour ${rdv}`)

  if (body.rappel_souhaite === true) parts.push("À rappeler")

  return {
    title: "Nouvel appel reçu",
    body: parts.join(" · "),
    url: body.call_id != null && body.call_id !== "" ? `/reception?appel=${encodeURIComponent(String(body.call_id))}` : "/reception",
    tag: `call-${body.call_id || Date.now()}`,
    kind: "call",
  }
}

async function payloadFrom(body: Json, artisanId: string): Promise<PushPayload | null> {
  const type = String(body.type || "")
  if (type === "test") {
    return {
      title: "Test de notification",
      body: "Si tu vois ceci, les notifications Akno fonctionnent.",
      url: "/",
      tag: "akno-test",
    }
  }
  if (type === "call") {
    return callPushPayload(body, artisanId)
  }
  if (type === "appointment") {
    const client = String(body.client || "Client").trim() || "Client"
    const when = String(body.when || "Nouveau rendez-vous").trim() || "Nouveau rendez-vous"
    return {
      title: "Nouveau RDV",
      body: `${client} · ${when}`,
      url: "/agenda",
      tag: `rdv-${body.appointment_id || Date.now()}`,
      kind: "rdv",
    }
  }
  return null
}

/** AD-62 · E-mail récap à l'artisan (fin d'appel IA, ou RDV ajouté après la fiche d'appel). Jamais bloquant. */
async function sendRecapEmail(artisanId: string, input: Json) {
  const type = String(input.type || "")
  if (type !== "call" && type !== "appointment") return
  try {
    const sb = adminClient()
    if (type === "call") {
      await sendArtisanCallRecap(sb, artisanId, input)
      return
    }
    const appointmentId = String(input.appointment_id || "").trim()
    if (!appointmentId) return
    const { data: apt } = await sb
      .from("appointments")
      .select("artisan_id, client, telephone_client, email_client, start, title, notes, adresse, ville, booking_source")
      .eq("id", appointmentId)
      .maybeSingle()
    if (!apt || String(apt.artisan_id) !== artisanId || !apt.start) return
    const title = String(apt.title || "").trim()
    const motif = title && !/^rendez-vous$/i.test(title) ? title : String(apt.notes || "").trim()
    await sendArtisanBookingRecap(sb, artisanId, {
      appointmentId,
      client: String(apt.client || input.client || ""),
      telephone: apt.telephone_client,
      email: apt.email_client,
      start: String(apt.start),
      motif: motif || null,
      adresse: apt.adresse,
      ville: apt.ville,
      sourceLabel: apt.booking_source === "public" ? "en ligne" : apt.booking_source === "reception" || apt.booking_source === "calcom" ? "par téléphone" : null,
    })
  } catch (e) {
    console.error("[notify] e-mail récap artisan : erreur", e instanceof Error ? e.message : e, { artisanId, type })
  }
}

export async function handleNotify(authorization?: string, body?: unknown, bridgeId?: string | null): Promise<ApiResult> {
  // update56 : notifications envoyées par le relais téléphonique (BRIDGE_SECRET) pour l'artisan appelé.
  const session = bridgeId ? { userId: bridgeId } : await authed(authorization)
  if ("status" in session) return session
  const input = (body && typeof body === "object" ? body : {}) as Json
  // AD-51 · Inscription / désinscription de l'appareil côté serveur (gère un iPhone partagé entre deux comptes).
  const action = String(input.action || "")
  // AD-104 · register_device / unregister_device : jeton APNs de l'app native iOS.
  if (action === "subscribe" || action === "unsubscribe" || action === "register_device" || action === "unregister_device") {
    if (bridgeId) return { status: 403, body: { error: "Action réservée à l'app." } }
    let sb
    try { sb = adminClient() } catch { return { status: 503, body: { error: "Notifications indisponibles pour le moment." } } }
    const r = action === "subscribe"
      ? await savePushSubscription(sb, session.userId, input)
      : action === "unsubscribe"
        ? await deletePushSubscription(sb, String(input.endpoint || ""))
        : action === "register_device"
          ? await saveDeviceToken(sb, session.userId, input)
          : await deleteDeviceToken(sb, session.userId, String(input.token || ""))
    return r.ok ? { status: 200, body: { ok: true } } : { status: 400, body: { ok: false, error: r.error } }
  }
  if (String(input.type || "") === "call") {
    await patchSilentCallSummary(session.userId, input.call_id)
  }
  const payload = await payloadFrom(input, session.userId)
  if (!payload) return { status: 400, body: { error: "Type de notification inconnu." } }
  // E-mail récap et push en parallèle : l'e-mail part même si la push est coupée ou sans appareil inscrit.
  const [result] = await Promise.all([sendPushToArtisan(session.userId, payload), sendRecapEmail(session.userId, input)])
  if (result.muted) return { status: 200, body: { ok: true, sent: 0, muted: true } }
  if (result.skipped) return { status: 503, body: { ok: false, error: result.error || "Notifications non configurées." } }
  return {
    status: result.ok ? 200 : 502,
    body: { ok: result.ok, sent: result.sent, error: result.error },
  }
}

type Res = { status: (n: number) => Res; json: (b: unknown) => void; setHeader: (k: string, v: string) => void; end: () => void }

export default async function handler(req: { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown }, res: Res) {
  res.setHeader("Cache-Control", "no-store")
  nativeCors(req.headers, res) // update70 · app native (Capacitor)
  if (req.method === "OPTIONS") { res.status(204).end(); return }
  if (req.method !== "POST") { res.status(405).json({ error: "Méthode non autorisée." }); return }
  const raw = req.headers.authorization ?? req.headers.Authorization
  const auth = Array.isArray(raw) ? raw[0] : raw
  let body = req.body
  if (typeof body === "string") { try { body = JSON.parse(body) } catch { body = {} } }
  const { status, body: payload } = await handleNotify(auth, body, bridgeArtisan(req.headers))
  res.status(status).json(payload)
}