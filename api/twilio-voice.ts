import { adminClient, appUrl, env } from "./_lib/mail.js"
import { verifyTwilioSignature, toE164 } from "./_lib/sms.js"
import { can, loadEffectiveAknoPlan, loadEntitlements, voiceQuotaReached } from "./_lib/plans.js"
import { monthKey, usage } from "./_lib/limits.js"
import { reportError } from "./_lib/monitoring.js"
import { artisanForNumber, bridgeStreamUrl, callerLabel, callerNumber, connectStreamTwiml, dialNumberTwiml, fallbackTwiml, isWithinOpeningHours, sayHangup, signBridgeToken, technicalFallbackVerbs, voicemail } from "./_lib/twilioVoice.js"
import { forwardLoopRisk } from "../src/lib/voice/forward.js"
import {
  SILENT_CLIENT_CALL_SUMMARY,
  isSilentClientCall,
} from "../src/lib/voice/callSummary.js"

/* update56 · Vrais appels : la réceptionniste IA (xAI Grok Voice) décroche sur le numéro Akno.
   L'artisan garde son portable. Selon le réglage, un renvoi GSM envoie les appels (tout de suite,
   ou après ~20 s) vers le numéro Akno, où l'IA décroche. Si l'IA est coupée, on tente un Dial
   vers le portable seulement s'il n'y a pas de risque de boucle.
   - POST /api/twilio-voice               → appel entrant (voice_url du numéro Twilio) : TwiML <Connect><Stream>
   - POST /api/twilio-voice?event=status  → fin d'appel (status_callback) : durée + numéro dans « calls »
   Un seul fichier pour rester sous la limite de 12 fonctions du plan Vercel Hobby.
   Toutes les requêtes sont vérifiées avec X-Twilio-Signature (TWILIO_AUTH_TOKEN). */

const twiml = (body: string) => new Response(body, { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" } })

function publicUrl(request: Request) {
  const u = new URL(request.url)
  const base = appUrl()
  return base ? `${base}${u.pathname}${u.search}` : `${request.headers.get("x-forwarded-proto") || u.protocol.replace(":", "")}://${request.headers.get("x-forwarded-host") || u.host}${u.pathname}${u.search}`
}

const UNAVAILABLE = "Bonjour, l'assistante n'est pas disponible pour le moment. Merci de rappeler plus tard ou de laisser un message à l'entreprise par un autre moyen. Au revoir."
const LITE_LINE_MSG = "Ce numéro n'est pas disponible pour le moment."

/** Appel non pris par l'IA (pause, mode « hors horaires » pendant l'ouverture) : fiche « telephone »
    créée tout de suite, pour que la fin d'appel ne la compte pas en minutes IA (trigger calls_count_seconds). */
async function markLineCall(sb: ReturnType<typeof adminClient>, artisanId: string, p: Record<string, string>, motif: string) {
  if (!p.CallSid) return
  try {
    const { error } = await sb.from("calls").upsert({
      artisan_id: artisanId,
      twilio_call_sid: p.CallSid,
      telephone_client: callerNumber(p.From),
      nom_client: "Appel téléphonique",
      motif,
      source: "telephone",
    }, { onConflict: "twilio_call_sid" })
    if (error) console.error("[twilio-voice] fiche appel (ligne) :", error.message)
  } catch (e) {
    console.error("[twilio-voice] fiche appel (ligne) :", e instanceof Error ? e.message : e)
  }
}

async function incoming(p: Record<string, string>, base: string) {
  const artisanId = await artisanForNumber(p.To || "")
  if (!artisanId) return sayHangup("Bonjour, ce numéro n'est pas encore activé. Merci de rappeler plus tard. Au revoir.")
  const sb = adminClient()
  if (await loadEffectiveAknoPlan(sb, artisanId) === "lite") return sayHangup(LITE_LINE_MSG)
  const ent = await loadEntitlements(sb, artisanId)
  if (!can(ent, "reception")) return sayHangup(UNAVAILABLE)
  // update74/75 · enabled absent = l'IA répond. Si l'IA est coupée : Dial le portable seulement s'il n'y a pas de boucle.
  const { data: rec, error: recErr } = await sb.from("artisans").select("reception_config, horaires, telephone, entreprise_telephone, entreprise_nom, nom_entreprise").eq("id", artisanId).maybeSingle()
  const company = String(rec?.entreprise_nom || rec?.nom_entreprise || "")
  const raw = rec?.reception_config
  const cfg = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  const iaEnabled = recErr || !rec ? true : cfg.enabled !== false
  const ui = cfg.ui && typeof cfg.ui === "object" && !Array.isArray(cfg.ui) ? cfg.ui as Record<string, unknown> : {}
  // Mode « Hors horaires seulement » : pendant les horaires d'ouverture (heure de Paris), l'IA ne décroche pas.
  const closedOnly = ui.mode === "hors_horaires"
  const iaOn = iaEnabled && !(closedOnly && rec && isWithinOpeningHours((rec as { horaires?: unknown }).horaires))
  if (!iaOn) {
    await markLineCall(sb, artisanId, p, iaEnabled ? "Appel pendant les horaires" : "Appel (réceptionniste en pause)")
    const mobile = toE164(String(rec?.telephone || rec?.entreprise_telephone || ""))
    const applied = cfg.forwardApplied === "off" || cfg.forwardApplied === "direct" || cfg.forwardApplied === "fallback" ? cfg.forwardApplied : ""
    const loop = !mobile || mobile === (toE164(p.To || "") || p.To) || forwardLoopRisk({ artisanMobile: mobile, forwardedFrom: p.ForwardedFrom, from: p.From, forwardApplied: applied })
    if (!loop) return dialNumberTwiml(mobile, { callerId: p.To || "", action: `${base}/api/twilio-voice?event=dial-off`, timeout: 25 })
    return voicemail(base, company)
  }
  if (voiceQuotaReached(ent, await usage(artisanId, "voice_seconds", monthKey()))) {
    await markLineCall(sb, artisanId, p, "Appel (plafond de minutes atteint)")
    return sayHangup("Bonjour, l'assistante a atteint sa limite d'appels ce mois-ci. Merci de rappeler l'entreprise un peu plus tard. Au revoir.")
  }
  const url = bridgeStreamUrl(), secret = (env("BRIDGE_SECRET") || "").trim()
  if (!url || !secret) return sayHangup("Bonjour, l'assistante est en cours d'installation. Merci de rappeler plus tard. Au revoir.")
  const callSid = p.CallSid || ""
  const exp = Math.floor(Date.now() / 1000) + 120
  const token = await signBridgeToken(secret, artisanId, callSid, exp)
  // Flux fermé par le relais (xAI coupé ou muet, relais injoignable) : message de secours + messagerie, jamais de silence.
  return connectStreamTwiml(url, { artisan_id: artisanId, call_sid: callSid, from: p.From || "", exp: String(exp), token }, technicalFallbackVerbs(base))
}

async function patchSilentCallAfterEnd(
  sb: ReturnType<typeof adminClient>,
  artisanId: string,
  callSid: string,
) {
  const { data: call } = await sb
    .from("calls")
    .select("id, resume, motif, transcript")
    .eq("twilio_call_sid", callSid)
    .maybeSingle()
  if (!call?.id) return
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
    .eq("id", call.id)
}

async function status(p: Record<string, string>) {
  const st = p.CallStatus || ""
  if (!["completed", "busy", "no-answer", "failed", "canceled"].includes(st) || !p.CallSid) return
  const artisanId = await artisanForNumber(p.To || "")
  if (!artisanId) return
  const sb = adminClient()
  const duration = Math.max(0, Number(p.CallDuration) || 0)
  const phone = callerNumber(p.From)
  const { data: existing } = await sb.from("calls").select("id, resume, source, telephone_client").eq("twilio_call_sid", p.CallSid).maybeSingle()
  if (existing?.source === "telephone") {
    // Appel non pris par l'IA (pause, hors horaires, messagerie) : durée seule, jamais en minutes IA.
    await sb.from("calls").update({ duration }).eq("id", existing.id)
    if (!existing.resume) {
      await sb.from("calls").update({
        statut: "a_rappeler", rappel_souhaite: true, urgence: "normal", type_demande: "autre",
        resume: `Appel de ${callerLabel(p.From)} (${duration} s), non décroché et sans message. Rappelle le client.`,
      }).eq("id", existing.id).is("resume", null)
    }
    return
  }
  let data: { id: unknown; resume: string | null } | null = null
  if (existing) {
    // Le relais a déjà enregistré la fiche : on ne touche qu'à la durée (et au numéro s'il manque).
    await sb.from("calls").update({ duration, ...(!existing.telephone_client && phone ? { telephone_client: phone } : {}) }).eq("id", existing.id)
    data = { id: existing.id, resume: existing.resume }
  } else {
    const ins = await sb.from("calls").upsert({
      artisan_id: artisanId, twilio_call_sid: p.CallSid, telephone_client: phone, duration, source: "ia_telephone",
    }, { onConflict: "twilio_call_sid" }).select("id, resume").maybeSingle()
    data = ins.data as typeof data
  }
  if (data && !data.resume) {
    // Le relais n'a rien enregistré (appel trop court, coupure) : fiche « à rappeler ».
    await sb.from("calls").update({
      nom_client: "Appel téléphonique", motif: "Appel", statut: "a_rappeler", rappel_souhaite: true, urgence: "normal", type_demande: "autre",
      resume: `Appel de ${callerLabel(p.From)} (${duration} s), sans informations recueillies par l'assistante. Rappelez le client.`,
    }).eq("id", data.id).is("resume", null)
  }
  await patchSilentCallAfterEnd(sb, artisanId, p.CallSid)
}

export async function POST(request: Request) {
  const url = new URL(request.url)
  const event = url.searchParams.get("event") || "voice"
  const raw = await request.text()
  const params = Object.fromEntries(new URLSearchParams(raw))
  // voice_fallback_url du numéro : webhook principal en panne. TwiML statique (ni base, ni relais, ni secret),
  // renvoyé même si la signature ne se vérifie pas (panne de configuration) : il ne révèle aucune donnée.
  if (event === "fallback") return twiml(fallbackTwiml(appUrl() || `${url.protocol}//${url.host}`))
  const signed = await verifyTwilioSignature(publicUrl(request), params, request.headers.get("x-twilio-signature") || "")
  if (!signed) return new Response("Signature invalide", { status: 403 })
  const base = appUrl() || `${url.protocol}//${url.host}`
  try {
    // 204 sans corps : new Response("", { status: 204 }) lève « Invalid response status code 204 » → 500 chez Twilio (alertes 15003).
    if (event === "status") { await status(params); return new Response(null, { status: 204 }) }
    // update75 · retour du Dial vers le portable (IA coupée) : pas de relais IA, pour éviter une boucle.
    if (event === "dial-off") {
      if (params.DialCallStatus === "completed") {
        if (params.CallSid) {
          // L'artisan a décroché sur son portable : rien à rappeler.
          await adminClient().from("calls").update({
            motif: "Appel décroché", statut: "traite", rappel_souhaite: false,
            resume: `Appel de ${callerLabel(params.From)} décroché sur ton portable.`,
          }).eq("twilio_call_sid", params.CallSid).eq("source", "telephone").is("resume", null)
        }
        return twiml("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response><Hangup/></Response>")
      }
      const artisanId = await artisanForNumber(params.To || "")
      let company = ""
      if (artisanId) {
        const { data: art } = await adminClient().from("artisans").select("entreprise_nom, nom_entreprise").eq("id", artisanId).maybeSingle()
        company = String(art?.entreprise_nom || art?.nom_entreprise || "")
      }
      return twiml(voicemail(base, company))
    }
    return twiml(await incoming(params, base))
  } catch (e) {
    await reportError(e, { route: "twilio-voice", event })
    // Callback de statut : l'erreur part au monitoring, Twilio reçoit toujours 204.
    return event === "status" ? new Response(null, { status: 204 }) : twiml(sayHangup("Une erreur est survenue. Merci de rappeler dans quelques minutes. Au revoir."))
  }
}
