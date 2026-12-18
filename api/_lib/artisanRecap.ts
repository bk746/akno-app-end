/* AD-62 · E-mails automatiques autour d'un rendez-vous / d'un appel IA :
   - récap à l'artisan (fin d'appel de la réceptionniste, réservation en ligne, RDV ajouté après la fiche d'appel) ;
   - indicateur « rappel SMS la veille réellement actif » pour l'e-mail de confirmation client.
   Tout est non bloquant : une panne Resend / Supabase ne fait jamais échouer l'appel ni la prise de RDV. */
import type { SupabaseClient } from "@supabase/supabase-js"
import { artisanSmsOn } from "./agendaSms.js"
import { consume, dayKey } from "./limits.js"
import {
  artisanBookingRecapEmailHtml,
  artisanCallRecapEmailHtml,
  appUrl,
  bookingWhenLabelParis,
  looksLikeEmail,
  sendResend,
} from "./mail.js"
import { loadEffectiveAknoPlan } from "./plans.js"
import { smsCapable, smsConfigured, toE164 } from "./sms.js"

/** Liens absolus de l'app (demandés tels quels dans les e-mails). */
export const APP_BASE_URL = (): string => appUrl()

type RecapTarget = { to: string; company: string }

/** Adresse de l'artisan pour ses récaps. Préférence : reception_config.ui.notifications.email === false → aucun e-mail. */
export async function artisanRecapTarget(sb: SupabaseClient, artisanId: string): Promise<RecapTarget | null> {
  const { data } = await sb
    .from("artisans")
    .select("email, entreprise_email, entreprise_nom, nom_entreprise, reception_config")
    .eq("id", artisanId)
    .maybeSingle()
  const a = (data || {}) as {
    email?: string | null
    entreprise_email?: string | null
    entreprise_nom?: string | null
    nom_entreprise?: string | null
    reception_config?: { ui?: { notifications?: Record<string, unknown> } } | null
  }
  const prefs = a.reception_config?.ui?.notifications || {}
  if (prefs.email === false) return null
  const company = String(a.entreprise_nom || a.nom_entreprise || "").trim()
  let to = String(a.email || "").trim() || String(a.entreprise_email || "").trim()
  if (!looksLikeEmail(to)) {
    try {
      const { data: u } = await sb.auth.admin.getUserById(artisanId)
      to = String(u?.user?.email || "").trim()
    } catch { to = "" }
  }
  if (!looksLikeEmail(to)) return null
  return { to, company }
}

/** Un seul e-mail par clé (appel, rendez-vous) même si la route est rappelée. Sans service role : on laisse passer. */
async function firstTime(artisanId: string, key: string) {
  try { return await consume(artisanId, `mail:${key}`, dayKey(), 1) } catch { return true }
}

const GENERIC_CLIENT = /^$|^client$|^appel inconnu$|^inconnu$|^l['\u2019]entreprise$/i

function clientLabel(name?: unknown, phone?: unknown) {
  const n = String(name ?? "").trim()
  if (!GENERIC_CLIENT.test(n)) return n
  const p = String(phone ?? "").trim()
  return p ? `Numéro ${p}` : "Client inconnu"
}

function str(v: unknown) {
  const s = String(v ?? "").trim()
  return s || null
}

/** Récap de fin d'appel IA (payload de /api/notify type « call » + fiche calls). */
export async function sendArtisanCallRecap(sb: SupabaseClient, artisanId: string, body: Record<string, unknown>) {
  const callId = Number(body.call_id)
  const key = Number.isFinite(callId) && callId > 0 ? `call:${callId}` : ""
  let call: Record<string, unknown> | null = null
  if (key) {
    const { data } = await sb
      .from("calls")
      .select("artisan_id, nom_client, telephone_client, email_client, adresse, ville, code_postal, motif, resume, rdv_date, rappel_souhaite, rappel_creneau, urgence")
      .eq("id", callId)
      .maybeSingle()
    if (data && String((data as { artisan_id?: string }).artisan_id) === artisanId) call = data as Record<string, unknown>
  }
  let rdvIso = str(body.rdv_start) || str(body.rdv) || str(body.rdv_date) || str(call?.rdv_date)
  if (!rdvIso && key) {
    const { data: apt } = await sb.from("appointments").select("start").eq("artisan_id", artisanId).eq("call_id", callId).order("start", { ascending: false }).limit(1).maybeSingle()
    rdvIso = str((apt as { start?: string } | null)?.start)
  }
  const rdvValid = rdvIso && !Number.isNaN(new Date(rdvIso).getTime())
  const target = await artisanRecapTarget(sb, artisanId)
  if (!target) return { ok: false as const, skipped: "no_target" }
  if (key && !(await firstTime(artisanId, key))) return { ok: true as const, skipped: "duplicate" }

  const phone = str(body.telephone) || str(call?.telephone_client)
  const client = clientLabel(str(call?.nom_client) || body.client, phone)
  const lieu = [str(call?.adresse), [str(call?.code_postal), str(call?.ville)].filter(Boolean).join(" ")].filter(Boolean).join(", ")
  const rappelAsked = body.rappel_souhaite === true || call?.rappel_souhaite === true
  const creneau = str(body.rappel_creneau) || str(call?.rappel_creneau)
  const urgent = body.urgent === true || call?.urgence === "urgent"
  const rdvLabel = rdvValid ? bookingWhenLabelParis(rdvIso!) : null
  const html = artisanCallRecapEmailHtml({
    client,
    telephone: phone,
    email: str(call?.email_client),
    adresse: lieu || null,
    motif: str(body.motif) || str(call?.motif),
    resume: str(call?.resume) || str(body.resume),
    rdvLabel,
    rappel: rappelAsked ? (creneau ? `Oui — ${creneau}` : "Oui") : null,
    urgent,
    url: `${APP_BASE_URL()}/reception`,
  })
  const subject = `${urgent ? "Urgent · " : ""}${rdvLabel ? "RDV pris" : "Nouvel appel"} · ${client}`
  const r = await sendResend({ to: target.to, subject, html })
  if (!r.ok) console.error("[recap] e-mail artisan (appel) non envoyé:", r.error, { artisanId, callId: key || null })
  return r
}

/** Récap d'un rendez-vous pris hors appel (réservation en ligne, RDV ajouté après la fiche d'appel). */
export async function sendArtisanBookingRecap(
  sb: SupabaseClient,
  artisanId: string,
  input: {
    appointmentId?: string | null
    client?: string | null
    telephone?: string | null
    email?: string | null
    start: string
    motif?: string | null
    adresse?: string | null
    ville?: string | null
    sourceLabel?: string | null
  },
) {
  if (Number.isNaN(new Date(input.start).getTime())) return { ok: false as const, skipped: "bad_date" }
  const target = await artisanRecapTarget(sb, artisanId)
  if (!target) return { ok: false as const, skipped: "no_target" }
  if (input.appointmentId && !(await firstTime(artisanId, `rdv:${input.appointmentId}`))) return { ok: true as const, skipped: "duplicate" }
  const client = clientLabel(input.client, input.telephone)
  const whenLabel = bookingWhenLabelParis(input.start)
  const adresse = [str(input.adresse), str(input.ville)].filter(Boolean).join(", ")
  const html = artisanBookingRecapEmailHtml({
    client,
    telephone: str(input.telephone),
    email: str(input.email),
    whenLabel,
    motif: str(input.motif),
    adresse: adresse || null,
    sourceLabel: input.sourceLabel,
    url: `${APP_BASE_URL()}/agenda`,
  })
  const r = await sendResend({ to: target.to, subject: `Nouveau rendez-vous · ${client} · ${whenLabel}`, html })
  if (!r.ok) console.error("[recap] e-mail artisan (RDV) non envoyé:", r.error, { artisanId, appointmentId: input.appointmentId || null })
  return r
}

/** Le rappel SMS de la veille partira-t-il vraiment ? (Twilio, SMS agenda actifs, hors Lite, client sur mobile). */
export async function smsReminderActive(sb: SupabaseClient, artisanId: string, telephone?: string | null) {
  if (!smsConfigured() || !smsCapable(telephone)) return false
  try {
    const { on } = await artisanSmsOn(sb, artisanId)
    if (!on) return false
    if (await loadEffectiveAknoPlan(sb, artisanId) === "lite") return false
    const { data: optout } = await sb.from("sms_optout").select("phone").eq("phone", toE164(telephone)).maybeSingle()
    return !optout
  } catch {
    return false
  }
}
