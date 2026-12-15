import { normStatut, withStatut } from "./_lib/devisStatut.js"
import type { SupabaseClient } from "@supabase/supabase-js"
import {
  addDaysYmd, adminClient, appUrl, devisAcceptUrl, devisValidUntil, emailShell, env, formatEuro, frDate, impayeTemplate,   garantieReminderEmailHtml, monthlyReportHtml,
  parisDayStart, parisYmd, reminderEmailHtml, replyToFor, reviewEmailHtml, reviewUrlOf,
  samePhone, sendResend, simpleHtml, stopDevisReminders, textToHtml,
} from "./_lib/mail.js"
import { can, effectiveAknoPlan, loadEntitlements, type Entitlements, type Feature } from "./_lib/plans.js"
import { sendSms, smsConfigured } from "./_lib/sms.js"
import { sendAptSms, confirmSmsText, eveSmsText, onArriveSmsText, artisanSmsOn, appointmentMotif, companyOf as companyOfApt } from "./_lib/agendaSms.js"
import { consume, monthKey } from "./_lib/limits.js"
import { notifyArtisan } from "./_lib/push.js"
import { reportError } from "./_lib/monitoring.js"
import { sweepPhoneNumbers, twilioNumbers } from "./_lib/phoneProvision.js"
import { authed, isResult, parseBody, type Session } from "./_lib/http.js"
import { dueOf } from "./_lib/chain.js"
import { currencyFromLignes, factureCurrency, withCurrency } from "./_lib/currency.js"

type Json = Record<string, unknown>
type ApiResult = { status: number; body: Json }
type DevisRow = {
  id: string
  artisan_id: string
  numero: string
  client_nom: string
  client_email: string | null
  client_telephone: string | null
  objet: string | null
  statut: string
  token: string
  envoye_le: string | null
  relances: number | null
  relances_off: boolean | null
  reponse_client: string | null
  repondu_le: string | null
  total_ttc?: number | null
  lignes?: unknown
  created_at?: string | null
  derniere_relance?: string | null
}

type ArtisanRow = {
  id: string; prenom?: string | null; email?: string | null; entreprise_email?: string | null; entreprise_nom?: string | null
  nom_entreprise?: string | null; entreprise_telephone?: string | null; telephone?: string | null; avis_url?: string | null
  sms_enabled?: boolean | null; sms_sender?: string | null; rapport_mensuel?: boolean | null; iban?: string | null
  devis_couleur?: string | null
  conservation_enregistrements_jours?: number | null
  relances_auto?: boolean | null // update71 (migration 20261122_14) : relances d'impayés J+1/J+7/J+15 envoyées automatiquement
}

/** Cache par exécution : profil et droits de chaque artisan. */
function makeCtx(sb: SupabaseClient) {
  const artisans = new Map<string, ArtisanRow | null>()
  const ents = new Map<string, Entitlements>()
  const aknoPlans = new Map<string, ReturnType<typeof effectiveAknoPlan>>()
  return {
    async artisan(id: string) {
      if (!artisans.has(id)) {
        const { data } = await sb.from("artisans").select("*").eq("id", id).maybeSingle()
        artisans.set(id, (data || null) as ArtisanRow | null)
      }
      return artisans.get(id) || null
    },
    async can(id: string, f: Feature) {
      if (!ents.has(id)) ents.set(id, await loadEntitlements(sb, id))
      return can(ents.get(id)!, f)
    },
    async ent(id: string) {
      if (!ents.has(id)) ents.set(id, await loadEntitlements(sb, id))
      return ents.get(id)!
    },
    async isLite(id: string) {
      if (!aknoPlans.has(id)) {
        const { data } = await sb.from("subscriptions").select("plan, plan_override, status").eq("artisan_id", id).maybeSingle()
        aknoPlans.set(id, effectiveAknoPlan((data || null) as { plan?: string | null; plan_override?: string | null; status?: string | null } | null))
      }
      return aknoPlans.get(id) === "lite"
    },
  }
}
type Ctx = ReturnType<typeof makeCtx>
const companyOf = (a: ArtisanRow | null) => a?.entreprise_nom || a?.nom_entreprise || "votre artisan"

/** SMS seulement si Twilio est configuré, que l'artisan a activé les SMS, que son offre les inclut et qu'il reste du quota. */
async function trySms(sb: SupabaseClient, ctx: Ctx, artisanId: string, to: string | null | undefined, body: string, kind: Parameters<typeof sendSms>[1]["kind"]) {
  if (!smsConfigured() || !to) return false
  const a = await ctx.artisan(artisanId)
  if (!a?.sms_enabled || !await ctx.can(artisanId, "sms")) return false
  const ent = await ctx.ent(artisanId)
  if (!await consume(artisanId, "sms", monthKey(), ent.quotas.sms)) return false
  const r = await sendSms(sb, { artisanId, to, body, kind, sender: a.sms_sender || companyOf(a) })
  return r.ok
}

const CLOSED = new Set(["val", "ref", "perdu", "sans_reponse", "sans", "sans réponse", "brouillon"])

async function shouldStop(sb: SupabaseClient, d: DevisRow): Promise<string | null> {
  if (d.relances_off) return "off"
  if (CLOSED.has(d.statut)) return "status"
  if (d.reponse_client) return "reply"
  if (d.repondu_le && (d.statut === "val" || d.statut === "ref")) return "decided"
  if (d.client_telephone && d.envoye_le) {
    const { data: calls } = await sb.from("calls")
      .select("telephone_client")
      .eq("artisan_id", d.artisan_id)
      .gt("created_at", d.envoye_le)
      .limit(80)
    if ((calls || []).some(c => samePhone((c as { telephone_client?: string }).telephone_client, d.client_telephone))) {
      return "callback"
    }
  }
  return null
}

async function loadDevis(sb: SupabaseClient, id: string) {
  const { data } = await sb.from("devis").select("id, artisan_id, numero, client_nom, client_email, client_telephone, objet, statut, token, envoye_le, relances, relances_off, reponse_client, repondu_le, total_ttc, lignes, created_at, derniere_relance").eq("id", id).maybeSingle()
  const row = (data || null) as DevisRow | null
  if (row) row.statut = normStatut(row.statut)
  return row
}

async function processDueReminders(sb: SupabaseClient, ctx: Ctx, now: Date) {
  const sent: string[] = []
  const stopped: string[] = []
  const marked: string[] = []
  const errors: string[] = []
  const { data: due } = await sb.from("relances")
    .select("id, devis_id, type, client, artisan_id")
    .eq("statut", "prog")
    .not("devis_id", "is", null)
    .lte("scheduled_for", now.toISOString())
    .order("scheduled_for", { ascending: true })
    .limit(80)

  for (const row of due || []) {
    const relId = (row as { id: string }).id
    const devisId = String((row as { devis_id?: string }).devis_id || "")
    if (!devisId) continue
    const devis = await loadDevis(sb, devisId)
    if (!devis) {
      await sb.from("relances").update({ statut: "pause" }).eq("id", relId)
      continue
    }
    if (!await ctx.can(devis.artisan_id, "relances_devis")) continue   // offre expirée : on garde la relance en attente
    if (await ctx.isLite(devis.artisan_id)) continue
    const stop = await shouldStop(sb, devis)
    if (stop) {
      await stopDevisReminders(sb, devis.id)
      stopped.push(devis.id)
      continue
    }
    const artisan = await ctx.artisan(devis.artisan_id)
    const company = companyOf(artisan)
    const type = String((row as { type?: string }).type || "")
    const wave = Number(/j\+(\d+)/i.exec(type)?.[1] || 0)
    const { count: remaining } = await sb.from("relances").select("id", { count: "exact", head: true }).eq("devis_id", devis.id).eq("statut", "prog").neq("id", relId)
    const last = !remaining
    const acceptUrl = devis.token ? devisAcceptUrl(devis.token) : ""
    // Anti-doublon : on « réserve » la relance avant l'envoi ; une exécution parallèle ne la renverra pas.
    const { data: claimed } = await sb.from("relances").update({ sent_at: now.toISOString() }).eq("id", relId).eq("statut", "prog").is("sent_at", null).select("id")
    if (!claimed?.length) continue
    const release = () => sb.from("relances").update({ sent_at: null }).eq("id", relId).eq("statut", "prog")
    const email = (devis.client_email || "").trim()
    let ok = false
    let canal = ""
    if (email) {
      const mailed = await sendResend({
        to: email,
        subject: `Rappel — devis n° ${devis.numero} — ${company}`,
        html: reminderEmailHtml({ client: devis.client_nom, numero: devis.numero, objet: devis.objet || undefined, company, acceptUrl, wave, last, accent: artisan?.devis_couleur || undefined, montant: Number(devis.total_ttc) || 0, validUntil: devisValidUntil(devis), currency: currencyFromLignes((devis as { lignes?: unknown }).lignes) }),
        replyTo: replyToFor(devis.token, artisan?.entreprise_email || artisan?.email || undefined),
        company,
      })
      if (mailed.ok) { ok = true; canal = "E-mail" } else errors.push(`${devis.numero}: ${mailed.error}`)
    }
    // Complément SMS (update47) : seulement si activé et configuré
    const smsOk = acceptUrl ? await trySms(sb, ctx, devis.artisan_id, devis.client_telephone,
      `${company} : petit rappel concernant notre devis n° ${devis.numero}. Vous pouvez le consulter et le signer ici : ${acceptUrl}`, "relance_devis") : false
    if (smsOk) { ok = true; canal = canal ? "E-mail + SMS" : "SMS" }
    if (!ok) {
      await release()
      if (!email && !devis.client_telephone) {
        await sb.from("relances").update({ statut: "pause" }).eq("id", relId)
        stopped.push(devis.id)
      }
      continue
    }
    const sentAt = now.toISOString()
    await sb.from("relances").update({ statut: "env", sent_at: sentAt, canal, date_label: wave ? `Envoyée · J+${wave}` : "Envoyée" }).eq("id", relId)
    const count = Number(devis.relances || 0) + 1
    await sb.from("devis").update({ relances: count, derniere_relance: sentAt }).eq("id", devis.id)
    sent.push(devis.id)
    if (last && wave) {
      const again = await loadDevis(sb, devis.id)
      if (again && !await shouldStop(sb, again) && again.statut === "env") {
        await withStatut("sans_reponse", st => sb.from("devis").update({ statut: st }).eq("id", devis.id))
        marked.push(devis.id)
      }
    }
  }
  return { sent: sent.length, stopped: stopped.length, sans_reponse: marked.length, errors }
}

async function sweepPending(sb: SupabaseClient) {
  const { data: pending } = await sb.from("relances").select("devis_id").eq("statut", "prog").not("devis_id", "is", null).limit(200)
  const ids = [...new Set((pending || []).map(r => String((r as { devis_id?: string }).devis_id || "")).filter(Boolean))]
  let stopped = 0
  for (const id of ids) {
    const devis = await loadDevis(sb, id)
    if (!devis) continue
    const stop = await shouldStop(sb, devis)
    if (stop) {
      await stopDevisReminders(sb, devis.id)
      stopped++
    }
  }
  return stopped
}

async function resolveEmail(sb: SupabaseClient, apt: { artisan_id: string; client?: string | null; telephone_client?: string | null; email_client?: string | null }) {
  if (apt.email_client && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(apt.email_client)) return apt.email_client.trim()
  if (apt.client) {
    const { data: fromDevis } = await sb.from("devis").select("client_email, client_telephone, client_nom").eq("artisan_id", apt.artisan_id).ilike("client_nom", apt.client).not("client_email", "is", null).limit(8)
    const rows = fromDevis || []
    const byPhone = apt.telephone_client ? rows.find(d => d.client_email && samePhone(d.client_telephone, apt.telephone_client)) : undefined
    const hit = byPhone || rows.find(d => d.client_email)
    if (hit?.client_email) return String(hit.client_email)
    const { data: fromCalls } = await sb.from("calls").select("email_client, telephone_client, nom_client").eq("artisan_id", apt.artisan_id).ilike("nom_client", apt.client).not("email_client", "is", null).limit(8)
    const call = (fromCalls || []).find(c => c.email_client)
    if (call?.email_client) return String(call.email_client)
  }
  if (apt.telephone_client) {
    const { data: calls } = await sb.from("calls").select("email_client, telephone_client").eq("artisan_id", apt.artisan_id).not("email_client", "is", null).limit(40)
    const match = (calls || []).find(c => c.email_client && samePhone(c.telephone_client, apt.telephone_client))
    if (match?.email_client) return String(match.email_client)
  }
  return ""
}

async function processReviews(sb: SupabaseClient, ctx: Ctx, now: Date) {
  const today = parisYmd(now)
  const yesterday = addDaysYmd(today, -1)
  const from = parisDayStart(yesterday).toISOString()
  const to = parisDayStart(today).toISOString()
  const { data: apts } = await sb.from("appointments")
    .select("id, artisan_id, client, telephone_client, email_client, title, avis_envoye_le")
    .is("avis_envoye_le", null)
    .gte("end", from)
    .lt("end", to)
    .limit(80)

  let sent = 0
  const errors: string[] = []
  for (const apt of apts || []) {
    if (await ctx.isLite(apt.artisan_id)) continue
    if (!await ctx.can(apt.artisan_id, "avis")) continue
    const artisan = await ctx.artisan(apt.artisan_id)
    // update44 : plus de lien par défaut. Sans lien Google propre à l'artisan, on n'envoie rien.
    const reviewUrl = reviewUrlOf(artisan?.avis_url)
    if (!reviewUrl) continue
    const company = companyOf(artisan)
    const email = await resolveEmail(sb, apt)
    let canal = ""
    if (email) {
      const mailed = await sendResend({
        to: email,
        subject: `Votre avis compte — ${company}`,
        html: reviewEmailHtml({ client: apt.client || undefined, company, reviewUrl, title: apt.title || undefined }),
        company,
      })
      if (mailed.ok) canal = "E-mail"
      else errors.push(`${apt.client || apt.id}: ${mailed.error}`)
    }
    if (!canal) {
      const smsOk = await trySms(sb, ctx, apt.artisan_id, apt.telephone_client,
        `${company} : merci pour votre confiance ! Si l'intervention vous a plu, votre avis nous aide beaucoup : ${reviewUrl}`, "avis")
      if (smsOk) canal = "SMS"
    }
    if (!canal) continue
    const sentAt = now.toISOString()
    await sb.from("appointments").update({ avis_envoye_le: sentAt }).eq("id", apt.id)
    await sb.from("relances").insert({
      artisan_id: apt.artisan_id,
      client: apt.client || "Client",
      type: "Demande d'avis",
      canal,
      statut: "env",
      date_label: "Envoyée",
      appointment_id: apt.id,
      sent_at: sentAt,
    })
    sent++
  }
  return { sent, errors }
}

/* ---------- update47 : rappel SMS la veille du rendez-vous ---------- */
async function processAppointmentReminders(sb: SupabaseClient, ctx: Ctx, now: Date) {
  // Sans clés Twilio : no-op propre (0 envoyé), le cron reste vert.
  if (!smsConfigured()) return { sent: 0, confirm: 0, arrive: 0 }
  const today = parisYmd(now)
  const tomorrow = addDaysYmd(today, 1)
  let sent = 0, confirm = 0, arrive = 0

  // 1) Confirmation : RDV futurs pas encore confirmés par SMS
  const { data: toConfirm } = await sb.from("appointments")
    .select("id, artisan_id, telephone_client, start, adresse, ville, sms_confirm_at, status, kind, title, notes")
    .is("sms_confirm_at", null)
    .gt("start", now.toISOString())
    .limit(150)
  for (const apt of toConfirm || []) {
    if (await ctx.isLite(apt.artisan_id)) continue
    if (!apt.telephone_client) continue
    if (apt.status === "annule" || apt.kind === "absence") continue
    const { artisan } = await artisanSmsOn(sb, apt.artisan_id)
    const company = companyOfApt(artisan)
    const tel = artisan?.entreprise_telephone || artisan?.telephone || ""
    const motif = appointmentMotif(apt)
    const ok = await sendAptSms(sb, apt.artisan_id, apt.telephone_client, confirmSmsText(company, apt.start, apt, tel, motif), "confirm_rdv")
    if (ok.ok) { await sb.from("appointments").update({ sms_confirm_at: now.toISOString() }).eq("id", apt.id); confirm++ }
  }

  // 2) Rappel la veille
  const { data: apts } = await sb.from("appointments")
    .select("id, artisan_id, client, telephone_client, start, adresse, ville, kind, status, title, notes")
    .is("rappel_sms_le", null)
    .gte("start", parisDayStart(tomorrow).toISOString())
    .lt("start", parisDayStart(addDaysYmd(tomorrow, 1)).toISOString())
    .limit(150)
  for (const apt of apts || []) {
    if (await ctx.isLite(apt.artisan_id)) continue
    if (!apt.telephone_client) continue
    if (apt.status === "annule" || apt.kind === "absence") continue
    const { artisan } = await artisanSmsOn(sb, apt.artisan_id)
    const company = companyOfApt(artisan)
    const tel = artisan?.entreprise_telephone || artisan?.telephone || ""
    const motif = appointmentMotif(apt)
    const ok = await sendAptSms(sb, apt.artisan_id, apt.telephone_client, eveSmsText(company, apt.start, apt, tel, motif), "rappel_rdv")
    if (ok.ok) { await sb.from("appointments").update({ rappel_sms_le: now.toISOString() }).eq("id", apt.id); sent++ }
  }

  // 3) Filet « on arrive » si le pointage en_route n'a pas pu partir tout de suite
  const { data: going } = await sb.from("appointments")
    .select("id, artisan_id, telephone_client, start, travel_minutes, status, sms_on_the_way_at")
    .eq("status", "en_route")
    .is("sms_on_the_way_at", null)
    .limit(80)
  for (const apt of going || []) {
    if (await ctx.isLite(apt.artisan_id)) continue
    if (!apt.telephone_client) continue
    const { artisan } = await artisanSmsOn(sb, apt.artisan_id)
    const company = companyOfApt(artisan)
    const ok = await sendAptSms(sb, apt.artisan_id, apt.telephone_client, onArriveSmsText(company, apt.travel_minutes), "on_arrive")
    if (ok.ok) { await sb.from("appointments").update({ sms_on_the_way_at: now.toISOString() }).eq("id", apt.id); arrive++ }
  }
  return { sent, confirm, arrive }
}

/* ---------- update46 : relances d'impayés PRÉPARÉES, validées par l'artisan ---------- */
/* update71 : J+1, J+7, J+15 après l'échéance (envoyées seules si l'artisan a laissé « Relances automatiques » activé), puis
   mise en demeure à J+30 TOUJOURS à valider par l'artisan. Avant la migration 20261122_14 : tout reste à valider (comportement update46). */
export const IMPAYE_STEPS = [{ niveau: 1, days: 1 }, { niveau: 2, days: 7 }, { niveau: 3, days: 15 }, { niveau: 4, days: 30 }]

/** Jours minimum entre deux relances d'impayé : l'écart prévu entre les étapes (1 → 7 → 15 → 30). Une facture déjà très en
    retard ne reçoit donc pas trois relances trois jours de suite. */
function impayeGapOk(next: { niveau: number; days: number }, existing: { niveau: number; prepared_at?: string | null; sent_at?: string | null }[], now: Date) {
  const prev = IMPAYE_STEPS.find(s => s.niveau === next.niveau - 1)
  if (!prev) return true
  const lastAt = Math.max(0, ...existing.map(r => Date.parse(r.sent_at || r.prepared_at || "") || 0))
  if (!lastAt) return true
  return now.getTime() - lastAt >= (next.days - prev.days) * 86400e3 - 6 * 3600e3
}

/** Ligne visible dans l'onglet Relance de l'app (la table facture_relances n'y est pas lue). */
async function upsertImpayeRelanceRow(sb: SupabaseClient, f: { id: string; artisan_id: string; client_nom?: string | null }, input: { niveau: number; days: number; sent: boolean; canal?: string; at: string }) {
  const row: Record<string, unknown> = {
    artisan_id: f.artisan_id,
    client: f.client_nom || "Client",
    type: input.niveau === 4 ? "Mise en demeure" : `Relance impayé ${input.niveau}/3`,
    canal: input.canal || "E-mail",
    statut: input.sent ? "env" : "prog",
    date_label: input.sent ? `Envoyée · J+${input.days}` : "À valider",
    facture_id: f.id,
    sent_at: input.sent ? input.at : null,
    ...(input.sent ? {} : { scheduled_for: input.at }),
  }
  const { data: pending } = await sb.from("relances").select("id").eq("facture_id", f.id).eq("statut", "prog").limit(1).maybeSingle()
  if (pending?.id) await sb.from("relances").update(row).eq("id", pending.id)
  else await sb.from("relances").insert(row)
}

export async function prepareFactureRelances(sb: SupabaseClient, ctx: Ctx, now: Date) {
  const today = parisYmd(now)
  const { data: due } = await sb.from("factures")
    .select("id, artisan_id, numero, statut, client_nom, client_pro, client_email, client_telephone, total_ttc, acompte_deduit, retenue_garantie_pct, date_echeance, type, token, lignes, devis_id")
    .in("statut", ["emise", "envoyee"])
    .eq("relances_off", false)
    .neq("type", "avoir")
    .lt("date_echeance", today)
    .limit(200)
  let prepared = 0, sent = 0
  for (const f of due || []) {
    if (!f.numero || !f.date_echeance) continue
    if (!await ctx.can(f.artisan_id, "relances_impayes")) continue
    const ttc = await dueOf(sb, f)
    if (ttc <= 0) continue
    const late = Math.round((parisDayStart(today).getTime() - parisDayStart(String(f.date_echeance)).getTime()) / 86400e3)
    const { data: existing } = await sb.from("facture_relances").select("niveau, statut, prepared_at, sent_at").eq("facture_id", f.id)
    if ((existing || []).some(r => r.statut === "a_valider")) continue   // l'artisan n'a pas encore traité la précédente
    const maxLevel = Math.max(0, ...(existing || []).map(r => Number(r.niveau)))
    const next = IMPAYE_STEPS.find(s => s.niveau === maxLevel + 1)
    if (!next || late < next.days) continue
    if (!impayeGapOk(next, existing || [], now)) continue
    const artisan = await ctx.artisan(f.artisan_id)
    const company = companyOf(artisan)
    const link = f.token && appUrl() ? `${appUrl()}/payer/${f.token}` : undefined
    const currency = await factureCurrency(sb, f)
    const tpl = impayeTemplate({ niveau: next.niveau, client: f.client_nom || undefined, numero: f.numero, company, ttc, currency, echeance: f.date_echeance, pro: !!f.client_pro, iban: artisan?.iban, payUrl: link })
    // update71 : envoi automatique des 3 premières relances (jamais la mise en demeure)
    if (artisan?.relances_auto === true && next.niveau < 4 && f.client_email && !await ctx.isLite(f.artisan_id)) {
      const mailed = await sendResend({ to: f.client_email, subject: tpl.sujet, html: emailShell(textToHtml(tpl.corps)), replyTo: artisan.entreprise_email || artisan.email || undefined, company })
      const sms = await trySms(sb, ctx, f.artisan_id, f.client_telephone, `${company} : rappel, la facture n° ${f.numero} (${withCurrency(formatEuro(ttc), currency)}) reste à régler.${link ? ` ${link}` : ""}`, "relance_facture")
      if (mailed.ok || sms) {
        const canal = mailed.ok && sms ? "E-mail + SMS" : mailed.ok ? "E-mail" : "SMS"
        const { error } = await sb.from("facture_relances").insert({ artisan_id: f.artisan_id, facture_id: f.id, niveau: next.niveau, statut: "envoyee", canal, sujet: tpl.sujet, corps: tpl.corps, sent_at: now.toISOString() })
        if (!error) {
          await upsertImpayeRelanceRow(sb, f, { niveau: next.niveau, days: next.days, sent: true, canal, at: now.toISOString() })
          sent++
          continue
        }
      }
    }
    const { error } = await sb.from("facture_relances").insert({ artisan_id: f.artisan_id, facture_id: f.id, niveau: next.niveau, statut: "a_valider", sujet: tpl.sujet, corps: tpl.corps })
    if (error) continue
    await upsertImpayeRelanceRow(sb, f, { niveau: next.niveau, days: next.days, sent: false, at: now.toISOString() })
    prepared++
    await notifyArtisan(f.artisan_id, {
      title: next.niveau === 4 ? "Mise en demeure à valider" : "Relance d'impayé à valider",
      body: `Facture ${f.numero} · ${f.client_nom || "Client"} · ${withCurrency(formatEuro(ttc), currency)} · ${late} j de retard`,
      url: "/factures",
      tag: `impaye-${f.id}`,
      kind: "relance",
    })
  }
  return { prepared, sent }
}

/** update71 · Devis envoyé resté sans signature 30 jours après l'envoi → « perdu » (sorti du « reste à signer »). */
export const LOST_AFTER_DAYS = 30
export async function markLostDevis(sb: SupabaseClient, now: Date) {
  const limit = new Date(now.getTime() - LOST_AFTER_DAYS * 86400e3).toISOString()
  const { data } = await sb.from("devis").select("id").in("statut", ["env", "envoye", "sans_reponse"]).lt("envoye_le", limit).limit(300)
  let lost = 0
  for (const d of data || []) {
    const { error } = await withStatut("perdu", st => sb.from("devis").update({ statut: st }).eq("id", d.id).in("statut", ["env", "envoye", "sans_reponse"]))
    if (!error) { lost++; await stopDevisReminders(sb, d.id) }
  }
  return { lost }
}

/* ---------- update46 : alertes d'expiration du dossier de conformité ---------- */
const DOC_LABEL: Record<string, string> = { urssaf: "Attestation de vigilance Urssaf", kbis: "Extrait Kbis", decennale: "Attestation d'assurance décennale", rc_pro: "Attestation RC Pro", rge: "Certificat RGE", qualibat: "Qualification Qualibat", fiscale: "Attestation de régularité fiscale", autre: "Document" }

async function conformiteAlerts(sb: SupabaseClient, ctx: Ctx, now: Date) {
  const today = parisYmd(now)
  const horizon = addDaysYmd(today, 30)
  const { data: docs } = await sb.from("documents_conformite")
    .select("id, artisan_id, type, libelle, date_expiration, alerte_j30_le, alerte_j7_le, alerte_expire_le")
    .not("date_expiration", "is", null)
    .lte("date_expiration", horizon)
    .limit(300)
  let alerts = 0
  for (const d of docs || []) {
    if (!await ctx.can(d.artisan_id, "conformite")) continue
    const days = Math.round((parisDayStart(String(d.date_expiration)).getTime() - parisDayStart(today).getTime()) / 86400e3)
    let col: "alerte_expire_le" | "alerte_j7_le" | "alerte_j30_le" | null = null
    if (days < 0 && !d.alerte_expire_le) col = "alerte_expire_le"
    else if (days >= 0 && days <= 7 && !d.alerte_j7_le) col = "alerte_j7_le"
    else if (days > 7 && days <= 30 && !d.alerte_j30_le) col = "alerte_j30_le"
    if (!col) continue
    const name = d.libelle || DOC_LABEL[d.type] || "Document"
    const msg = days < 0 ? `${name} a expiré le ${frDate(d.date_expiration)}.` : `${name} expire le ${frDate(d.date_expiration)} (dans ${days} jour${days > 1 ? "s" : ""}).`
    await notifyArtisan(d.artisan_id, { title: "Dossier de conformité", body: msg, url: "/conformite", tag: `conf-${d.id}` })
    const artisan = await ctx.artisan(d.artisan_id)
    const to = artisan?.entreprise_email || artisan?.email
    if (to) {
      await sendResend({
        to,
        subject: days < 0 ? `Document expiré : ${name}` : `À renouveler : ${name}`,
        html: simpleHtml(days < 0 ? "Un document de votre dossier a expiré" : "Un document de votre dossier arrive à échéance", [msg, "Téléversez la nouvelle version dans Akno → Réglages → Dossier de conformité pour que vos donneurs d'ordre disposent toujours d'un dossier à jour."], { label: "Ouvrir Akno", url: appUrl() }),
      })
    }
    await sb.from("documents_conformite").update({ [col]: now.toISOString() }).eq("id", d.id)
    alerts++
  }
  return { alerts }
}

/* ---------- Rapport mensuel (le 1er du mois, heure de Paris) ---------- */
async function monthlyReports(sb: SupabaseClient, ctx: Ctx, now: Date, force = false) {
  const today = parisYmd(now)
  if (!force && !today.endsWith("-01")) return { sent: 0 }
  const firstThis = `${today.slice(0, 7)}-01`
  const prevYmd = addDaysYmd(firstThis, -1)
  const period = prevYmd.slice(0, 7)
  const from = parisDayStart(`${period}-01`).toISOString()
  const to = parisDayStart(firstThis).toISOString()
  const monthLabel = new Date(`${period}-15T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })
  const { data: list } = await sb.from("artisans").select("id").eq("rapport_mensuel", true).limit(500)
  let sent = 0
  for (const { id } of list || []) {
    if (!await ctx.can(id, "rapport_mensuel")) continue
    const { data: done } = await sb.from("rapports_mensuels").select("period").eq("artisan_id", id).eq("period", period).maybeSingle()
    if (done) continue
    const artisan = await ctx.artisan(id)
    const email = artisan?.entreprise_email || artisan?.email
    if (!email) continue
    const [calls, urgent, rdv, devisSent, devisAcc, relances, factures, payees, avis, leads, usage] = await Promise.all([
      sb.from("calls").select("id", { count: "exact", head: true }).eq("artisan_id", id).gte("created_at", from).lt("created_at", to),
      sb.from("calls").select("id", { count: "exact", head: true }).eq("artisan_id", id).gte("created_at", from).lt("created_at", to).in("urgence", ["urgent", "Urgent", "haute", "oui"]),
      sb.from("appointments").select("id", { count: "exact", head: true }).eq("artisan_id", id).gte("created_at", from).lt("created_at", to),
      sb.from("devis").select("id", { count: "exact", head: true }).eq("artisan_id", id).gte("envoye_le", from).lt("envoye_le", to),
      sb.from("devis").select("total_ttc").eq("artisan_id", id).in("statut", ["val", "accepte"]).gte("repondu_le", from).lt("repondu_le", to),
      sb.from("relances").select("id", { count: "exact", head: true }).eq("artisan_id", id).eq("statut", "env").gte("sent_at", from).lt("sent_at", to),
      sb.from("factures").select("total_ttc, type").eq("artisan_id", id).not("numero", "is", null).gte("date_emission", `${period}-01`).lt("date_emission", firstThis),
      sb.from("factures").select("total_ttc, acompte_deduit").eq("artisan_id", id).eq("statut", "payee").gte("payee_le", from).lt("payee_le", to),
      sb.from("appointments").select("id", { count: "exact", head: true }).eq("artisan_id", id).gte("avis_envoye_le", from).lt("avis_envoye_le", to),
      sb.from("leads").select("id", { count: "exact", head: true }).eq("artisan_id", id).gte("created_at", from).lt("created_at", to),
      sb.from("usage_counters").select("count").eq("artisan_id", id).eq("metric", "voice_seconds").eq("period", period).maybeSingle(),
    ])
    const sum = (rows: unknown, key = "total_ttc") => (Array.isArray(rows) ? rows : []).reduce((a: number, r) => a + Number((r as Record<string, unknown>)[key] || 0), 0)
    const facturesRows = (factures.data || []).filter(f => f.type !== "avoir")
    const stats = {
      calls: calls.count || 0, urgent: urgent.count || 0, rdv: rdv.count || 0,
      devis_sent: devisSent.count || 0, devis_accepted: (devisAcc.data || []).length, devis_accepted_ttc: sum(devisAcc.data),
      relances: relances.count || 0, factures: facturesRows.length, factures_ttc: sum(facturesRows),
      encaisse_ttc: sum(payees.data) - sum(payees.data, "acompte_deduit"),
      avis: avis.count || 0, leads: leads.count || 0,
      minutes: Math.round(Number((usage.data as { count?: number } | null)?.count || 0) / 60),
    }
    const mailed = await sendResend({ to: email, subject: `Votre mois avec Akno — ${monthLabel}`, html: monthlyReportHtml({ company: companyOf(artisan), monthLabel, stats, appUrl: appUrl() }) })
    if (!mailed.ok) continue
    await sb.from("rapports_mensuels").insert({ artisan_id: id, period, stats })
    sent++
  }
  return { sent }
}

/* ---------- RGPD : purge des enregistrements au-delà de la durée de conservation ---------- */
async function purgeRecordings(sb: SupabaseClient, now: Date) {
  const { data: list } = await sb.from("artisans").select("id, conservation_enregistrements_jours").limit(1000)
  let purged = 0
  for (const a of list || []) {
    const days = Math.max(1, Number(a.conservation_enregistrements_jours) || 180)
    const before = new Date(now.getTime() - days * 86400e3).toISOString()
    const { data: calls } = await sb.from("calls").select("id, recording_url").eq("artisan_id", a.id).not("recording_url", "is", null).lt("created_at", before).limit(100)
    const rows = (calls || []).filter(c => c.recording_url && !/^https?:/i.test(String(c.recording_url)))
    if (!rows.length) continue
    await sb.storage.from("recordings").remove(rows.map(c => String(c.recording_url)))
    await sb.from("calls").update({ recording_url: null }).in("id", rows.map(c => c.id))
    purged += rows.length
  }
  return { purged }
}

async function executeDevisRelanceSend(
  sb: SupabaseClient,
  ctx: Ctx,
  devis: DevisRow,
  rel: { id: string; type?: string | null } | null,
  now: Date,
): Promise<{ ok: boolean; error?: string }> {
  if (!await ctx.can(devis.artisan_id, "relances_devis")) {
    return { ok: false, error: "Les relances de devis ne sont pas incluses dans ton offre." }
  }

  const artisan = await ctx.artisan(devis.artisan_id)
  const company = companyOf(artisan)
  const type = String(rel?.type || "Relance manuelle")
  const wave = Number(/j\+(\d+)/i.exec(type)?.[1] || 0)
  const relId = rel?.id
  let last = true
  if (relId) {
    const { count: remaining } = await sb
      .from("relances")
      .select("id", { count: "exact", head: true })
      .eq("devis_id", devis.id)
      .eq("statut", "prog")
      .neq("id", relId)
    last = !remaining
  }

  const acceptUrl = devis.token ? devisAcceptUrl(devis.token) : ""
  const email = (devis.client_email || "").trim()
  let ok = false
  let canal = ""
  if (email) {
    const mailed = await sendResend({
      to: email,
      subject: `Rappel — devis n° ${devis.numero} — ${company}`,
      html: reminderEmailHtml({
        client: devis.client_nom,
        numero: devis.numero,
        objet: devis.objet || undefined,
        company,
        acceptUrl,
        wave,
        last,
        accent: artisan?.devis_couleur || undefined,
        montant: Number(devis.total_ttc) || 0,
        validUntil: devisValidUntil(devis),
        currency: currencyFromLignes((devis as { lignes?: unknown }).lignes),
      }),
      replyTo: replyToFor(devis.token, artisan?.entreprise_email || artisan?.email || undefined),
      company,
    })
    if (mailed.ok) { ok = true; canal = "E-mail" }
    else return { ok: false, error: "L'e-mail de relance n'a pas pu partir. Réessaie dans un instant." }
  }
  const smsOk = acceptUrl ? await trySms(
    sb,
    ctx,
    devis.artisan_id,
    devis.client_telephone,
    `${company} : petit rappel concernant notre devis n° ${devis.numero}. Vous pouvez le consulter et le signer ici : ${acceptUrl}`,
    "relance_devis",
  ) : false
  if (smsOk) { ok = true; canal = canal ? "E-mail + SMS" : "SMS" }
  if (!ok) {
    return {
      ok: false,
      error: !email && !devis.client_telephone
        ? "Ajoute l'e-mail ou le portable du client pour pouvoir le relancer."
        : "La relance n'a pas pu partir. Réessaie dans un instant.",
    }
  }

  const sentAt = now.toISOString()
  if (relId) {
    await sb
      .from("relances")
      .update({
        statut: "env",
        sent_at: sentAt,
        canal,
        date_label: wave ? `Envoyée · J+${wave}` : "Envoyée",
      })
      .eq("id", relId)
  } else {
    await sb.from("relances").insert({
      artisan_id: devis.artisan_id,
      client: devis.client_nom,
      type,
      canal,
      statut: "env",
      date_label: wave ? `Envoyée · J+${wave}` : "Envoyée",
      devis_id: devis.id,
      sent_at: sentAt,
    })
  }
  const count = Number(devis.relances || 0) + 1
  await sb
    .from("devis")
    .update({ relances: count, derniere_relance: sentAt })
    .eq("id", devis.id)
  return { ok: true }
}

async function manualDevisRelance(
  sb: SupabaseClient,
  ctx: Ctx,
  artisanId: string,
  devisId: string,
  now: Date,
): Promise<ApiResult> {
  const devis = await loadDevis(sb, devisId)
  if (!devis || devis.artisan_id !== artisanId) {
    return { status: 404, body: { error: "Devis introuvable." } }
  }
  // Relance manuelle : l'artisan décide (un devis « sans réponse » ou « perdu » peut être relancé), sauf cas absurdes.
  if (devis.statut === "val") return { status: 409, body: { error: "Ce devis est signé : plus besoin de relancer." } }
  if (devis.statut === "ref") return { status: 409, body: { error: "Ce devis a été refusé par ton client." } }
  if (devis.statut === "brouillon" || devis.statut === "aval" || !devis.envoye_le) {
    return { status: 409, body: { error: "Envoie d'abord le devis : il n'est pas encore parti chez ton client." } }
  }
  if (devis.derniere_relance && now.getTime() - Date.parse(devis.derniere_relance) < 20 * 3600e3) {
    return { status: 409, body: { error: "Ton client a déjà été relancé aujourd'hui. Réessaie demain." } }
  }
  const { data: rel } = await sb
    .from("relances")
    .select("id, type")
    .eq("devis_id", devisId)
    .eq("statut", "prog")
    .order("scheduled_for", { ascending: true })
    .limit(1)
    .maybeSingle()
  const result = await executeDevisRelanceSend(
    sb,
    ctx,
    devis,
  rel as { id: string; type?: string | null } | null,
    now,
  )
  if (!result.ok) return { status: 502, body: { ok: false, error: result.error } }
  return { status: 200, body: { ok: true } }
}

/** « Pause » / « Arrêter les relances » depuis l'app : plus aucune relance automatique pour ce document. */
async function pauseRelances(sb: SupabaseClient, artisanId: string, body: Json): Promise<ApiResult> {
  const devisId = String(body.devis_id || "").trim()
  const factureId = String(body.facture_id || "").trim()
  if (!devisId && !factureId) return { status: 400, body: { error: "Document manquant." } }
  const table = devisId ? "devis" : "factures"
  const id = devisId || factureId
  const { data: doc } = await sb.from(table).select("id").eq("id", id).eq("artisan_id", artisanId).maybeSingle()
  if (!doc) return { status: 404, body: { error: devisId ? "Devis introuvable." : "Facture introuvable." } }
  await sb.from(table).update({ relances_off: true }).eq("id", id)
  await sb.from("relances").update({ statut: "pause" }).eq(devisId ? "devis_id" : "facture_id", id).eq("statut", "prog")
  if (factureId) await sb.from("facture_relances").update({ statut: "ignoree" }).eq("facture_id", id).eq("statut", "a_valider")
  return { status: 200, body: { ok: true } }
}

async function manualFactureRelance(
  sb: SupabaseClient,
  ctx: Ctx,
  artisanId: string,
  factureId: string,
  now: Date,
): Promise<ApiResult> {
  const { data: f } = await sb
    .from("factures")
    .select(
      "id, artisan_id, numero, client_nom, client_pro, client_email, client_telephone, total_ttc, acompte_deduit, retenue_garantie_pct, date_echeance, type, token, statut, relances_off, lignes, devis_id",
    )
    .eq("id", factureId)
    .eq("artisan_id", artisanId)
    .maybeSingle()
  if (!f) return { status: 404, body: { error: "Facture introuvable." } }
  if (f.statut === "payee" || f.statut === "annulee") {
    return { status: 409, body: { error: f.statut === "payee" ? "Cette facture est réglée : plus besoin de relancer." : "Cette facture est annulée." } }
  }
  if (!await ctx.can(f.artisan_id, "relances_impayes")) {
    return { status: 403, body: { error: "Les relances d'impayés ne sont pas incluses dans ton offre." } }
  }

  if (!f.numero) return { status: 409, body: { error: "Émets et envoie la facture avant de la relancer." } }
  if (f.type === "avoir") return { status: 409, body: { error: "Un avoir ne se relance pas." } }

  const today = parisYmd(now)
  const ttc = await dueOf(sb, f)
  if (ttc <= 0) return { status: 409, body: { error: "Il ne reste rien à régler sur cette facture." } }
  if (f.date_echeance && String(f.date_echeance) >= today) {
    return { status: 409, body: { error: `La facture n'est pas encore échue (échéance le ${frDate(f.date_echeance)}).` } }
  }
  const late = f.date_echeance ? Math.round((parisDayStart(today).getTime() - parisDayStart(String(f.date_echeance)).getTime()) / 86400e3) : 0
  const { data: existingRaw } = await sb
    .from("facture_relances")
    .select("id, niveau, statut, prepared_at, sent_at")
    .eq("facture_id", f.id)
  const existing = existingRaw || []
  const lastSent = Math.max(0, ...existing.map((r) => Date.parse(r.sent_at || "") || 0))
  if (lastSent && now.getTime() - lastSent < 20 * 3600e3) {
    return { status: 409, body: { error: "Ton client a déjà été relancé aujourd'hui. Réessaie demain." } }
  }
  // Une relance préparée (« à valider ») est celle qu'on envoie ; sinon l'étape suivante.
  const pending = existing.find((r) => r.statut === "a_valider")
  const maxSent = Math.max(0, ...existing.filter((r) => r.statut !== "a_valider").map((r) => Number(r.niveau)))
  const niveau = pending ? Number(pending.niveau) : maxSent + 1
  const next = IMPAYE_STEPS.find((s) => s.niveau === niveau)
  if (!next) {
    return { status: 409, body: { error: "La mise en demeure a déjà été envoyée. Étape suivante : courrier recommandé ou injonction de payer." } }
  }
  if (next.niveau === 4 && !pending && late < next.days) {
    return { status: 409, body: { error: `Les 3 relances sont parties. La mise en demeure sera proposée à J+${next.days} après l'échéance.` } }
  }

  const artisan = await ctx.artisan(f.artisan_id)
  const company = companyOf(artisan)
  const link = f.token && appUrl() ? `${appUrl()}/payer/${f.token}` : undefined
  const currency = await factureCurrency(sb, f)
  const tpl = impayeTemplate({
    niveau: next.niveau,
    client: f.client_nom || undefined,
    numero: f.numero,
    company,
    ttc,
    currency,
    echeance: f.date_echeance,
    pro: !!f.client_pro,
    iban: artisan?.iban,
    payUrl: link,
  })

  const email = (f.client_email || "").trim()
  let ok = false
  let canal = ""
  if (email) {
    const mailed = await sendResend({
      to: email,
      subject: tpl.sujet,
      html: emailShell(textToHtml(tpl.corps)),
      replyTo: artisan?.entreprise_email || artisan?.email || undefined,
      company,
    })
    if (mailed.ok) { ok = true; canal = "E-mail" }
    else return { status: 502, body: { ok: false, error: "L'e-mail de relance n'a pas pu partir. Réessaie dans un instant." } }
  }
  const sms = await trySms(
    sb,
    ctx,
    f.artisan_id,
    f.client_telephone,
    `${company} : rappel, la facture n° ${f.numero} (${withCurrency(formatEuro(ttc), currency)}) reste à régler.${link ? ` ${link}` : ""}`,
    "relance_facture",
  )
  if (sms) { ok = true; canal = canal ? "E-mail + SMS" : "SMS" }
  if (!ok) {
    return {
      status: 400,
      body: {
        ok: false,
        error: !email && !f.client_telephone
          ? "Ajoute l'e-mail ou le portable du client pour pouvoir le relancer."
          : "La relance n'a pas pu partir. Réessaie dans un instant.",
      },
    }
  }

  const sentAt = now.toISOString()
  if (pending) {
    await sb.from("facture_relances").update({ statut: "envoyee", canal, sujet: tpl.sujet, corps: tpl.corps, sent_at: sentAt }).eq("id", pending.id)
  } else {
    await sb.from("facture_relances").insert({
      artisan_id: f.artisan_id,
      facture_id: f.id,
      niveau: next.niveau,
      statut: "envoyee",
      canal,
      sujet: tpl.sujet,
      corps: tpl.corps,
      sent_at: sentAt,
    })
  }
  await upsertImpayeRelanceRow(sb, f, { niveau: next.niveau, days: next.days, sent: true, canal, at: sentAt })
  return { status: 200, body: { ok: true } }
}

export async function handleManualRelance(
  session: Session,
  body: Json,
): Promise<ApiResult> {
  const devisId = String(body.devis_id || "").trim()
  const factureId = String(body.facture_id || "").trim()
  if (!devisId && !factureId) {
    return { status: 400, body: { error: "devis_id ou facture_id requis." } }
  }
  if (devisId && factureId) {
    return { status: 400, body: { error: "Un seul document à la fois." } }
  }

  let sb: SupabaseClient
  try {
    sb = adminClient()
  } catch {
    return { status: 503, body: { error: "Configuration serveur incomplète." } }
  }
  const ctx = makeCtx(sb)
  const now = new Date()
  if (String(body.action || "") === "pause") return pauseRelances(sb, session.userId, body)
  if (devisId) return manualDevisRelance(sb, ctx, session.userId, devisId, now)
  return manualFactureRelance(sb, ctx, session.userId, factureId, now)
}

function ymdShift(ymd: string, years: number, months: number) {
  const [y, m, d] = ymd.split("-").map(Number)
  const dt = new Date(Date.UTC(y + years, m - 1 + months, d))
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

function frShort(ymd: string) {
  return new Date(`${ymd}T12:00:00`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

type GarantiePrefs = {
  rappelParfaitAchevement: boolean
  rappelGarantieDecennale: boolean
  monthsBefore: number
}

function readGarantiePrefs(config: unknown): GarantiePrefs {
  const blob = config && typeof config === "object" ? (config as { chantier_reglages?: { garanties?: Record<string, unknown> } }).chantier_reglages : undefined
  const g = blob?.garanties
  const prevent = g?.mePrevenir === "1m" ? 1 : 2
  return {
    rappelParfaitAchevement: g?.rappelParfaitAchevement !== false,
    rappelGarantieDecennale: g?.rappelGarantieDecennale !== false,
    monthsBefore: prevent,
  }
}

async function processGarantieReminders(sb: SupabaseClient, now: Date) {
  const today = parisYmd(now)
  const { data, error } = await sb
    .from("chantiers")
    .select("id, artisan_id, title, client_nom, termine_at, garantie_pa_notifiee_at, garantie_dec_notifiee_at")
    .not("termine_at", "is", null)
    .limit(500)
  if (error || !data?.length) return { sent: 0 }
  const prefsCache = new Map<string, GarantiePrefs & { email: string }>()
  let sent = 0
  for (const row of data) {
    const chantier = row as {
      id: string
      artisan_id: string
      title: string | null
      client_nom: string | null
      termine_at: string
      garantie_pa_notifiee_at: string | null
      garantie_dec_notifiee_at: string | null
    }
    let prefs = prefsCache.get(chantier.artisan_id)
    if (!prefs) {
      const { data: artisan } = await sb
        .from("artisans")
        .select("email, entreprise_email, reception_config")
        .eq("id", chantier.artisan_id)
        .maybeSingle()
      const email = String(artisan?.entreprise_email || artisan?.email || "").trim()
      prefs = { ...readGarantiePrefs(artisan?.reception_config), email }
      prefsCache.set(chantier.artisan_id, prefs)
    }
    const done = parisYmd(new Date(chantier.termine_at))
    const client = (chantier.client_nom || "").trim() || "Client"
    const title = (chantier.title || "Chantier").trim()
    const checks: { kind: "pa" | "dec"; due: string; column: "garantie_pa_notifiee_at" | "garantie_dec_notifiee_at"; label: string; already: string | null; on: boolean }[] = [
      {
        kind: "pa",
        due: ymdShift(done, 1, 0),
        column: "garantie_pa_notifiee_at",
        label: "Garantie de parfait achèvement",
        already: chantier.garantie_pa_notifiee_at,
        on: prefs.rappelParfaitAchevement,
      },
      {
        kind: "dec",
        due: ymdShift(done, 10, 0),
        column: "garantie_dec_notifiee_at",
        label: "Garantie décennale",
        already: chantier.garantie_dec_notifiee_at,
        on: prefs.rappelGarantieDecennale,
      },
    ]
    for (const check of checks) {
      if (!check.on || check.already) continue
      const openFrom = ymdShift(check.due, 0, -prefs.monthsBefore)
      if (today < openFrom || today >= check.due) continue
      const claimedAt = new Date().toISOString()
      const { data: claimed } = await sb
        .from("chantiers")
        .update({ [check.column]: claimedAt })
        .eq("id", chantier.id)
        .is(check.column, null)
        .select("id")
      if (!claimed?.length) continue
      const sentence = `${check.label} : ${title} (${client}) se termine le ${frShort(check.due)}`
      const url = `${appUrl() || ""}/?chantier=${chantier.id}`
      const pushResult = await notifyArtisan(chantier.artisan_id, {
        title: check.label,
        body: sentence,
        url,
        tag: `garantie-${check.kind}-${chantier.id}`,
      })
      const pushOk = pushResult.ok
      let emailOk = false
      let emailError = prefs.email ? "" : "Aucune adresse e-mail artisan."
      if (prefs.email) {
        const mailResult = await sendResend({
          to: prefs.email,
          subject: sentence,
          html: garantieReminderEmailHtml({ sentence, url }),
          replyTo: replyToFor(undefined, prefs.email),
        })
        emailOk = mailResult.ok
        if (!mailResult.ok) emailError = mailResult.error
      }
      if (pushOk || emailOk) {
        sent += 1
      } else {
        await sb.from("chantiers").update({ [check.column]: null }).eq("id", chantier.id)
        await reportError(new Error("Rappel garantie : push et e-mail en échec"), {
          route: "relances",
          step: "garanties",
          chantier_id: chantier.id,
          garantie: check.kind,
          push_error: pushResult.error || "notification non envoyée",
          email_error: emailError,
        })
      }
    }
  }
  return { sent }
}

export async function handleRelancesCron(authorization?: string, opts?: { forceReport?: boolean }): Promise<ApiResult> {
  const secret = env("CRON_SECRET")
  if (!secret) return { status: 503, body: { error: "CRON_SECRET n'est pas configuré." } }
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : ""
  if (token !== secret) return { status: 401, body: { error: "Non autorisé." } }

  let sb: SupabaseClient
  try { sb = adminClient() }
  catch { return { status: 503, body: { error: "SUPABASE_SERVICE_ROLE_KEY n'est pas configurée." } } }

  const now = new Date()
  const ctx = makeCtx(sb)
  // Chaque étape est isolée : une erreur sur l'une n'empêche pas les suivantes.
  const step = async <T,>(name: string, fn: () => Promise<T>): Promise<T | { error: string }> => {
    try { return await fn() } catch (e) {
      await reportError(e, { route: "relances", step: name })
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }
  const stopped = await step("sweep", () => sweepPending(sb))
  const reminders = await step("devis", () => processDueReminders(sb, ctx, now))
  const reviews = await step("avis", () => processReviews(sb, ctx, now))
  const rdv = await step("rappel_rdv", () => processAppointmentReminders(sb, ctx, now))
  const garanties = await step("garanties", () => processGarantieReminders(sb, now))
  const impayes = await step("impayes", () => prepareFactureRelances(sb, ctx, now))
  const perdus = await step("perdus", () => markLostDevis(sb, now))
  const conformite = await step("conformite", () => conformiteAlerts(sb, ctx, now))
  const rapports = await step("rapport", () => monthlyReports(sb, ctx, now, !!opts?.forceReport))
  const purge = await step("purge", () => purgeRecordings(sb, now))
  const phones = await step("phones", () => sweepPhoneNumbers(sb, now, { twilio: twilioNumbers() }))
  await step("rate_limits", async () => { await sb.rpc("purge_rate_limits"); return true })
  return {
    status: 200,
    body: { ok: true, sweep_stopped: stopped, reminders, reviews, rdv, garanties, impayes, perdus, conformite, rapports, purge, phones },
  }
}

type Res = { status: (n: number) => Res; json: (b: unknown) => void; setHeader: (k: string, v: string) => void; end: () => void }

export default async function handler(
  req: {
    method?: string
    headers: Record<string, string | string[] | undefined>
    body?: unknown
    url?: string
  },
  res: Res,
) {
  res.setHeader("Cache-Control", "no-store")
  if (req.method === "OPTIONS") { res.status(204).end(); return }
  const raw = req.headers.authorization ?? req.headers.Authorization
  const auth = Array.isArray(raw) ? raw[0] : raw

  if (req.method === "POST") {
    const input = parseBody(req.body)
    if (String(input.action || "") === "manual" || String(input.action || "") === "pause") {
      const session = await authed(auth)
      if (isResult(session)) {
        res.status(session.status).json(session.body)
        return
      }
      const { status, body } = await handleManualRelance(session, input)
      res.status(status).json(body)
      return
    }
  }

  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "Méthode non autorisée." })
    return
  }
  const { status, body } = await handleRelancesCron(auth, {
    forceReport: /[?&]report=1/.test(String(req.url || "")),
  })
  res.status(status).json(body)
}
