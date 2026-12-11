/* update78 · SMS agenda : confirmation, rappel veille, « on arrive ». Désactivés proprement sans clés Twilio. */
import type { SupabaseClient } from "@supabase/supabase-js"
import { sendSms, smsCapable, smsConfigured, type SmsKind } from "./sms.js"
import { consume, monthKey } from "./limits.js"
import { loadEntitlements } from "./plans.js"

const TZ = "Europe/Paris"

const DEFAULT_APPOINTMENT_TITLES = new Set(["rendez-vous", "rendez vous"])

function companyOf(a: Record<string, unknown> | null | undefined) {
  return String(a?.entreprise_nom || a?.nom_entreprise || a?.sms_sender || "Votre artisan").trim() || "Votre artisan"
}

function parisHourMinute(iso: string): { h: number; min: number } {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
  const parts = Object.fromEntries(
    fmt
      .formatToParts(new Date(iso))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  )
  return { h: Number(parts.hour), min: Number(parts.minute) }
}

/** Heure Paris : « 9 h » ou « 9 h 30 » */
export function hourOf(iso: string) {
  const { h, min } = parisHourMinute(iso)
  if (min === 0) return `${h} h`
  return `${h} h ${String(min).padStart(2, "0")}`
}

function dateLongParis(iso: string) {
  return new Date(iso).toLocaleDateString("fr-FR", {
    timeZone: TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
  })
}

function placeOf(apt: { adresse?: string | null; ville?: string | null }) {
  const p = [apt.adresse, apt.ville].filter(Boolean).join(", ")
  return p ? ` (${p})` : ""
}

/** Motif RDV : title (hors libellé par défaut) ou notes. */
export function appointmentMotif(apt: { title?: string | null; notes?: string | null }): string | undefined {
  const title = String(apt.title ?? "").trim()
  const notes = String(apt.notes ?? "").trim()
  if (title && !DEFAULT_APPOINTMENT_TITLES.has(title.toLowerCase())) return title
  if (notes) return notes
  return undefined
}

export function confirmSmsText(
  company: string,
  startIso: string,
  apt: { adresse?: string | null; ville?: string | null },
  tel?: string,
  motif?: string | null,
) {
  let msg = `${company} : votre rendez-vous du ${dateLongParis(startIso)} à ${hourOf(startIso)} est confirmé${placeOf(apt)}.`
  const m = (motif ?? "").trim()
  if (m) msg += ` Motif : ${m}.`
  const telClean = (tel ?? "").trim()
  if (telClean) msg += ` En cas d'empêchement, merci de prévenir au moins 24 h à l'avance au ${telClean}.`
  else msg += " En cas d'empêchement, merci de prévenir au moins 24 h à l'avance."
  return msg
}

export function eveSmsText(
  company: string,
  startIso: string,
  apt: { adresse?: string | null; ville?: string | null },
  tel?: string,
  motif?: string | null,
) {
  let msg = `${company} : rappel de votre rendez-vous demain à ${hourOf(startIso)}${placeOf(apt)}.`
  const m = (motif ?? "").trim()
  if (m) msg += ` Motif : ${m}.`
  const telClean = (tel ?? "").trim()
  if (telClean) msg += ` Un empêchement ? Appelez le ${telClean}.`
  return msg
}

export function onArriveSmsText(company: string, etaMin?: number | null, who?: string) {
  const eta = etaMin && etaMin > 0 ? `dans environ ${Math.max(5, Math.round(etaMin / 5) * 5)} min` : "sous peu"
  const name = (who || "").trim()
  // « Keryan arrive » (3e personne) ; sans prénom : « Nous arrivons ».
  return name ? `${company} : ${name} arrive ${eta}.` : `${company} : nous arrivons ${eta}.`
}

export async function artisanSmsOn(sb: SupabaseClient, artisanId: string) {
  const { data } = await sb.from("artisans").select("sms_sender, entreprise_nom, nom_entreprise, entreprise_telephone, telephone, agenda_sms").eq("id", artisanId).maybeSingle()
  const a = (data || null) as { sms_sender?: string | null; entreprise_nom?: string | null; nom_entreprise?: string | null; entreprise_telephone?: string | null; telephone?: string | null; agenda_sms?: boolean | null } | null
  if (!a) return { on: false as const, artisan: null }
  // agenda_sms : si la colonne n'est pas encore là, on laisse le comportement historique (activé)
  const on = a.agenda_sms !== false
  return { on, artisan: a }
}

/** Envoi unique. Sans clés Twilio, ou si SMS / agenda_sms désactivés : skipped, pas d'erreur bloquante. */
export async function sendAptSms(
  sb: SupabaseClient,
  artisanId: string,
  to: string | null | undefined,
  body: string,
  kind: Extract<SmsKind, "rappel_rdv" | "confirm_rdv" | "on_arrive">,
): Promise<{ ok: boolean; skipped?: boolean }> {
  if (!smsConfigured() || !to) return { ok: false, skipped: true }
  // Fixe français (01–05, 08, 09) : un SMS n'arriverait jamais → aucun crédit consommé, aucun appel Twilio.
  if (!smsCapable(to)) return { ok: false, skipped: true }
  const { on, artisan } = await artisanSmsOn(sb, artisanId)
  if (!on || !artisan) return { ok: false, skipped: true }
  try {
    const ent = await loadEntitlements(sb, artisanId)
    if (!await consume(artisanId, "sms", monthKey(), ent.quotas.sms)) return { ok: false, skipped: true }
  } catch { /* quota illisible : on tente quand même une fois, sendSms gère le reste */ }
  const r = await sendSms(sb, { artisanId, to, body, kind, sender: artisan.sms_sender || companyOf(artisan) })
  return { ok: r.ok, skipped: r.ok ? undefined : ("skipped" in r ? r.skipped : undefined) }
}

export { companyOf }