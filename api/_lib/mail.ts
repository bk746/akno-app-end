import { createClient, type SupabaseClient } from "@supabase/supabase-js"

export type Json = Record<string, unknown>
const TZ = "Europe/Paris"

export const env = (name: string) => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name]
/** update44 : plus de lien d'avis par défaut. Sans lien propre à l'artisan, aucune demande d'avis ne part. */
export function reviewUrlOf(raw?: string | null) {
  const u = (raw || "").trim()
  if (!u || u === "https://g.page/r/CUFA_AEl10CzECE/review") return ""
  return /^https?:\/\//i.test(u) ? u : ""
}

export function looksLikeEmail(s: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch))
}

export function appUrl() {
  const explicit = (env("APP_URL") || "").trim().replace(/\/$/, "")
  if (explicit) return explicit
  const vercel = (env("VERCEL_URL") || "").trim().replace(/\/$/, "")
  if (vercel) return vercel.startsWith("http") ? vercel : `https://${vercel}`
  return ""
}

export function resendFrom(company?: string | null) {
  const raw = (env("RESEND_FROM") || "Akno <onboarding@resend.dev>").trim()
  const name = (company || "").replace(/["<>\r\n]/g, "").trim().slice(0, 60)
  if (!name) return raw
  const m = raw.match(/<([^>]+)>/)
  const addr = m ? m[1] : raw
  // « Plomberie Martin via Akno » <notifications@akno.ai> : le client reconnaît son artisan
  return `"${name} via Akno" <${addr}>`
}

export function devisAcceptUrl(token: string) {
  const base = appUrl()
  return base ? `${base}/accept/${token}` : ""
}

export function replyToFor(token?: string | null, artisanEmail?: string) {
  const domain = (env("RESEND_INBOUND_DOMAIN") || "").trim().replace(/^@/, "")
  if (domain && token) return `devis+${token}@${domain}`
  if (artisanEmail && looksLikeEmail(artisanEmail)) return artisanEmail.trim()
  return undefined
}

export function adminClient() {
  const url = env("VITE_SUPABASE_URL") || env("SUPABASE_URL")
  const key = env("SUPABASE_SERVICE_ROLE_KEY")
  if (!url || !key) throw new Error("Configuration Supabase service role manquante.")
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

export async function sendResend(input: {
  to: string
  subject: string
  html: string
  replyTo?: string
  company?: string | null
  attachments?: { filename: string; content: string }[]
}): Promise<{ ok: true } | { ok: false; missingKey?: boolean; error: string }> {
  const key = env("RESEND_API_KEY")
  if (!key) {
    return { ok: false, missingKey: true, error: "L'envoi d'e-mail n'est pas configuré (RESEND_API_KEY manquante)." }
  }
  const payload: Json = { from: resendFrom(input.company), to: [input.to], subject: input.subject, html: input.html }
  if (input.replyTo) payload.reply_to = input.replyTo
  if (input.attachments?.length) payload.attachments = input.attachments
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) return { ok: false, error: "L'e-mail n'a pas pu être envoyé." }
  return { ok: true }
}

/** Couleur des documents de l'artisan (Réglages → devis_couleur), sinon bleu système. */
export function emailAccent(raw?: unknown) {
  const c = String(raw || "").trim()
  return /^#[0-9a-f]{6}$/i.test(c) ? c : "#007AFF"
}

/** Texte lisible sur la couleur du bouton (contraste) : blanc sur couleur foncée, noir sur couleur claire. */
function onAccent(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4) })
  const l = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
  return l > 0.45 ? "#000000" : "#ffffff"
}

export function emailButton(url: string, label: string, accent?: string) {
  const bg = emailAccent(accent)
  return `<p style="margin:28px 0 12px">
  <a href="${escapeHtml(url)}" style="display:inline-block;background:${bg};color:${onAccent(bg)};padding:14px 24px;border-radius:12px;text-decoration:none;font-weight:600;font-size:16px">${escapeHtml(label)}</a>
</p>`
}

/** Enveloppe commune des e-mails client : police système, largeur lisible, fond blanc. */
export function emailShell(inner: string) {
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#1c1c1e;max-width:560px">
${inner}
</div>`
}

function ctaBlock(acceptUrl: string, company: string, accent?: string, attached = true) {
  if (!acceptUrl) {
    return `<p>${attached ? "Le devis PDF est joint à cet e-mail. " : ""}Pour toute question, il vous suffit de répondre à ce message.</p>`
  }
  return `${emailButton(acceptUrl, "Consulter et signer le devis", accent)}
<p style="color:#555;font-size:14px">La signature se fait en ligne en quelques secondes, depuis votre téléphone ou votre ordinateur. Vous pouvez aussi refuser le devis en ligne, ou répondre à cet e-mail pour échanger avec ${escapeHtml(company)}.</p>`
}

/** Fin de validité d'un devis : même calcul que l'aperçu (date de création + meta.validite, 30 j par défaut). */
export function devisValidUntil(devis: { lignes?: unknown; created_at?: string | null }): string | null {
  const meta = Array.isArray(devis.lignes) ? (devis.lignes.find(x => x && typeof x === "object" && (x as { k?: string }).k === "meta") as { m?: { validite?: unknown } } | undefined) : undefined
  const days = Number(meta?.m?.validite) > 0 ? Number(meta?.m?.validite) : 30
  const d = devis.created_at ? new Date(devis.created_at) : new Date()
  if (Number.isNaN(d.getTime())) return null
  d.setDate(d.getDate() + days)
  return d.toISOString()
}

function devisSummary(input: { montant?: number; validUntil?: string | null }) {
  const parts: string[] = []
  if (typeof input.montant === "number" && input.montant > 0) parts.push(`Montant : <strong>${euro(input.montant)} TTC</strong>`)
  if (input.validUntil) parts.push(`Valable jusqu'au <strong>${escapeHtml(frDate(input.validUntil))}</strong>`)
  return parts.length ? `<p>${parts.join("<br/>")}</p>` : ""
}

export function chantierRapportEmailHtml(input: {
  client?: string
  title?: string
  company: string
}) {
  const who = input.client ? ` ${escapeHtml(input.client)}` : ""
  const about = input.title ? ` « ${escapeHtml(input.title)} »` : ""
  return `<p>Bonjour${who},</p>
<p>Veuillez trouver ci-joint le rapport de fin de chantier${about}.</p>
<p>Nous restons à votre disposition pour toute question : il vous suffit de répondre à cet e-mail.</p>
<p>Cordialement,<br/>${escapeHtml(input.company)}</p>`
}

export function devisEmailHtml(input: { client?: string; numero: string; objet?: string; company: string; acceptUrl: string; accent?: string; montant?: number; validUntil?: string | null }) {
  const who = input.client ? ` ${escapeHtml(input.client)}` : ""
  return emailShell(`<p>Bonjour${who},</p>
<p>Veuillez trouver ci-joint le devis n° ${escapeHtml(String(input.numero))}${input.objet ? ` concernant « ${escapeHtml(input.objet)} »` : ""}.</p>
${devisSummary(input)}
${ctaBlock(input.acceptUrl, input.company, input.accent)}
<p>Cordialement,<br/>${escapeHtml(input.company)}</p>`)
}

export function reminderEmailHtml(input: { client?: string; numero: string; objet?: string; company: string; acceptUrl: string; wave?: number; last?: boolean; accent?: string; montant?: number; validUntil?: string | null }) {
  const who = input.client ? ` ${escapeHtml(input.client)}` : ""
  const intro = !input.last
    ? `Nous nous permettons de revenir vers vous au sujet du devis n° ${escapeHtml(String(input.numero))}${input.objet ? ` concernant « ${escapeHtml(input.objet)} »` : ""}. Avez-vous pu le consulter ?`
    : `Nous vous envoyons un dernier rappel au sujet du devis n° ${escapeHtml(String(input.numero))}${input.objet ? ` (« ${escapeHtml(input.objet)} »)` : ""}. Il reste à votre disposition si vous souhaitez l'accepter ou l'ajuster.`
  return emailShell(`<p>Bonjour${who},</p>
<p>${intro}</p>
${devisSummary(input)}
${ctaBlock(input.acceptUrl, input.company, input.accent, false)}
<p>Si vous avez déjà répondu, merci de ne pas tenir compte de ce message.</p>
<p>Cordialement,<br/>${escapeHtml(input.company)}</p>`)
}

export function reviewEmailHtml(input: { client?: string; company: string; reviewUrl: string; title?: string }) {
  const who = input.client ? ` ${escapeHtml(input.client)}` : ""
  const about = input.title ? ` concernant « ${escapeHtml(input.title)} »` : ""
  return `<p>Bonjour${who},</p>
<p>Merci pour votre confiance${about}. Si l'intervention vous a convenu, votre avis aide d'autres clients à nous trouver.</p>
<p style="margin:28px 0 12px">
  <a href="${escapeHtml(input.reviewUrl)}" style="display:inline-block;background:#0E8F8F;color:#ffffff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600;font-size:15px">Laisser un avis</a>
</p>
<p>Merci encore,<br/>${escapeHtml(input.company)}</p>`
}

/** Date/heure RDV en Europe/Paris : « lundi 14 décembre à 9 h » */
export function bookingWhenLabelParis(startIso: string): string {
  const day = new Date(startIso).toLocaleDateString("fr-FR", {
    timeZone: TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
  })
  const p = parisParts(new Date(startIso))
  const hour = Number(p.hour)
  const minute = Number(p.minute)
  const time = minute === 0 ? `${hour} h` : `${hour} h ${pad(minute)}`
  return `${day} à ${time}`
}

export function bookingDurationLabelFr(startIso: string, endIso: string): string {
  const min = Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60_000))
  if (min <= 0) return ""
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h && m) return `${h} h ${m} min`
  if (h) return h === 1 ? "1 h" : `${h} h`
  return `${m} min`
}

export function publicBookingConfirmEmailHtml(input: {
  clientName?: string
  company: string
  whenLabel: string
  durationLabel: string
  adresse: string
  motif?: string
  companyPhone?: string
  /** Affiche « Vous recevrez un SMS de rappel la veille » seulement si le rappel SMS partira vraiment
   *  (Twilio configuré, artisan hors Lite avec SMS agenda actifs, client sur un mobile). */
  smsReminder?: boolean
}): string {
  const who = input.clientName?.trim() ? ` ${escapeHtml(input.clientName.trim())}` : ""
  const details: string[] = [
    `<p style="margin:0 0 8px"><strong>Date et heure :</strong> ${escapeHtml(input.whenLabel)}</p>`,
  ]
  if (input.durationLabel) {
    details.push(`<p style="margin:0 0 8px"><strong>Durée :</strong> ${escapeHtml(input.durationLabel)}</p>`)
  }
  details.push(`<p style="margin:0 0 8px"><strong>Adresse :</strong> ${escapeHtml(input.adresse)}</p>`)
  if (input.motif) {
    details.push(`<p style="margin:0 0 8px"><strong>Motif :</strong> ${escapeHtml(input.motif)}</p>`)
  }
  if (input.companyPhone?.trim()) {
    details.push(
      `<p style="margin:0 0 8px"><strong>Contact :</strong> ${escapeHtml(input.company)} – ${escapeHtml(input.companyPhone.trim())}</p>`,
    )
  }
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:16px;line-height:1.55;color:#1c1c1e;max-width:520px">
<h1 style="font-size:22px;font-weight:700;margin:0 0 16px">Votre rendez-vous est confirmé</h1>
<p>Bonjour${who},</p>
<p>Votre rendez-vous avec <strong>${escapeHtml(input.company)}</strong> est bien enregistré.</p>
${details.join("\n")}
<p style="margin:16px 0 0">En cas d'empêchement, merci de prévenir au moins 24&nbsp;h à l'avance.</p>
${input.smsReminder ? `<p style="margin:8px 0 0">Vous recevrez un SMS de rappel la veille.</p>\n` : ""}<p style="margin:24px 0 0">Cordialement,<br/>${escapeHtml(input.company)}</p>
</div>`
}

function parisParts(d: Date) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  })
  return Object.fromEntries(fmt.formatToParts(d).filter(x => x.type !== "literal").map(x => [x.type, x.value])) as Record<string, string>
}

function pad(n: number) { return String(n).padStart(2, "0") }

type RecapRow = [label: string, value: string | null | undefined]

function recapTable(rows: RecapRow[]) {
  const kept = rows.filter(([, v]) => !!(v && String(v).trim()))
  if (!kept.length) return ""
  return `<table style="border-collapse:collapse;width:100%;max-width:520px;font-size:15px;margin:8px 0 0">${kept.map(([a, b]) => `<tr><td style="padding:8px 12px 8px 0;border-bottom:1px solid #eee;color:#6e6e73;vertical-align:top;white-space:nowrap">${escapeHtml(a)}</td><td style="padding:8px 0;border-bottom:1px solid #eee;font-weight:600">${escapeHtml(String(b).trim()).replace(/\n/g, "<br/>")}</td></tr>`).join("")}</table>`
}

/** E-mail récapitulatif envoyé à l'artisan quand la réceptionniste IA termine un appel. */
export function artisanCallRecapEmailHtml(input: {
  client: string
  telephone?: string | null
  email?: string | null
  adresse?: string | null
  motif?: string | null
  resume?: string | null
  rdvLabel?: string | null
  rappel?: string | null
  urgent?: boolean
  url: string
}): string {
  const title = input.urgent ? "Appel urgent reçu par votre réceptionniste" : "Nouvel appel reçu par votre réceptionniste"
  const lead = input.rdvLabel
    ? `Un rendez-vous a été pris pour le ${escapeHtml(input.rdvLabel)}.`
    : input.rappel
      ? "Le client souhaite être rappelé."
      : "Voici le résumé de l'appel."
  return emailShell(`<h1 style="font-size:21px;font-weight:700;margin:0 0 12px">${escapeHtml(title)}</h1>
<p style="margin:0 0 8px">${lead}</p>
${recapTable([
    ["Client", input.client],
    ["Téléphone", input.telephone],
    ["E-mail", input.email],
    ["Adresse", input.adresse],
    ["Motif", input.motif],
    ["Rendez-vous", input.rdvLabel],
    ["Rappel", input.rappel],
    ["Résumé", input.resume],
  ])}
${emailButton(input.url, "Ouvrir dans Réception")}
<p style="color:#8e8e93;font-size:12px;margin:16px 0 0">Akno · message automatique</p>`)
}

/** E-mail récapitulatif envoyé à l'artisan pour un rendez-vous pris sans appel (réservation en ligne, etc.). */
export function artisanBookingRecapEmailHtml(input: {
  client: string
  telephone?: string | null
  email?: string | null
  whenLabel: string
  motif?: string | null
  adresse?: string | null
  sourceLabel?: string | null
  url: string
}): string {
  return emailShell(`<h1 style="font-size:21px;font-weight:700;margin:0 0 12px">Nouveau rendez-vous</h1>
<p style="margin:0 0 8px">${escapeHtml(input.client)} a pris rendez-vous${input.sourceLabel ? ` ${escapeHtml(input.sourceLabel)}` : ""}.</p>
${recapTable([
    ["Client", input.client],
    ["Date et heure", input.whenLabel],
    ["Téléphone", input.telephone],
    ["E-mail", input.email],
    ["Motif", input.motif],
    ["Adresse", input.adresse],
  ])}
${emailButton(input.url, "Ouvrir l'agenda")}
<p style="color:#8e8e93;font-size:12px;margin:16px 0 0">Akno · message automatique</p>`)
}

export function parisYmd(d = new Date()) {
  const p = parisParts(d)
  return `${p.year}-${p.month}-${p.day}`
}

export function addDaysYmd(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

export function zonedTimeToUtc(y: number, m: number, d: number, h: number, min: number) {
  const utcGuess = Date.UTC(y, m - 1, d, h, min, 0)
  const p = parisParts(new Date(utcGuess))
  const asIf = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute))
  return new Date(utcGuess + (Date.UTC(y, m - 1, d, h, min) - asIf))
}

export function parisDayStart(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number)
  return zonedTimeToUtc(y, m, d, 0, 0)
}

function nineParis(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number)
  return zonedTimeToUtc(y, m, d, 9, 0).toISOString()
}

function formatRelLabel(n: number, ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number)
  const label = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
  return `J+${n} · ${label}`
}

export function reminderDelays(raw?: unknown): number[] {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const d = (raw as { devis?: unknown }).devis
    if (d !== undefined) return reminderDelays(d)
  }
  const arr = Array.isArray(raw) ? raw.map(Number).filter(n => Number.isFinite(n) && n >= 1 && n <= 60) : []
  const uniq = [...new Set(arr)].sort((a, b) => a - b).slice(0, 3)
  return uniq.length ? uniq : [3, 7]
}

export async function scheduleDevisReminders(sb: SupabaseClient, input: {
  artisanId: string
  devisId: string
  client: string
  envoyeLe: string
  delays?: number[]
  canal?: string
}) {
  const sentYmd = parisYmd(new Date(input.envoyeLe))
  const rows = reminderDelays(input.delays).map(n => {
    const ymd = addDaysYmd(sentYmd, n)
    return {
      artisan_id: input.artisanId,
      client: input.client,
      type: `Relance devis J+${n}`,
      canal: input.canal || "E-mail",
      statut: "prog",
      date_label: formatRelLabel(n, ymd),
      devis_id: input.devisId,
      scheduled_for: nineParis(ymd),
    }
  })
  const { data: existing } = await sb.from("relances").select("type").eq("devis_id", input.devisId)
  const have = new Set((existing || []).map(r => String((r as { type?: string }).type)))
  const toInsert = rows.filter(r => !have.has(r.type))
  if (toInsert.length) await sb.from("relances").insert(toInsert)
}

export async function stopDevisReminders(sb: SupabaseClient, devisId: string, opts?: { markResponded?: boolean }) {
  await sb.from("relances").update({ statut: "pause" }).eq("devis_id", devisId).eq("statut", "prog")
  if (opts?.markResponded) {
    await sb.from("relances").update({ statut: "rep" }).eq("devis_id", devisId).eq("statut", "env")
  }
}

export function samePhone(a?: string | null, b?: string | null) {
  const norm = (p?: string | null) => (p || "").replace(/\D/g, "").replace(/^33/, "0")
  const x = norm(a), y = norm(b)
  if (!x || !y || x.length < 8 || y.length < 8) return false
  return x === y || x.slice(-9) === y.slice(-9)
}

const euro = (n: number) => `${(Math.round(n * 100) / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, " ")} €`
export const formatEuro = euro
export const frDate = (iso?: string | null) => iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("fr-FR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }) : ""

export function factureEmailHtml(input: { client?: string; numero: string; objet?: string; company: string; ttc: number; echeance?: string | null; iban?: string | null; bic?: string | null; avoir?: boolean; payUrl?: string; accent?: string; acompte?: boolean }) {
  const who = input.client ? ` ${escapeHtml(input.client)}` : ""
  const what = input.avoir ? "l'avoir" : input.acompte ? "la facture d'acompte" : "la facture"
  const amountLabel = input.avoir ? "d'un montant de" : "d'un montant à régler de"
  return emailShell(`<p>Bonjour${who},</p>
<p>Veuillez trouver ci-joint ${what} n° ${escapeHtml(input.numero)}${input.objet ? ` concernant « ${escapeHtml(input.objet)} »` : ""}, ${amountLabel} <strong>${euro(input.ttc)} TTC</strong>.</p>
${!input.avoir && input.echeance ? `<p>Date d'échéance : <strong>${escapeHtml(frDate(input.echeance))}</strong>.</p>` : ""}
${!input.avoir && input.payUrl ? emailButton(input.payUrl, "Voir et régler la facture", input.accent) : ""}
${!input.avoir && input.iban ? `<p>Règlement par virement :<br/>IBAN <strong>${escapeHtml(input.iban)}</strong>${input.bic ? `<br/>BIC <strong>${escapeHtml(input.bic)}</strong>` : ""}<br/>Référence à indiquer : <strong>${escapeHtml(input.numero)}</strong></p>` : ""}
${input.avoir ? "<p>Cet avoir annule ou réduit le montant de la facture concernée.</p>" : ""}
<p>Cordialement,<br/>${escapeHtml(input.company)}</p>`)
}

/** Modèles de relance d'impayé. Niveau 1 : rappel courtois · 2 : relance · 3 : relance ferme · 4 : mise en demeure. */
export function impayeTemplate(input: { niveau: number; client?: string; numero: string; company: string; ttc: number; echeance?: string | null; pro: boolean; iban?: string | null; payUrl?: string }) {
  const who = input.client ? ` ${input.client}` : ""
  const due = frDate(input.echeance)
  const penal = input.pro
    ? "\n\nConformément aux articles L441-10 et D441-5 du Code de commerce, tout retard de paiement entraîne des pénalités de retard au taux de trois fois le taux d'intérêt légal ainsi qu'une indemnité forfaitaire pour frais de recouvrement de 40 €."
    : ""
  const pay = (input.payUrl ? `\n\nPour consulter et régler la facture : ${input.payUrl}` : "") + (input.iban ? `\n\nRèglement possible par virement : IBAN ${input.iban} (référence : ${input.numero})` : "")
  const sign = `\n\nCordialement,\n${input.company}`
  const amount = euro(input.ttc)
  if (input.niveau <= 1) return {
    sujet: `Rappel — facture n° ${input.numero}`,
    corps: `Bonjour${who},\n\nSauf erreur de notre part, la facture n° ${input.numero} d'un montant de ${amount} TTC, arrivée à échéance le ${due}, reste à régler.\n\nSi le paiement a été effectué entre-temps, merci de ne pas tenir compte de ce message.${pay}${sign}`,
  }
  if (input.niveau === 2) return {
    sujet: `Relance — facture n° ${input.numero} impayée`,
    corps: `Bonjour${who},\n\nNous revenons vers vous au sujet de la facture n° ${input.numero} (${amount} TTC), échue depuis le ${due}, qui demeure impayée à ce jour.\n\nMerci de procéder au règlement dans les meilleurs délais ou de nous contacter en cas de difficulté.${pay}${penal}${sign}`,
  }
  if (input.niveau === 3) return {
    sujet: `Dernière relance avant procédure — facture n° ${input.numero}`,
    corps: `Bonjour${who},\n\nMalgré nos précédentes relances, la facture n° ${input.numero} d'un montant de ${amount} TTC, échue le ${due}, n'a toujours pas été réglée.\n\nNous vous demandons de régulariser cette situation sous 8 jours. À défaut, nous serons contraints d'engager une procédure de recouvrement.${pay}${penal}${sign}`,
  }
  return {
    sujet: `Mise en demeure de payer — facture n° ${input.numero}`,
    corps: `Bonjour${who},\n\nPar la présente, nous vous mettons en demeure de régler sous 8 jours la somme de ${amount} TTC correspondant à la facture n° ${input.numero}, échue le ${due}.\n\nÀ défaut de paiement dans ce délai, nous saisirons la juridiction compétente (injonction de payer) sans autre avis.${penal}${pay}\n\nPour une mise en demeure ayant valeur de preuve, nous vous recommandons de doubler ce message d'un envoi en recommandé avec accusé de réception.${sign}`,
  }
}

export function textToHtml(text: string) {
  return text.split(/\n{2,}/).map(p => `<p>${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`).join("\n")
}

export function garantieReminderEmailHtml(input: { sentence: string; url: string }) {
  return simpleHtml("Rappel de garantie", [input.sentence], { label: "Ouvrir le chantier", url: input.url })
}

export function simpleHtml(title: string, lines: string[], cta?: { label: string; url: string }) {
  return `<p style="font-size:17px;font-weight:600">${escapeHtml(title)}</p>
${lines.map(l => `<p>${escapeHtml(l)}</p>`).join("\n")}
${cta?.url ? `<p style="margin:24px 0"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#111;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">${escapeHtml(cta.label)}</a></p>` : ""}
<p style="color:#888;font-size:12px">Akno · message automatique</p>`
}

export function monthlyReportHtml(input: { company: string; monthLabel: string; stats: Record<string, number>; appUrl: string }) {
  const s = input.stats
  const rows: [string, string][] = [
    ["Appels reçus par la réceptionniste", String(s.calls || 0)],
    ["Dont urgences", String(s.urgent || 0)],
    ["Rendez-vous pris", String(s.rdv || 0)],
    ["Devis envoyés", String(s.devis_sent || 0)],
    ["Devis acceptés", `${s.devis_accepted || 0} (${euro(s.devis_accepted_ttc || 0)} TTC)`],
    ["Relances envoyées", String(s.relances || 0)],
    ["Factures émises", `${s.factures || 0} (${euro(s.factures_ttc || 0)} TTC)`],
    ["Factures encaissées", euro(s.encaisse_ttc || 0)],
    ["Demandes d'avis envoyées", String(s.avis || 0)],
    ["Demandes arrivées par le site", String(s.leads || 0)],
    ["Minutes de réceptionniste", String(s.minutes || 0)],
  ]
  return `<p style="font-size:20px;font-weight:600">Votre mois avec Akno — ${escapeHtml(input.monthLabel)}</p>
<p>Bonjour ${escapeHtml(input.company)}, voici le résumé de votre activité.</p>
<table style="border-collapse:collapse;width:100%;max-width:520px;font-size:14px">${rows.map(([a, b]) => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee;color:#555">${escapeHtml(a)}</td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;font-weight:600">${escapeHtml(b)}</td></tr>`).join("")}</table>
${input.appUrl ? `<p style="margin:24px 0"><a href="${escapeHtml(input.appUrl)}" style="display:inline-block;background:#111;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">Ouvrir Akno</a></p>` : ""}
<p style="color:#888;font-size:12px">Vous recevez ce rapport car il est activé dans Réglages → Rapport mensuel.</p>`
}
