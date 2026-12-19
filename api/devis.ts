import { avoirsTtcOf, dueOf, payUrl } from "./_lib/chain.js"
import { currencyFromLignes, factureCurrency, withCurrency, withFxEmission } from "./_lib/currency.js"
import { fxRateFor } from "./_lib/fx.js"
import { sendSmsMetered, smsConfigured, toE164 } from "./_lib/sms.js"
import type { SupabaseClient } from "@supabase/supabase-js"
import { adminClient, devisAcceptUrl, devisEmailHtml, devisValidUntil, emailShell, env, factureEmailHtml, looksLikeEmail, reminderDelays, replyToFor, scheduleDevisReminders, sendResend, textToHtml } from "./_lib/mail.js"
import { notifyArtisan } from "./_lib/push.js"
import { authed as authSession, isResult, nativeCors } from "./_lib/http.js"
import { can, loadEntitlements, upgradeError, type Entitlements } from "./_lib/plans.js"
import { consume, monthKey, rateLimit, usage } from "./_lib/limits.js"
import { PLAN_LIMITS, type PlanId as AknoPlanId } from "../src/onboarding/plans.js"
import { reportError } from "./_lib/monitoring.js"
import { normStatut, withStatut } from "./_lib/devisStatut.js"
import { devisHash, logEvent } from "./_lib/signature.js"
import { acompteLines, cleanLines, devisToFactureLines, computeFacture, r2, situationLines, soldeLines, type FLine } from "./_lib/factureCalc.js"
import { transcriptToPlainText } from "../src/lib/voice/transcriptClean.js"

type Json = Record<string, unknown>
type Line = { l: string; q: number; u: string; pu: number; tv: number }
type ApiResult = { status: number; body: Json }

type ArtisanNameRow = {
  nom_entreprise?: string | null
  entreprise_nom?: string | null
  prenom?: string | null
}

function artisanDisplayName(
  artisan: ArtisanNameRow | null | undefined,
  fallback = "votre artisan",
): string {
  const nom = String(artisan?.entreprise_nom || artisan?.nom_entreprise || "").trim()
  if (nom) return nom
  const prenom = String(artisan?.prenom ?? "").trim()
  if (prenom) return prenom
  return fallback
}

const CHAT_MODEL = () => env("XAI_CHAT_MODEL") || "grok-4-latest"
const ENVOIS_METRIC = "envois"
const MIN_PDF_BYTES = 1024

/** Retire le préfixe data-URI et tout espace (Gmail / Resend exigent du base64 pur). */
function stripPdfBase64(raw: unknown): string {
  let s = String(raw ?? "").trim()
  if (!s) return ""
  const m = /^data:application\/pdf(?:;[^,]*)?;base64,/i.exec(s)
  if (m) s = s.slice(m[0].length)
  else if (/^data:/i.test(s) && s.includes("base64,")) {
    s = s.slice(s.indexOf("base64,") + 7)
  }
  return s.replace(/\s+/g, "")
}

function assertEmailPdfAttachment(
  raw: unknown,
  filenameRaw: unknown,
  fallbackFilename: string,
): { attachment: { filename: string; content: string; content_type: string } } | { error: string } {
  const content = stripPdfBase64(raw)
  if (!content) return { error: "PDF manquant." }
  if (!/^[A-Za-z0-9+/]+=*$/.test(content)) {
    return { error: "Le PDF joint est invalide (encodage base64)." }
  }
  let bytes: Buffer
  try {
    bytes = Buffer.from(content, "base64")
  } catch {
    return { error: "Le PDF joint est invalide." }
  }
  if (bytes.length < MIN_PDF_BYTES) {
    return {
      error:
        "Le PDF est vide ou illisible. Ouvre la fiche, vérifie le bouton PDF, puis réessaie l'envoi.",
    }
  }
  if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return { error: "Le fichier joint n'est pas un PDF valide." }
  }
  const filename =
    String(filenameRaw || fallbackFilename).replace(/[^\w.\-À-ÿ ]+/g, "") ||
    fallbackFilename
  return {
    attachment: { filename, content, content_type: "application/pdf" },
  }
}

/** AD-51 · Forfait effectif lu en BASE (table subscriptions, plan_override, accès bêta), jamais dans
    user_metadata.plan que l'artisan peut modifier lui-même avec auth.updateUser. */
async function aknoPlanFromSession(supabase: SupabaseClient, userId: string): Promise<AknoPlanId | null> {
  const ent = await loadEntitlements(supabase, userId)
  if (!ent.billingEnabled) return null
  return ent.aknoPlan
}

async function envoisQuotaBody(
  artisanId: string,
  plan: AknoPlanId | null,
): Promise<{ used: number; limit: number | null; plan: AknoPlanId | null }> {
  const period = monthKey()
  const used = await usage(artisanId, ENVOIS_METRIC, period)
  const limit =
    plan === "lite" ? PLAN_LIMITS.lite.envoisParMois : null
  return { used, limit, plan }
}

async function assertLiteEnvoisAllowed(
  artisanId: string,
  plan: AknoPlanId | null,
): Promise<ApiResult | null> {
  if (plan !== "lite") return null
  const { used, limit } = await envoisQuotaBody(artisanId, plan)
  if (limit !== null && used >= limit) {
    return { status: 403, body: { error: "limite_envois", used, limit } }
  }
  return null
}

async function recordEnvoisSuccess(artisanId: string): Promise<void> {
  await consume(artisanId, ENVOIS_METRIC, monthKey(), 0, 1)
}

async function handleEnvoisUsage(
  authorization?: string,
): Promise<ApiResult> {
  const session = await authSession(authorization)
  if (isResult(session)) return session
  const { supabase, userId } = session
  const plan = await aknoPlanFromSession(supabase, userId)
  return { status: 200, body: await envoisQuotaBody(userId, plan) }
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

function totals(lines: Line[]) {
  const ht = lines.reduce((a, x) => a + x.q * x.pu, 0)
  const tva = lines.reduce((a, x) => a + x.q * x.pu * x.tv / 100, 0)
  const rates = [...new Set(lines.map(x => x.tv))]
  return { ht: round2(ht), tva: round2(tva), ttc: round2(ht + tva), tva_taux: rates.length === 1 ? rates[0] : rates.includes(10) ? 10 : rates[0] || 20 }
}

function asLines(raw: unknown): Line[] {
  if (!Array.isArray(raw)) return []
  const out: Line[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const o = item as Record<string, unknown>
    const l = String(o.l ?? o.designation ?? o.libelle ?? "").trim()
    const q = Number(o.q ?? o.qty ?? o.quantite)
    const pu = Number(o.pu ?? o.prix ?? o.prix_ht)
    const u = String(o.u ?? o.unite ?? "u").trim() || "u"
    const tv = Number(o.tv ?? o.tva ?? o.tva_taux)
    if (!l || !Number.isFinite(q) || q <= 0 || !Number.isFinite(pu) || pu < 0) continue
    const rate = tv === 5.5 || tv === 10 || tv === 20 ? tv : 20
    out.push({ l: l.slice(0, 280), q: round2(q), u: u.slice(0, 12), pu: round2(pu), tv: rate })
  }
  return out.slice(0, 16)
}

/** update52 : lignes d'un devis pour la facture (update71 : déplacé dans _lib/factureCalc pour la chaîne devis → acompte). */
const devisLines = (raw: unknown): Line[] => devisToFactureLines(raw) as Line[]

function parseModelJson(text: string): { objet?: string; lines: Line[] } {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "")
  const parsed = JSON.parse(cleaned) as { objet?: string; object?: string; lines?: unknown; lignes?: unknown }
  return { objet: String(parsed.objet || parsed.object || "").trim(), lines: asLines(parsed.lines || parsed.lignes) }
}

async function nextNumero(supabase: SupabaseClient) {
  // AD-78 · numérotation unifiée avec l'app : compteur atomique en base, format D-AAAA-NNN
  const { data, error } = await supabase.rpc("next_numero", { p_kind: "devis_annuel" })
  if (!error && typeof data === "string" && /^D-\d{4}-\d+$/.test(data)) return data
  // Repli (base indisponible) : max des numéros D-AAAA-NNN de l'année + 1
  const year = Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric" }).format(new Date()))
  const { data: rows } = await supabase.from("devis").select("numero").like("numero", "D-" + year + "-%").order("created_at", { ascending: false }).limit(200)
  let max = 0
  for (const r of rows || []) {
    const m = /^D-\d{4}-(\d{1,9})$/.exec(String((r as { numero?: string }).numero || ""))
    const n = m ? parseInt(m[1], 10) : 0
    if (Number.isFinite(n) && n > max) max = n
  }
  return "D-" + year + "-" + String(max + 1).padStart(3, "0")
}

const DRAFT_SYSTEM = `Tu es un métreur-devisieur BTP en France. À partir du compte rendu d'un appel, tu prépares un BROUILLON de devis (jamais un devis définitif).

Règles :
- Prix unitaires hors taxes, réalistes du marché français actuel pour un artisan TPE/PME.
- Sépare les postes pertinents : déplacement, fournitures, main-d'œuvre, protection / évacuation / petit matériel si utile.
- Quantités d'après les informations collectées. Si une dimension manque, fais une hypothèse raisonnable et indique-la dans la désignation entre parenthèses (ex. « surface estimée 8 m² »).
- Unités : u, h, m², ml, ens, forfait, kg, l selon le poste.
- TVA par ligne :
  · 10 : rénovation / amélioration d'un logement achevé depuis plus de 2 ans (fournitures posées + main-d'œuvre).
  · 5.5 : rénovation énergétique (isolation, pompe à chaleur, chauffe-eau thermodynamique, etc.).
  · 20 : construction neuve, dépannage hors rénovation, fournitures seules, client professionnel, ou doute fort.
  En cas de doute pour un particulier dans l'existant, applique 10, sinon 20.
- N'invente pas de prestations hors sujet. 3 à 8 lignes maximum.
- Si des tarifs artisan sont fournis, utilise-les pour les postes concernés (déplacement, diagnostic, taux horaire, forfait entretien chaudière). N'invente pas un forfait d'entretien s'il n'est pas listé.
- Réponds uniquement en JSON valide, sans markdown :
{"objet":"libellé court des travaux","lines":[{"l":"désignation","q":1,"u":"u","pu":120,"tv":10}]}`

export function formatArtisanTarifs(raw: unknown): string {
  if (!raw || typeof raw !== "object") return ""
  const t = raw as Record<string, unknown>
  const euro = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? `${String(v).replace(".", ",")} € HT` : null
  const lines: string[] = []
  const dep = euro(t.deplacement); if (dep) lines.push(`- Frais de déplacement : ${dep}`)
  const diag = euro(t.diagnostic); if (diag) lines.push(`- Frais de diagnostic : ${diag}`)
  const th = euro(t.tauxHoraire); if (th) lines.push(`- Taux horaire : ${th}`)
  const ent = euro(t.entretienChaudiere); if (ent) lines.push(`- Forfait entretien chaudière : ${ent}`)
  if (t.devisGratuit === true) lines.push("- Devis : gratuit")
  if (t.devisGratuit === false) lines.push("- Devis : payant")
  if (typeof t.majorationUrgence === "number" && Number.isFinite(t.majorationUrgence)) lines.push(`- Majoration urgence : +${t.majorationUrgence} %`)
  // AD-51 · catalogue de prix (Réglages › Prix) : prix de VENTE uniquement, jamais les prix d'achat ni les coûts.
  const cat = t.catalogue && typeof t.catalogue === "object" ? (t.catalogue as { articles?: unknown }).articles : null
  if (Array.isArray(cat)) {
    for (const a of cat.slice(0, 40)) {
      const art = (a ?? {}) as Record<string, unknown>
      const nom = typeof art.nom === "string" ? art.nom.trim().slice(0, 80) : ""
      const pv = euro(art.prixVenteHt)
      const unite = typeof art.unite === "string" ? art.unite : ""
      if (nom && pv && (art.prixVenteHt as number) > 0) lines.push(`- ${nom} : ${pv}${unite ? ` / ${unite}` : ""}`)
    }
  }
  if (!lines.length) return ""
  return `Tarifs de l'artisan (à utiliser pour les postes correspondants, sans inventer d'autres prix forfaitaires) :\n${lines.join("\n")}`
}

async function draftFromXai(input: {
  company?: string
  tradeHint?: string
  client?: string
  resume?: string
  motif?: string
  besoin?: string
  notes?: string
  transcript?: string
  adresse?: string
  tarifs?: string
}) {
  const apiKey = env("XAI_API_KEY")
  if (!apiKey) return { error: "La clé XAI_API_KEY n'est pas encore configurée sur Vercel.", status: 503 as const }
  const parts = [
    input.company ? `Entreprise : ${input.company}` : "",
    input.tradeHint ? `Activité : ${input.tradeHint}` : "",
    input.client ? `Client : ${input.client}` : "",
    input.adresse ? `Adresse du chantier : ${input.adresse}` : "",
    input.motif ? `Motif : ${input.motif}` : "",
    input.besoin ? `Détail du besoin : ${input.besoin}` : "",
    input.resume ? `Résumé de l'appel : ${input.resume}` : "",
    input.notes ? `Notes : ${input.notes}` : "",
    input.tarifs ? input.tarifs : "",
    input.transcript
      ? `Transcription :\n${transcriptToPlainText(input.transcript).slice(0, 8000)}`
      : "",
  ].filter(Boolean)
  const models = [CHAT_MODEL(), "grok-4-fast-non-reasoning", "grok-4-latest", "grok-4"].filter((m, i, a) => m && a.indexOf(m) === i)
  let lastError = "Impossible de générer le brouillon de devis pour le moment."
  for (const model of models) {
    const res = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [
          { role: "system", content: DRAFT_SYSTEM },
          { role: "user", content: parts.join("\n") || "Prépare un brouillon de devis à partir des informations disponibles." },
        ],
        response_format: { type: "json_object" },
      }),
    })
    if (!res.ok) {
      lastError = res.status === 404
        ? "Le modèle IA configuré est indisponible pour générer le devis."
        : "Impossible de générer le brouillon de devis pour le moment."
      continue
    }
    const data = await res.json() as { choices?: { message?: { content?: string } }[] }
    const content = data.choices?.[0]?.message?.content || ""
    try {
      const parsed = parseModelJson(content)
      if (!parsed.lines.length) {
        lastError = "Le brouillon généré ne contient aucune ligne exploitable."
        continue
      }
      return { objet: parsed.objet, lines: parsed.lines }
    } catch {
      lastError = "Réponse du modèle illisible."
    }
  }
  return { error: lastError, status: 502 as const }
}

const RECEPTION_CONSIGNES_SYSTEM = `Tu rédiges un script de réceptionniste téléphonique en français, destiné à une IA qui décroche pour un artisan du BTP.
Vouvoie toujours le client (« vous »), jamais de tutoiement dans les phrases à dire au client.
Adapte le script au métier : accueil professionnel, ordre des questions terrain (adresse, nature du problème, accessibilité, urgence), comment repérer une urgence réelle et quoi faire (sécurité gaz/eau/élec si pertinent), prise de message ou proposition de rappel, transfert si indiqué.
Mentionne le message d'accueil fourni s'il existe : l'IA doit le dire tel quel en décrochant.
Concret, naturel, sans jargon marketing ; phrases courtes ; ton rassurant d'artisan de confiance.
Le texte s'adresse à l'IA, à l'impératif, sans markdown, sans titre, sans guillemets.
1200 caractères maximum.
N'invente pas de prestations, prix, délais ou garanties absents de la fiche métier ou de la saisie de l'artisan.`

function clipConsignes(text: string): string {
  return text.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1200)
}

function formatTradeSheet(raw: unknown): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return ""
  const sheet = raw as Record<string, unknown>
  const linesOf = (value: unknown) =>
    Array.isArray(value)
      ? value.map((item) => String(item).trim()).filter(Boolean)
      : []
  const blocks = [
    linesOf(sheet.services).length ? `Prestations types :\n- ${linesOf(sheet.services).join("\n- ")}` : "",
    linesOf(sheet.questions).length ? `Questions types, dans cet ordre :\n- ${linesOf(sheet.questions).join("\n- ")}` : "",
    String(sheet.urgences || "").trim() ? `Urgences :\n${String(sheet.urgences).trim()}` : "",
    linesOf(sheet.interdits).length ? `À ne jamais dire :\n- ${linesOf(sheet.interdits).join("\n- ")}` : "",
    String(sheet.ton || "").trim() ? `Ton conseillé :\n${String(sheet.ton).trim()}` : "",
  ].filter(Boolean)
  return blocks.join("\n\n")
}

function formatFaqBlock(raw: unknown): string {
  if (!Array.isArray(raw)) return ""
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return ""
      const row = item as Record<string, unknown>
      const q = String(row.q ?? "").trim()
      const r = String(row.r ?? "").trim()
      if (!q || !r) return ""
      return `Q : ${q}\nR : ${r}`
    })
    .filter(Boolean)
    .join("\n\n")
}

function formatPrononciationsBlock(raw: unknown): string {
  if (!Array.isArray(raw)) return ""
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return ""
      const row = item as Record<string, unknown>
      const mot = String(row.mot ?? "").trim()
      const dit = String(row.dit ?? "").trim()
      if (!mot || !dit) return ""
      return `${mot} → ${dit}`
    })
    .filter(Boolean)
    .join("\n")
}

async function receptionConsignesFromXai(input: {
  metier?: string
  fiche?: string
  presentation?: string
  services?: string
  zone?: string
  questions?: string
  urgences?: string
  interdits?: string
  faq?: string
  prononciations?: string
  ton?: string
  messageAccueil?: string
  voix?: string
}) {
  const apiKey = env("XAI_API_KEY")
  if (!apiKey) return { error: "La clé XAI_API_KEY n'est pas encore configurée sur Vercel.", status: 503 as const }
  const parts = [
    input.metier ? `Métier : ${input.metier}` : "",
    input.fiche ? `Fiche métier :\n${input.fiche}` : "",
    input.presentation ? `Entreprise / présentation :\n${input.presentation}` : "",
    input.services ? `Prestations saisies :\n${input.services}` : "",
    input.zone ? `Zone d'intervention :\n${input.zone}` : "",
    input.questions ? `Questions à poser, dans cet ordre :\n${input.questions}` : "",
    input.urgences ? `Urgences (consignes artisan) :\n${input.urgences}` : "",
    input.interdits ? `À ne jamais dire / promesses interdites :\n${input.interdits}` : "",
    input.faq ? `Questions fréquentes (réponses à réutiliser si le client les pose) :\n${input.faq}` : "",
    input.prononciations ? `Prononciation (écrire ces mots comme indiqué à l'oral) :\n${input.prononciations}` : "",
    input.ton ? `Ton souhaité :\n${input.ton}` : "",
    input.messageAccueil ? `Message d'accueil :\n${input.messageAccueil}` : "",
    input.voix ? `Voix : ${input.voix}` : "",
  ].filter(Boolean)
  const models = [CHAT_MODEL(), "grok-4-fast-non-reasoning", "grok-4-latest", "grok-4"].filter((m, i, a) => m && a.indexOf(m) === i)
  let lastError = "Impossible de générer le script pour le moment."
  for (const model of models) {
    const res = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.45,
        messages: [
          { role: "system", content: RECEPTION_CONSIGNES_SYSTEM },
          { role: "user", content: parts.join("\n\n") || "Rédige des consignes génériques pour une réceptionniste artisan BTP." },
        ],
      }),
    })
    if (!res.ok) {
      lastError = res.status === 404
        ? "Le modèle IA configuré est indisponible."
        : "Impossible de générer le script pour le moment."
      continue
    }
    const data = await res.json() as { choices?: { message?: { content?: string } }[] }
    const content = clipConsignes(data.choices?.[0]?.message?.content || "")
    if (!content) {
      lastError = "Le modèle n'a pas renvoyé de texte exploitable."
      continue
    }
    return { consignes: content }
  }
  return { error: lastError, status: 502 as const }
}

async function handleGenerate(
  supabase: SupabaseClient,
  userId: string,
  body: Json,
  ent: Entitlements,
): Promise<ApiResult> {
  const mode = String(body.mode || "")
  if (mode !== "reception_consignes") return { status: 400, body: { error: "Mode inconnu." } }
  if (!ent.access) return { status: 402, body: { error: upgradeError("reception", ent), code: "upgrade" } }
  if (!can(ent, "reception")) return { status: 402, body: { error: upgradeError("reception", ent), code: "upgrade" } }
  if (!await rateLimit(userId, "reception-script", 10)) {
    return { status: 429, body: { error: "Trop de demandes d'affilée. Patiente une minute." } }
  }
  const services = Array.isArray(body.services)
    ? (body.services as unknown[])
        .map((s) => String(s).trim())
        .filter(Boolean)
        .join("\n")
    : String(body.services || "").trim()
  const questions = Array.isArray(body.questions)
    ? (body.questions as unknown[])
        .map((s) => String(s).trim())
        .filter(Boolean)
        .join("\n")
    : String(body.questions || "").trim()
  const generated = await receptionConsignesFromXai({
    metier: String(body.metier || "").trim(),
    fiche: formatTradeSheet(body.fiche),
    presentation: String(body.presentation || body.entreprise || "").trim(),
    services,
    zone: String(body.zone || "").trim(),
    questions,
    urgences: String(body.urgences || "").trim(),
    interdits: String(body.interdits || "").trim(),
    faq: formatFaqBlock(body.faq),
    prononciations: formatPrononciationsBlock(body.prononciations),
    ton: String(body.ton || "").trim(),
    messageAccueil: String(body.message_accueil || body.messageAccueil || "").trim(),
    voix: String(body.voix || "").trim(),
  })
  if ("error" in generated) return { status: generated.status || 502, body: { error: generated.error } }
  return { status: 200, body: { ok: true, consignes: generated.consignes } }
}

async function handleDraft(supabase: SupabaseClient, userId: string, body: Json, ent: Entitlements): Promise<ApiResult> {
  const callId = Number(body.call_id)
  if (!Number.isFinite(callId) || callId <= 0) return { status: 400, body: { error: "call_id manquant." } }
  if (!can(ent, "devis")) return { status: 402, body: { error: upgradeError("devis", ent), code: "upgrade" } }

  const { data: existing } = await supabase.from("devis").select("id, numero, objet, lignes, total_ht, total_ttc, statut").eq("call_id", callId).order("created_at", { ascending: false }).limit(1).maybeSingle()
  if (existing) {
    return { status: 200, body: { ok: true, reused: true, devis_id: existing.id, numero: existing.numero, objet: existing.objet, lines: existing.lignes, total_ht: existing.total_ht, total_ttc: existing.total_ttc, statut: existing.statut } }
  }

  const { data: call, error: cErr } = await supabase.from("calls").select("id, nom_client, telephone_client, email_client, adresse, ville, code_postal, motif, besoin_detail, resume, notes, transcript").eq("id", callId).maybeSingle()
  if (cErr || !call) return { status: 404, body: { error: "Appel introuvable." } }

  if (!await rateLimit(userId, "devis-draft", 6)) return { status: 429, body: { error: "Trop de brouillons d'affilée. Patiente une minute." } }
  if (!await consume(userId, "devis_drafts", monthKey(), ent.quotas.devis_drafts)) {
    return { status: 429, body: { error: `Quota de ${ent.quotas.devis_drafts} brouillons IA atteint ce mois-ci.`, code: "quota" } }
  }
  const { data: artisan } = await supabase.from("artisans").select("entreprise_nom, nom_entreprise, prenom, tarifs").eq("id", userId).maybeSingle()
  const drafted = await draftFromXai({
    company: artisanDisplayName(artisan, ""),
    client: call.nom_client || "",
    resume: call.resume || "",
    motif: call.motif || "",
    besoin: call.besoin_detail || "",
    notes: call.notes || "",
    transcript: typeof call.transcript === "string" ? call.transcript : "",
    adresse: [call.adresse, call.code_postal, call.ville].filter(Boolean).join(", "),
    tarifs: formatArtisanTarifs(artisan?.tarifs),
  })
  if ("error" in drafted) return { status: drafted.status || 502, body: { error: drafted.error } }

  const tot = totals(drafted.lines)
  const objet = drafted.objet || call.motif || call.besoin_detail || "Demande de devis"
  const numero = await nextNumero(supabase)
  const row = {
    artisan_id: userId,
    numero,
    client_nom: call.nom_client || "Client",
    client_email: call.email_client || "",
    client_telephone: call.telephone_client || null,
    client_adresse: [call.adresse, call.code_postal, call.ville].filter(Boolean).join(", ") || null,
    objet,
    lignes: drafted.lines,
    total_ht: tot.ht,
    tva_taux: tot.tva_taux,
    total_ttc: tot.ttc,
    statut: "brouillon",
    call_id: callId,
  }
  const { data: inserted, error: iErr } = await supabase.from("devis").insert(row).select("id, numero").maybeSingle()
  if (iErr || !inserted) return { status: 500, body: { error: "Impossible d'enregistrer le brouillon de devis." } }
  await notifyArtisan(userId, {
    title: "Devis à valider",
    body: `${inserted.numero} · ${call.nom_client || "Client"}`,
    url: "/devis",
    tag: `devis-${inserted.id}`,
    kind: "devis",
  })
  return {
    status: 200,
    body: { ok: true, devis_id: inserted.id, numero: inserted.numero, objet, lines: drafted.lines, total_ht: tot.ht, total_ttc: tot.ttc, statut: "brouillon" },
  }
}

async function handleSend(supabase: SupabaseClient, userId: string, body: Json): Promise<ApiResult> {
  const devisId = String(body.devis_id || "").trim()
  if (!devisId) return { status: 400, body: { error: "devis_id manquant." } }
  // AD-91 · lectures indépendantes en parallèle (avant : 5 allers-retours Supabase à la suite)
  const [blocked, devisRes, artisanRes] = await Promise.all([
    aknoPlanFromSession(supabase, userId).then(plan => assertLiteEnvoisAllowed(userId, plan)),
    supabase.from("devis").select("id, numero, client_nom, client_email, objet, statut, token, total_ttc, lignes, created_at").eq("id", devisId).maybeSingle(),
    supabase.from("artisans").select("nom_entreprise, prenom, entreprise_email, email, relance_delais, devis_couleur").eq("id", userId).maybeSingle(),
  ])
  if (blocked) return blocked
  const { data: devis, error } = devisRes
  if (error || !devis) return { status: 404, body: { error: "Devis introuvable." } }
  // Un devis déjà envoyé peut être renvoyé (client qui ne le retrouve pas, nouvelle adresse) ; les relances ne sont pas doublées.
  const stNow = normStatut(devis.statut)
  if (stNow === "val") return { status: 409, body: { error: "Ce devis est déjà signé : inutile de le renvoyer." } }
  if (stNow === "ref") return { status: 409, body: { error: "Ce devis a été refusé par ton client." } }

  const email = String(body.email || devis.client_email || "").trim()
  if (!looksLikeEmail(email)) {
    return { status: 400, body: { error: "Indique un e-mail client valide avant d'envoyer." } }
  }

  const key = env("RESEND_API_KEY")
  if (!key) {
    return {
      status: 503,
      body: {
        ok: false,
        download: true,
        error: "L'envoi d'e-mail n'est pas encore activé. Télécharge le PDF et envoie-le toi-même.",
      },
    }
  }

  const pdfParsed = assertEmailPdfAttachment(
    body.pdf_base64,
    body.filename,
    `Devis-${devis.numero}.pdf`,
  )
  if ("error" in pdfParsed) return { status: 400, body: { error: pdfParsed.error } }

  const artisan = artisanRes.data
  const company = artisanDisplayName(artisan)
  const token = String(devis.token || "")
  const acceptUrl = token ? devisAcceptUrl(token) : ""
  const { attachment } = pdfParsed
  const mailed = await sendResend({
    to: email,
    subject: `Devis n° ${devis.numero} — ${company}`,
    html: devisEmailHtml({ client: devis.client_nom, numero: String(devis.numero), objet: devis.objet || undefined, company, acceptUrl, accent: artisan?.devis_couleur, montant: Number(devis.total_ttc) || 0, validUntil: devisValidUntil(devis), currency: currencyFromLignes(devis.lignes) }),
    replyTo: replyToFor(token, artisan?.entreprise_email || artisan?.email || undefined),
    company,
    attachments: [
      {
        filename: attachment.filename,
        content: attachment.content,
        content_type: attachment.content_type,
      },
    ] as unknown as { filename: string; content: string }[],
  })
  if (!mailed.ok) {
    return { status: mailed.missingKey ? 503 : 502, body: { error: mailed.missingKey ? "L'envoi d'e-mail n'est pas encore activé. Télécharge le PDF et envoie-le toi-même." : "L'e-mail n'a pas pu partir. Vérifie l'adresse, puis réessaie ou télécharge le PDF.", download: true } }
  }

  const sentAt = new Date().toISOString()
  const { error: uErr } = await withStatut("env", statut => supabase.from("devis").update({
    statut,
    envoye_le: sentAt,
    client_email: email,
  }).eq("id", devisId))
  if (uErr) return { status: 500, body: { error: "E-mail envoyé, mais le statut n'a pas pu être mis à jour." } }
  // AD-91 · suites indépendantes de l'envoi en parallèle (relances, journal de preuve, compteur d'envois)
  await Promise.allSettled([
    stNow !== "env" ? scheduleDevisReminders(supabase, { artisanId: userId, devisId, client: devis.client_nom, envoyeLe: sentAt, delays: reminderDelays(artisan?.relance_delais) }) : Promise.resolve(),
    // update61 : journal de preuve de la signature électronique (envoi du devis)
    (async () => { const { data: full } = await supabase.from("devis").select("*").eq("id", devisId).maybeSingle(); if (full) await logEvent(adminClient(), { artisan_id: userId, devis_id: devisId, event: "envoi", signataire: email, document_hash: await devisHash(full), at: sentAt }) })(),
    recordEnvoisSuccess(userId),
  ])
  return { status: 200, body: { ok: true, sent_at: sentAt, email } }
}

export async function handleDevis(authorization?: string, body?: unknown): Promise<ApiResult> {
  const session = await authSession(authorization)
  if (isResult(session)) return session
  const input = (body && typeof body === "object" ? body : {}) as Json
  const { supabase, userId } = session
  const actionEarly = String(input.action || "")
  if (actionEarly === "envois_usage") return await handleEnvoisUsage(authorization)
  try {
    const ent = await loadEntitlements(supabase, userId)
    const action = String(input.action || "")
    if (action === "draft") return await handleDraft(supabase, userId, input, ent)
    if (action === "generate") return await handleGenerate(supabase, userId, input, ent)
    if (!ent.access) return { status: 402, body: { error: upgradeError("devis", ent), code: "upgrade" } }
    if (action === "send") return await handleSend(supabase, userId, input)
    if ((action === "send_sms" || action === "facture_send_sms") && !can(ent, "sms")) return { status: 402, body: { error: upgradeError("sms", ent), code: "upgrade" } }
    if (action === "send_sms") return await handleSendSms(supabase, userId, input, ent)
    if (action.startsWith("facture_") || action === "avoir") {
      if (!can(ent, "factures")) return { status: 402, body: { error: upgradeError("factures", ent), code: "upgrade" } }
      if (action === "facture_from_devis") return await factureFromDevis(supabase, userId, input)
      if (action === "facture_emit") return await factureEmit(supabase, input)
      if (action === "facture_send") return await factureSend(supabase, userId, input)
      if (action === "facture_send_sms") return await factureSendSms(supabase, userId, input, ent)
      if (action === "facture_paid") return await facturePaid(supabase, input)
      if (action === "facture_relance_send") return await factureRelanceSend(supabase, userId, input)
      if (action === "avoir") return await factureAvoir(supabase, userId, input)
    }
    return { status: 400, body: { error: "Action inconnue." } }
  } catch (e) {
    await reportError(e, { route: "devis", action: String(input.action || "") })
    return { status: 500, body: { error: "Erreur serveur." } }
  }
}

/* ===================== update46 · Factures ===================== */

// TVA à zéro : franchise (art. 293 B) ou autoliquidation (sous-traitance BTP)
// update61 : arrondis EN 16931 (TVA par taux), partagés avec le PDF et le XML Factur-X
function factureTotals(lines: FLine[], zeroTva = false) {
  const t = computeFacture(lines, { zeroTva })
  return { total_ht: t.ht, total_tva: t.tva, total_ttc: t.ttc }
}
const MIGRATION_61 = "Fonction pas encore disponible sur ton compte. Réessaie plus tard."

/** update61 · Facture depuis un devis accepté : facture complète, acompte (une ligne par taux),
    situation d'avancement (pourcentage cumulé), solde (reste exact, acomptes déduits). */
async function factureFromDevis(supabase: SupabaseClient, userId: string, body: Json): Promise<ApiResult> {
  const devisId = String(body.devis_id || "").trim()
  if (!devisId) return { status: 400, body: { error: "devis_id manquant." } }
  const { data: devis } = await supabase.from("devis").select("id, numero, client_nom, client_email, client_telephone, client_adresse, objet, lignes, statut").eq("id", devisId).maybeSingle()
  if (!devis) return { status: 404, body: { error: "Devis introuvable." } }
  if (normStatut(devis.statut) !== "val") return { status: 409, body: { error: "Seul un devis accepté peut être facturé." } }
  let type: "facture" | "acompte" | "situation" | "solde" = (["acompte", "situation", "solde"] as const).find(t => t === body.type) || "facture"
  const lines = devisLines(devis.lignes)
  if (!lines.length) return { status: 400, body: { error: "Le devis ne contient aucune ligne." } }

  const { data: previous } = await supabase.from("factures").select("*").eq("devis_id", devisId)
  const prevRows = (previous || []) as Json[]
  const live = prevRows.filter(f => f.numero && f.statut !== "annulee")
  const acomptes = live.filter(f => f.type === "acompte")
  const situations = live.filter(f => f.type === "situation")
  // Après des acomptes ou des situations, la facture finale est une facture de solde
  if (type === "facture" && (acomptes.length || situations.length)) type = "solde"
  const existingDraft = prevRows.find(f => !f.numero && f.type === type)
  if (existingDraft) return { status: 200, body: { ok: true, reused: true, facture_id: existingDraft.id } }
  const closed = live.some(f => f.type === "facture" || f.type === "solde" || (f.type === "situation" && Number(f.avancement_pct) >= 100))
  if (type !== "acompte" && closed) return { status: 409, body: { error: "Ce devis est déjà entièrement facturé. Pour corriger, faites un avoir." } }

  const prevCum = situations.map(f => Number(f.avancement_pct) || 0)
  let lignes: FLine[] = lines, avancement: number | null = null
  try {
    if (type === "acompte") lignes = acompteLines(lines, Number(body.pourcentage) || 30, String(devis.numero || ""), devis.objet || undefined)
    else if (type === "situation") {
      avancement = Math.round(Number(body.avancement) * 100) / 100
      if (!Number.isFinite(avancement)) return { status: 400, body: { error: "Indique l'avancement cumulé (en %)." } }
      lignes = situationLines(lines, prevCum, avancement, situations.length + 1)
    } else if (type === "solde") lignes = soldeLines(lines, prevCum)
  } catch (e) { return { status: 400, body: { error: e instanceof Error ? e.message : "Avancement invalide." } } }
  if (!lignes.length) return { status: 400, body: { error: "Rien à facturer." } }

  const final = type === "facture" || type === "solde" || (type === "situation" && avancement === 100)
  const acompteDeduit = final ? r2(acomptes.reduce((a, f) => a + Number(f.total_ttc || 0), 0)) : 0
  const { data: artisanRow } = await supabase.from("artisans").select("*").eq("id", userId).maybeSingle()
  const artisan = (artisanRow || {}) as Json
  const franchise = !!artisan.tva_non_applicable
  const retenue = Math.min(5, Math.max(0, Number(body.retenue_pct) || 0))
  const row: Json = {
    artisan_id: userId,
    devis_id: devisId,
    type,
    statut: "brouillon",
    client_nom: devis.client_nom || "Client",
    client_email: devis.client_email || null,
    client_telephone: devis.client_telephone || null,
    client_adresse: devis.client_adresse || null,
    adresse_chantier: devis.client_adresse || null,
    objet: devis.objet || null,
    lignes,
    ...factureTotals(lignes, franchise),
    acompte_deduit: acompteDeduit,
    delai_paiement_jours: Number(artisan.delai_paiement_jours) || 30,
    ...(artisan.tva_sur_debits ? { tva_sur_debits: true } : {}),
    ...(avancement !== null ? { avancement_pct: avancement } : {}),
    ...(retenue > 0 ? { retenue_garantie_pct: retenue } : {}),
  }
  const { data: inserted, error } = await supabase.from("factures").insert(row).select("id").maybeSingle()
  if (error || !inserted) return { status: 500, body: { error: type === "situation" || (type === "solde" && !acomptes.length) || retenue > 0 ? MIGRATION_61 : "Impossible de créer la facture." } }
  return { status: 200, body: { ok: true, facture_id: inserted.id } }
}

/** AD-110 · Repli si le service de taux ne répond pas : derniers taux connus de l'app (10 jours au plus). */
function appFxFallback(raw: unknown, currency: string): { rate: number; date: string; source: string } | null {
  if (!raw || typeof raw !== "object") return null
  const o = raw as { rates?: Record<string, unknown>; date?: unknown; dates?: Record<string, unknown> }
  const rate = Number(o.rates?.[currency])
  const date = String(o.dates?.[currency] || o.date || "")
  if (!Number.isFinite(rate) || rate <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const age = Date.now() - Date.parse(date + "T00:00:00Z")
  if (!(age >= -2 * 86400e3 && age <= 10 * 86400e3)) return null
  return { rate, date, source: "app" }
}

async function factureEmit(supabase: SupabaseClient, body: Json): Promise<ApiResult> {
  const id = String(body.facture_id || "").trim()
  if (!id) return { status: 400, body: { error: "facture_id manquant." } }
  const { data: f } = await supabase.from("factures").select("id, artisan_id, lignes, numero, type, statut, facture_origine_id, total_ht, total_tva, total_ttc, autoliquidation, client_pro, client_siren, devis_id").eq("id", id).maybeSingle()
  if (!f) return { status: 404, body: { error: "Facture introuvable." } }
  if (!f.numero) {
    const lines = cleanLines(f.lignes)
    if (!lines.length) return { status: 400, body: { error: "La facture ne contient aucune ligne." } }
    /* Client professionnel : SIREN à 9 chiffres obligatoire (la base refuse un SIREN vide, ici on exige aussi la longueur). */
    if (f.client_pro) {
      const siren = String(f.client_siren || "").replace(/\D/g, "")
      if (siren.length !== 9) return { status: 400, body: { error: siren ? `Le SIREN du client est incomplet (${siren.length} chiffres sur 9). Complète-le sur sa fiche client.` : "Ce client est un professionnel : indique son SIREN (9 chiffres) sur sa fiche client." } }
    }
    const { data: a } = await supabase.from("artisans").select("tva_non_applicable").eq("id", f.artisan_id).maybeSingle()
    const totals = factureTotals(lines, !!f.autoliquidation || !!(a as { tva_non_applicable?: boolean } | null)?.tva_non_applicable)
    /* Les lignes enregistrées (sections, remise, réglages du brouillon) sont gardées telles quelles :
       seuls les totaux sont recalculés si besoin, au centime, avant l'attribution du numéro. */
    if (r2(Number(f.total_ht)) !== totals.total_ht || r2(Number(f.total_tva)) !== totals.total_tva || r2(Number(f.total_ttc)) !== totals.total_ttc) {
      const { error: uErr } = await supabase.from("factures").update(totals).eq("id", id).is("numero", null)
      if (uErr) return { status: 400, body: { error: uErr.message || "Totaux impossibles à enregistrer." } }
    }
    f.total_ttc = totals.total_ttc
    if (f.type === "avoir") {
      if (!(totals.total_ttc < 0)) return { status: 400, body: { error: "Un avoir doit avoir un montant négatif." } }
      if (f.facture_origine_id) {
        const { data: orig } = await supabase.from("factures").select("id, numero, type, statut, total_ttc").eq("id", f.facture_origine_id).maybeSingle()
        if (!orig || !orig.numero || orig.type === "avoir") return { status: 400, body: { error: "Facture d'origine introuvable ou non émise." } }
        if (orig.statut === "annulee") return { status: 409, body: { error: "Cette facture est déjà entièrement annulée par un avoir." } }
        const already = await avoirsTtcOf(supabase, String(orig.id))
        const left = r2(Math.abs(Number(orig.total_ttc) || 0) - already)
        if (Math.abs(totals.total_ttc) > left + 0.005) {
          return { status: 409, body: { error: `L'avoir dépasse le reste à créditer de la facture ${orig.numero} (${left.toFixed(2).replace(".", ",")} €).` } }
        }
      }
    }
    /* AD-110 · Facture ou avoir hors euro : TVA convertie en euros au taux du jour de l'émission, figée dans les lignes
       avant l'attribution du numéro (elle entre dans l'empreinte et ne peut plus changer). Sans taux, l'émission continue. */
    const currency = await factureCurrency(supabase, f)
    if (currency !== "EUR") {
      const fx = (await fxRateFor(currency)) ?? appFxFallback(body.fx_fallback, currency)
      if (fx) {
        const fxEmission = { currency, rate: fx.rate, date: fx.date, tvaEur: r2(totals.total_tva / fx.rate), source: fx.source }
        const { error: fxErr } = await supabase.from("factures").update({ lignes: withFxEmission(f.lignes, fxEmission) }).eq("id", id).is("numero", null)
        if (fxErr) await reportError(fxErr, { route: "devis", action: "facture_emit_fx" })
      }
    }
  }
  const { data: numero, error } = await supabase.rpc("emettre_facture", { p_id: id })
  if (error || !numero) return { status: 400, body: { error: error?.message || "Émission impossible." } }
  if (f.type === "avoir" && f.facture_origine_id) {
    const { data: orig } = await supabase.from("factures").select("id, total_ttc, statut").eq("id", f.facture_origine_id).maybeSingle()
    const credited = orig ? await avoirsTtcOf(supabase, String(orig.id)) : 0
    /* Facture entièrement créditée : annulée, plus de relance ni de paiement. */
    if (orig && orig.statut !== "payee" && orig.statut !== "annulee" && credited >= r2(Math.abs(Number(orig.total_ttc) || 0)) - 0.005) {
      await supabase.from("factures").update({ statut: "annulee", relances_off: true }).eq("id", orig.id)
      await supabase.from("facture_relances").update({ statut: "ignoree" }).eq("facture_id", orig.id).eq("statut", "a_valider")
      await supabase.from("relances").update({ statut: "pause" }).eq("facture_id", orig.id).eq("statut", "prog")
    }
  }
  const { data: row } = await supabase.from("factures").select("*").eq("id", id).maybeSingle()
  return { status: 200, body: { ok: true, numero: String(numero), facture: row as Json } }
}

function cleanPdf(raw: unknown) {
  return stripPdfBase64(raw)
}

async function factureSend(supabase: SupabaseClient, userId: string, body: Json): Promise<ApiResult> {
  const id = String(body.facture_id || "").trim()
  // Perf · quota, facture et artisan lus en parallèle (une seule attente réseau au lieu de quatre).
  const [blocked, { data: f }, { data: artisan }] = await Promise.all([
    aknoPlanFromSession(supabase, userId).then(plan => assertLiteEnvoisAllowed(userId, plan)),
    supabase.from("factures").select("*").eq("id", id).maybeSingle(),
    supabase.from("artisans").select("nom_entreprise, prenom, entreprise_email, email, iban, bic, devis_couleur").eq("id", userId).maybeSingle(),
  ])
  if (blocked) return blocked
  if (!f) return { status: 404, body: { error: "Facture introuvable." } }
  if (!f.numero) return { status: 409, body: { error: "Émets la facture avant de l'envoyer." } }
  if (f.statut === "annulee") return { status: 409, body: { error: "Cette facture est annulée par un avoir : envoie plutôt l'avoir." } }
  const email = String(body.email || f.client_email || "").trim()
  if (!looksLikeEmail(email)) return { status: 400, body: { error: "Indique un e-mail client valide." } }
  const pdf = cleanPdf(body.pdf_base64)
  if (!pdf || pdf.length < 80) return { status: 400, body: { error: "Le PDF n'a pas pu être préparé. Réessaie." } }
  if (!env("RESEND_API_KEY")) {
    return { status: 503, body: { ok: false, download: true, error: "L'envoi d'e-mail n'est pas encore activé. Télécharge le PDF et envoie-le toi-même." } }
  }
  const company = artisanDisplayName(artisan)
  const avoir = f.type === "avoir"
  const acompte = f.type === "acompte"
  const label = avoir ? "Avoir" : acompte ? "Facture d'acompte" : "Facture"
  const mailed = await sendResend({
    to: email,
    subject: `${label} n° ${f.numero} — ${company}`,
    html: factureEmailHtml({ currency: await factureCurrency(supabase, f), payUrl: avoir || !f.token ? undefined : payUrl(String(f.token)), client: f.client_nom || undefined, numero: String(f.numero), objet: f.objet || undefined, company, ttc: avoir ? Math.abs(Number(f.total_ttc) || 0) : await dueOf(supabase, f), echeance: f.date_echeance, iban: artisan?.iban || null, bic: artisan?.bic || null, avoir, acompte, accent: artisan?.devis_couleur }),
    replyTo: artisan?.entreprise_email || artisan?.email || undefined,
    company,
    attachments: [{ filename: `${label.replace(/[^A-Za-z]+/g, "-")}-${f.numero}.pdf`, content: pdf }],
  })
  if (!mailed.ok) return { status: mailed.missingKey ? 503 : 502, body: { error: "L'e-mail n'a pas pu partir. Vérifie l'adresse, puis réessaie ou télécharge le PDF.", download: true } }
  const now = new Date().toISOString()
  await Promise.all([
    supabase.from("factures").update({ envoyee_le: now, client_email: email, ...(f.statut === "emise" ? { statut: "envoyee" } : {}) }).eq("id", id),
    recordEnvoisSuccess(userId),
  ])
  return { status: 200, body: { ok: true, sent_at: now, email } }
}

/** update71 · Envoi du lien de signature par SMS (en plus ou à la place de l'e-mail). Un brouillon passe « Envoyé » et les relances J+3/J+7 sont programmées. */
async function handleSendSms(supabase: SupabaseClient, userId: string, body: Json, ent: Entitlements): Promise<ApiResult> {
  const devisId = String(body.devis_id || "").trim()
  // Perf · quota, devis et artisan lus en parallèle.
  const [blocked, { data: devis }, { data: artisan }] = await Promise.all([
    aknoPlanFromSession(supabase, userId).then(plan => assertLiteEnvoisAllowed(userId, plan)),
    supabase.from("devis").select("id, numero, client_nom, client_telephone, statut, token").eq("id", devisId).maybeSingle(),
    supabase.from("artisans").select("nom_entreprise, prenom, sms_sender, relance_delais").eq("id", userId).maybeSingle(),
  ])
  if (blocked) return blocked
  if (!devis) return { status: 404, body: { error: "Devis introuvable." } }
  const st = normStatut(devis.statut)
  if (st === "val" || st === "ref") return { status: 409, body: { error: "Ce devis a déjà reçu une réponse." } }
  const phone = String(body.phone || devis.client_telephone || "").trim()
  if (!toE164(phone)) return { status: 400, body: { error: "Indique le numéro de portable du client." } }
  if (!smsConfigured()) return { status: 503, body: { error: "L'envoi de SMS n'est pas encore activé. Envoie le devis par e-mail ou copie le lien.", copy: true } }
  const company = artisanDisplayName(artisan)
  const link = devis.token ? devisAcceptUrl(String(devis.token)) : ""
  if (!link) return { status: 409, body: { error: "Lien de signature indisponible." } }
  const sms = await sendSmsMetered({ artisanId: userId, to: phone, kind: "envoi_devis", sender: artisan?.sms_sender || company,
    body: `Bonjour${devis.client_nom ? ` ${String(devis.client_nom).split(" ")[0]}` : ""}, voici votre devis n° ${devis.numero} de ${company}. Lisez-le et signez-le en ligne : ${link}` }, ent.quotas.sms)
  if (!sms.ok) return { status: 502, body: { error: sms.error || "Le SMS n'a pas pu partir." } }
  const sentAt = new Date().toISOString()
  if (st !== "env") {
    await withStatut("env", statut => supabase.from("devis").update({ statut, envoye_le: sentAt, client_telephone: phone }).eq("id", devisId))
    try { await scheduleDevisReminders(supabase, { artisanId: userId, devisId, client: devis.client_nom, envoyeLe: sentAt, delays: reminderDelays(artisan?.relance_delais) }) } catch { /* facultatif */ }
    try { const { data: full } = await supabase.from("devis").select("*").eq("id", devisId).maybeSingle(); if (full) await logEvent(adminClient(), { artisan_id: userId, devis_id: devisId, event: "envoi", document_hash: await devisHash(full), at: sentAt, data: { canal: "sms" } }) } catch { /* journal facultatif */ }
  }
  await recordEnvoisSuccess(userId)
  return { status: 200, body: { ok: true, sent_at: sentAt, phone } }
}

/** update71 · Facture émise envoyée par SMS : lien vers la page de paiement (virement, et CB/SEPA si activé). */
async function factureSendSms(supabase: SupabaseClient, userId: string, body: Json, ent: Entitlements): Promise<ApiResult> {
  const id = String(body.facture_id || "").trim()
  // Perf · quota, facture et artisan lus en parallèle.
  const [blocked, { data: f }, { data: artisan }] = await Promise.all([
    aknoPlanFromSession(supabase, userId).then(plan => assertLiteEnvoisAllowed(userId, plan)),
    supabase.from("factures").select("*").eq("id", id).maybeSingle(),
    supabase.from("artisans").select("nom_entreprise, prenom, sms_sender").eq("id", userId).maybeSingle(),
  ])
  if (blocked) return blocked
  if (!f) return { status: 404, body: { error: "Facture introuvable." } }
  if (!f.numero) return { status: 409, body: { error: "Émets la facture avant de l'envoyer." } }
  if (f.statut === "annulee") return { status: 409, body: { error: "Cette facture est annulée par un avoir : envoie plutôt l'avoir." } }
  const avoir = f.type === "avoir"
  const phone = String(body.phone || f.client_telephone || "").trim()
  if (!toE164(phone)) return { status: 400, body: { error: "Indique le numéro de portable du client." } }
  if (!smsConfigured()) return { status: 503, body: { error: "L'envoi de SMS n'est pas encore activé. Envoie la facture par e-mail.", copy: true } }
  const link = !avoir && f.token ? payUrl(String(f.token)) : ""
  if (!link && !avoir) return { status: 409, body: { error: "Lien de paiement indisponible." } }
  const company = artisanDisplayName(artisan)
  const what = f.type === "acompte" ? "la facture d'acompte" : "la facture"
  const currency = await factureCurrency(supabase, f)
  const euros = (n: number) => withCurrency(`${n.toFixed(2).replace(".", ",")} €`, currency)
  const smsBody = avoir
    ? `Bonjour, ${company} a émis l'avoir n° ${f.numero} en votre faveur (${euros(Math.abs(Number(f.total_ttc) || 0))}). Il sera déduit de votre règlement.`
    : `Bonjour, voici ${what} n° ${f.numero} de ${company} (${euros(await dueOf(supabase, f))}). Consultez-la et réglez-la ici : ${link}`
  const sms = await sendSmsMetered({ artisanId: userId, to: phone, kind: "envoi_facture", sender: artisan?.sms_sender || company, body: smsBody }, ent.quotas.sms)
  if (!sms.ok) return { status: 502, body: { error: sms.error || "Le SMS n'a pas pu partir." } }
  const now = new Date().toISOString()
  await supabase.from("factures").update({ envoyee_le: now, ...(f.statut === "emise" ? { statut: "envoyee" } : {}) }).eq("id", id)
  await recordEnvoisSuccess(userId)
  return { status: 200, body: { ok: true, sent_at: now, phone } }
}

async function facturePaid(supabase: SupabaseClient, body: Json): Promise<ApiResult> {
  const id = String(body.facture_id || "").trim()
  const { data: f } = await supabase.from("factures").select("id, numero, statut, type").eq("id", id).maybeSingle()
  if (!f) return { status: 404, body: { error: "Facture introuvable." } }
  if (!f.numero) return { status: 409, body: { error: "Émets la facture avant de la marquer payée." } }
  if (f.type === "avoir") return { status: 409, body: { error: "Un avoir ne se marque pas comme payé." } }
  if (f.statut === "annulee") return { status: 409, body: { error: "Cette facture est annulée par un avoir." } }
  const paid = body.paid !== false
  const { error } = await supabase.from("factures").update(paid
    ? { statut: "payee", payee_le: new Date().toISOString(), mode_paiement: String(body.mode || "").slice(0, 40) || null }
    : { statut: "envoyee", payee_le: null }).eq("id", id)
  if (error) return { status: 500, body: { error: "Mise à jour impossible." } }
  if (paid) await supabase.from("facture_relances").update({ statut: "ignoree" }).eq("facture_id", id).eq("statut", "a_valider")
  if (paid) await supabase.from("relances").update({ statut: "pause" }).eq("facture_id", id).eq("statut", "prog")
  return { status: 200, body: { ok: true } }
}

async function factureRelanceSend(supabase: SupabaseClient, userId: string, body: Json): Promise<ApiResult> {
  const id = String(body.relance_id || "").trim()
  const { data: rel } = await supabase.from("facture_relances").select("id, facture_id, niveau, statut, sujet, corps").eq("id", id).maybeSingle()
  if (!rel) return { status: 404, body: { error: "Relance introuvable." } }
  if (rel.statut === "envoyee") return { status: 409, body: { error: "Cette relance a déjà été envoyée." } }
  const { data: f } = await supabase.from("factures").select("id, numero, statut, client_email, client_nom").eq("id", rel.facture_id).maybeSingle()
  if (!f) return { status: 404, body: { error: "Facture introuvable." } }
  if (f.statut === "payee" || f.statut === "annulee") return { status: 409, body: { error: "Cette facture est réglée ou annulée." } }
  const email = String(body.email || f.client_email || "").trim()
  if (!looksLikeEmail(email)) return { status: 400, body: { error: "Indique l'e-mail du client sur la facture." } }
  const sujet = String(body.sujet || rel.sujet || `Facture n° ${f.numero}`).slice(0, 200)
  const corps = String(body.corps || rel.corps || "").slice(0, 6000)
  if (!corps.trim()) return { status: 400, body: { error: "Le message est vide." } }
  const { data: artisan } = await supabase.from("artisans").select("nom_entreprise, prenom, entreprise_email, email").eq("id", userId).maybeSingle()
  const company = artisanDisplayName(artisan)
  const pdf = cleanPdf(body.pdf_base64)
  const mailed = await sendResend({
    to: email,
    subject: sujet,
    html: emailShell(textToHtml(corps)),
    replyTo: artisan?.entreprise_email || artisan?.email || undefined,
    company,
    ...(pdf.length > 80 ? { attachments: [{ filename: `Facture-${f.numero}.pdf`, content: pdf }] } : {}),
  })
  if (!mailed.ok) {
    return { status: mailed.missingKey ? 503 : 502, body: { error: mailed.missingKey ? "L'envoi d'e-mail n'est pas encore activé. Copie le texte et envoie-le toi-même." : "L'e-mail n'a pas pu être envoyé.", copy: true } }
  }
  const now = new Date().toISOString()
  await supabase.from("facture_relances").update({ statut: "envoyee", sent_at: now, sujet, corps }).eq("id", id)
  return { status: 200, body: { ok: true, sent_at: now } }
}

async function factureAvoir(supabase: SupabaseClient, userId: string, body: Json): Promise<ApiResult> {
  const id = String(body.facture_id || "").trim()
  const { data: f } = await supabase.from("factures").select("*").eq("id", id).maybeSingle()
  if (!f) return { status: 404, body: { error: "Facture introuvable." } }
  if (!f.numero || f.type === "avoir") return { status: 409, body: { error: "Un avoir se fait sur une facture émise." } }
  const { data: existing } = await supabase.from("factures").select("id").eq("facture_origine_id", id).is("numero", null).maybeSingle()
  if (existing) return { status: 200, body: { ok: true, reused: true, facture_id: existing.id } }
  const lines = cleanLines(f.lignes)
  const row = {
    artisan_id: userId,
    devis_id: f.devis_id,
    type: "avoir",
    statut: "brouillon",
    facture_origine_id: id,
    client_nom: f.client_nom, client_email: f.client_email, client_telephone: f.client_telephone, client_adresse: f.client_adresse,
    client_pro: f.client_pro, client_siren: f.client_siren, client_tva: f.client_tva, adresse_chantier: f.adresse_chantier,
    objet: `Avoir sur facture n° ${f.numero}${f.objet ? ` — ${f.objet}` : ""}`,
    nature: f.nature,
    lignes: lines,
    ...factureTotals(lines, !!f.autoliquidation || Number(f.total_tva) === 0),
    autoliquidation: f.autoliquidation,
    ...(f.tva_sur_debits ? { tva_sur_debits: true } : {}),
    delai_paiement_jours: 0,
  }
  const { data: inserted, error } = await supabase.from("factures").insert(row).select("id").maybeSingle()
  if (error || !inserted) return { status: 500, body: { error: "Impossible de créer l'avoir." } }
  return { status: 200, body: { ok: true, facture_id: inserted.id } }
}

type Res = { status: (n: number) => Res; json: (b: unknown) => void; setHeader: (k: string, v: string) => void; end: () => void }

export default async function handler(req: { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown }, res: Res) {
  res.setHeader("Cache-Control", "no-store")
  nativeCors(req.headers, res) // update70 · app native (Capacitor)
  if (req.method === "OPTIONS") { res.status(204).end(); return }
  const raw = req.headers.authorization ?? req.headers.Authorization
  const auth = Array.isArray(raw) ? raw[0] : raw
  if (req.method === "GET") {
    const { status, body: payload } = await handleEnvoisUsage(auth)
    res.status(status).json(payload)
    return
  }
  if (req.method !== "POST") { res.status(405).json({ error: "Méthode non autorisée." }); return }
  let body = req.body
  if (typeof body === "string") { try { body = JSON.parse(body) } catch { body = {} } }
  const { status, body: payload } = await handleDevis(auth, body)
  res.status(status).json(payload)
}
