import { adminClient, appUrl, chantierRapportEmailHtml, env, replyToFor, sendResend } from "./_lib/mail.js"
import { authed, header, isResult, parseBody, type ApiResult, type Headers, type Json, type Req, type Res, nativeCors } from "./_lib/http.js"
import { billingEnabled, can, loadEntitlements, upgradeError, type PlanId } from "./_lib/plans.js"
import { PLAN_LIMITS } from "../src/onboarding/plans.js"
import { consume, dayKey, monthKey, rateLimit } from "./_lib/limits.js"
import { stripe } from "./_lib/stripe.js"
import { ensureDefaultPaymentMethod, syncSubscription } from "./_lib/stripeSync.js"
import { sendSmsMetered, smsConfigured } from "./_lib/sms.js"
import { reportError } from "./_lib/monitoring.js"
import { handleEquipeInvite, handleEquipeInvite78, previewEquipeInvite, acceptEquipeInvite } from "./_lib/equipe.js"
import { sendAptSms, onArriveSmsText, companyOf as companyOfApt, artisanSmsOn } from "./_lib/agendaSms.js"
import { exportAccountData } from "./_lib/exportData.js"
import { deleteAccount } from "./_lib/deleteAccount.js"
import { handleWeather } from "./_lib/weather.js"
import { connectOnboard, connectRefresh } from "./_lib/chain.js"
import { bundlePerArtisan, FALLBACK_MSG, provisionArtisanNumber, submitRegulatory, twilioNumbers } from "./_lib/phoneProvision.js"

/* update45 · compte artisan : abonnement Stripe, réglages sensibles (clé Cal.com), recherche SIRET,
   acceptation des CGV, état d'usage. Une seule fonction Vercel pour rester sous la limite du plan. */

function origin(headers?: Headers) {
  const base = appUrl()
  if (base) return base
  const o = header(headers, "origin")
  return /^https?:\/\/[^/]+$/.test(o) ? o : ""
}

function slugifyBookingCompany(name: string) {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56)
  return base || "entreprise"
}

async function ensureBookingSlug(
  admin: ReturnType<typeof adminClient>,
  userId: string,
  company: string,
): Promise<string | null> {
  const { data: row } = await admin.from("artisans").select("booking_slug").eq("id", userId).maybeSingle()
  const existing = String((row as { booking_slug?: string } | null)?.booking_slug || "").trim()
  if (existing) return existing
  const base = slugifyBookingCompany(company)
  let candidate = base
  let suffix = 2
  for (let i = 0; i < 40; i++) {
    const { data: clash } = await admin.from("artisans").select("id").eq("booking_slug", candidate).maybeSingle()
    if (!clash || String(clash.id) === userId) {
      const { error } = await admin.from("artisans").update({ booking_slug: candidate }).eq("id", userId)
      if (!error) return candidate
      if (/unique|duplicate/i.test(error.message || "")) {
        candidate = `${base}-${suffix++}`
        continue
      }
      return null
    }
    candidate = `${base}-${suffix++}`
  }
  return null
}

/** AD-51 · Statut lisible de l'abonnement : actif, impayé, résiliation programmée, annulé ou gratuit (Lite). */
export function billingStatut(plan: string, stripeStatus: string, cancelAtPeriodEnd: boolean): "gratuit" | "actif" | "impaye" | "resiliation" | "annule" {
  if (stripeStatus === "past_due" || stripeStatus === "unpaid") return "impaye"
  if (plan === "lite") return stripeStatus === "canceled" || stripeStatus === "incomplete_expired" ? "annule" : "gratuit"
  return cancelAtPeriodEnd ? "resiliation" : "actif"
}

/** App Store · origine de l'abonnement : « stripe » (web) ou « apple » (achat dans l'app iPhone), null sinon. */
export function billingProvider(row: { status?: string | null; provider?: string | null; stripe_subscription_id?: string | null } | null): "stripe" | "apple" | null {
  if (!row) return null
  if (row.stripe_subscription_id && ["active", "trialing", "past_due", "unpaid", "incomplete"].includes(String(row.status || ""))) return "stripe"
  if (row.provider === "apple") return "apple"
  return row.stripe_subscription_id ? "stripe" : null
}

/** Chantiers actifs (non terminés) comptés en base. */
export async function countActiveChantiers(sb: import("@supabase/supabase-js").SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await sb.from("chantiers").select("id", { count: "exact", head: true }).eq("artisan_id", userId).neq("status", "done")
  return error ? 0 : count || 0
}

/** AD-51 · Limite Lite « 1 chantier actif » contrôlée côté serveur (forfait lu en base, jamais dans user_metadata).
    Le client demande l'autorisation avant de créer ou de rouvrir un chantier ; les chantiers existants ne sont jamais touchés. */
export async function chantierGuard(sb: import("@supabase/supabase-js").SupabaseClient, userId: string): Promise<ApiResult> {
  const ent = await loadEntitlements(sb, userId)
  const limit = ent.billingEnabled && ent.aknoPlan === "lite" ? PLAN_LIMITS.lite.chantiersActifs : null
  const active = await countActiveChantiers(sb, userId)
  if (limit != null && active >= limit) {
    return { status: 403, body: { ok: false, error: "limite_chantiers", plan: ent.aknoPlan, active, limit } }
  }
  return { status: 200, body: { ok: true, plan: ent.aknoPlan, active, limit } }
}

async function status(sb: import("@supabase/supabase-js").SupabaseClient, userId: string): Promise<ApiResult> {
  const ent = await loadEntitlements(sb, userId, { strict: true })
  const month = monthKey(), day = dayKey()
  const { data: counters } = await sb.from("usage_counters").select("metric, period, count").eq("artisan_id", userId).in("period", [month, day])
  const get = (m: string, p: string) => Number((counters || []).find(c => c.metric === m && c.period === p)?.count || 0)
  let calcom = false, twilioNumber = "", forwardTo = "", pendingNumber = false, bundleStatus = ""
  const activeChantiers = await countActiveChantiers(sb, userId)
  let { data: subRow, error: subRowErr } = await sb.from("subscriptions").select("status, provider, stripe_subscription_id").eq("artisan_id", userId).maybeSingle()
  if (subRowErr) ({ data: subRow } = await sb.from("subscriptions").select("status").eq("artisan_id", userId).maybeSingle())
  const subStatut = billingStatut(ent.aknoPlan, String((subRow as { status?: string } | null)?.status || ""), ent.cancelAtPeriodEnd)
  const provider = billingProvider(subRow as { status?: string | null; provider?: string | null; stripe_subscription_id?: string | null } | null)
  try {
    const { data } = await adminClient().from("artisan_secrets").select("calcom_api_key, twilio_number, forward_to").eq("artisan_id", userId).maybeSingle()
    calcom = !!(data as { calcom_api_key?: string } | null)?.calcom_api_key
    twilioNumber = String((data as { twilio_number?: string } | null)?.twilio_number || "")
    forwardTo = String((data as { forward_to?: string } | null)?.forward_to || "")
    // update56 : numéro Akno de la réceptionniste IA (table artisan_phone_numbers) en priorité
    const { data: num } = await adminClient().from("artisan_phone_numbers").select("phone_number").eq("artisan_id", userId).eq("active", true).limit(1).maybeSingle()
    if (num?.phone_number) { twilioNumber = String(num.phone_number); forwardTo = "" }
    const { data: lock } = await adminClient().from("phone_provision_locks").select("status").eq("artisan_id", userId).maybeSingle()
    pendingNumber = (lock as { status?: string } | null)?.status === "pending"
    const { data: art } = await adminClient().from("artisans").select("twilio_bundle_status").eq("id", userId).maybeSingle()
    bundleStatus = String((art as { twilio_bundle_status?: string } | null)?.twilio_bundle_status || "") || ""
  } catch { /* pas de service role en local */ }
  return {
    status: 200,
    body: {
      ok: true,
      entitlements: ent as unknown as Json,
      usage: {
        voice_minutes: Math.round(get("voice_seconds", month) / 60),
        devis_drafts: get("devis_drafts", month),
        sms: get("sms", month),
        voice_sessions_today: get("voice_sessions", day),
        envois: get("envois", month),
        chantiers_actifs: activeChantiers,
      },
      billing: {
        enabled: billingEnabled(),
        plan: ent.aknoPlan,
        statut: subStatut,
        period_end: ent.periodEnd,
        cancel_at_period_end: ent.cancelAtPeriodEnd,
        provider,
        limits: {
          envois: ent.aknoPlan === "lite" ? PLAN_LIMITS.lite.envoisParMois : null,
          chantiers_actifs: ent.aknoPlan === "lite" ? PLAN_LIMITS.lite.chantiersActifs : null,
          voice_minutes: ent.quotas.voice_minutes,
        },
      },
      integrations: {
        calcom,
        calcom_global: !!env("CALCOM_API_KEY"),
        sms: smsConfigured(),
        resend: !!env("RESEND_API_KEY"),
        twilio_number: twilioNumber,
        forward_to: forwardTo ? `${forwardTo.slice(0, 5)}…${forwardTo.slice(-2)}` : "",
        twilio_number_pending: pendingNumber,
        regulatory_per_artisan: bundlePerArtisan(),
        regulatory_status: bundleStatus,
      },
    },
  }
}

/* AD-51 · Anciennes offres « Akno Bureau » / « Clients + Bureau » (essai gratuit de 30 jours, option réceptionniste payante) :
   désactivées. Le seul paiement possible passe par les forfaits Standard / Pro sans essai (/api/stripe-checkout). */
const LEGACY_CHECKOUT_GONE: ApiResult = {
  status: 410,
  body: { error: "Cette offre n'existe plus. Choisis Standard ou Pro dans Compte › Abonnement.", forfaits: true },
}

/** update46 · Retour de paiement : relit la session chez Stripe (côté serveur) et met à jour l'abonnement tout de suite,
    sans attendre le webhook. Le navigateur ne transmet que l'identifiant de session. */
async function checkoutSync(sb: import("@supabase/supabase-js").SupabaseClient, userId: string, body: Json): Promise<ApiResult> {
  if (!billingEnabled()) return { status: 503, body: { error: "Paiement non activé." } }
  const id = String(body.session_id || "")
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return { status: 400, body: { error: "Session de paiement invalide." } }
  const s = await stripe("GET", `/checkout/sessions/${id}`)
  if (!s.ok) return { status: 404, body: { error: "Session de paiement introuvable." } }
  if (String(s.data.client_reference_id || "") !== userId) return { status: 403, body: { error: "Cette session ne correspond pas à ton compte." } }
  const done = s.data.status === "complete"
  if (done && s.data.subscription) {
    try { await syncSubscription(String(s.data.subscription), userId) } catch (e) { await reportError(e, { route: "account", action: "checkout_sync" }) }
    try { await ensureDefaultPaymentMethod(String(s.data.subscription)) } catch (e) { await reportError(e, { route: "account", action: "default_pm" }) }
  }
  const ent = await loadEntitlements(sb, userId)
  return { status: 200, body: { ok: true, complete: done, entitlements: ent as unknown as Json } }
}

async function billingPortal(userId: string, headers?: Headers): Promise<ApiResult> {
  if (!billingEnabled()) return { status: 503, body: { error: "Le paiement en ligne n'est pas encore activé." } }
  let admin
  try { admin = adminClient() } catch { return { status: 503, body: { error: "SUPABASE_SERVICE_ROLE_KEY manquante." } } }
  const { data: sub } = await admin.from("subscriptions").select("stripe_customer_id").eq("artisan_id", userId).maybeSingle()
  let customer = String(sub?.stripe_customer_id || "")
  if (!customer) {
    const { data: u } = await admin.auth.admin.getUserById(userId)
    customer = String((u?.user?.user_metadata as Record<string, unknown> | undefined)?.stripe_customer_id || "")
  }
  if (!customer) return { status: 404, body: { error: "Tu n'as pas encore d'abonnement payant.", offers: true } }
  const base = (origin(headers) || appUrl()).replace(/\/$/, "")
  if (!base) return { status: 503, body: { error: "APP_URL manquante." } }
  const s = await stripe("POST", "/billing_portal/sessions", { customer, return_url: `${base}/?billing=portal`, locale: "fr" })
  if (!s.ok || !s.data.url) {
    await reportError(new Error("Stripe : portail client indisponible"), { route: "account", action: "billing_portal" })
    return { status: 502, body: { error: "Le portail d'abonnement Stripe est indisponible pour le moment. Réessaie dans quelques minutes." } }
  }
  return { status: 200, body: { ok: true, url: String(s.data.url) } }
}

async function saveCalcom(userId: string, body: Json): Promise<ApiResult> {
  const key = String(body.key || "").trim()
  const ev = Number(body.event_type_id)
  let admin
  try { admin = adminClient() } catch { return { status: 503, body: { error: "SUPABASE_SERVICE_ROLE_KEY manquante." } } }
  if (!key) {
    await admin.from("artisan_secrets").upsert({ artisan_id: userId, calcom_api_key: null, calcom_event_type_id: null, updated_at: new Date().toISOString() }, { onConflict: "artisan_id" })
    return { status: 200, body: { ok: true, removed: true } }
  }
  if (!/^cal_(live|test)_[A-Za-z0-9]+$/.test(key) && key.length < 20) return { status: 400, body: { error: "Clé Cal.com invalide (elle commence par cal_live_)." } }
  const r = await fetch("https://api.cal.com/v2/me", { headers: { Authorization: `Bearer ${key}`, "cal-api-version": "2024-06-14" } })
  if (!r.ok) return { status: 400, body: { error: "Cal.com refuse cette clé. Vérifie-la dans Cal.com → Réglages → Développeur → Clés API." } }
  await admin.from("artisan_secrets").upsert({ artisan_id: userId, calcom_api_key: key, calcom_event_type_id: Number.isFinite(ev) && ev > 0 ? ev : null, updated_at: new Date().toISOString() }, { onConflict: "artisan_id" })
  return { status: 200, body: { ok: true } }
}

function tvaFromSiren(siren: string) {
  const n = Number(siren)
  if (!/^\d{9}$/.test(siren) || !Number.isFinite(n)) return ""
  const key = (12 + 3 * (n % 97)) % 97
  return `FR${String(key).padStart(2, "0")}${siren}`
}

async function siretLookup(body: Json): Promise<ApiResult> {
  const q = String(body.siret || "").replace(/\s/g, "")
  if (!/^\d{9}(\d{5})?$/.test(q)) return { status: 400, body: { error: "SIRET (14 chiffres) ou SIREN (9 chiffres) attendu." } }
  try {
    const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${q}&page=1&per_page=1`, { headers: { Accept: "application/json" } })
    if (!r.ok) return { status: 502, body: { error: "Annuaire des entreprises indisponible. Remplissez à la main." } }
    const data = await r.json() as { results?: Array<Record<string, unknown>> }
    const e = data.results?.[0]
    if (!e) return { status: 404, body: { error: "Aucune entreprise trouvée pour ce numéro." } }
    const siege = (e.siege || {}) as Record<string, unknown>
    const matching = Array.isArray(e.matching_etablissements) ? e.matching_etablissements as Array<Record<string, unknown>> : []
    const etab = matching.find(m => String(m.siret) === q) || siege
    const siren = String(e.siren || q.slice(0, 9))
    const adresse = [etab.numero_voie, etab.indice_repetition, etab.type_voie, etab.libelle_voie].filter(Boolean).join(" ") || String(etab.adresse || "").replace(/\s\d{5}\s.*$/, "")
    const naf = String(e.activite_principale || etab.activite_principale || "")
    const complements = (e.complements || {}) as Record<string, unknown>
    const nature = String(e.nature_juridique || "")
    return {
      status: 200,
      body: {
        ok: true,
        nom: String(e.nom_raison_sociale || e.nom_complet || ""),
        siret: String(etab.siret || (q.length === 14 ? q : "")),
        siren,
        tva: tvaFromSiren(siren),
        adresse,
        cp_ville: [etab.code_postal, etab.libelle_commune].filter(Boolean).join(" "),
        ape: naf,
        entrepreneur_individuel: complements.est_entrepreneur_individuel === true || nature === "1000",
        nature_juridique: nature,
      },
    }
  } catch {
    return { status: 502, body: { error: "Annuaire des entreprises indisponible. Remplissez à la main." } }
  }
}

/* update57 · « Ma réceptionniste » : aperçu d'une voix Grok (API Text to Speech xAI, POST /v1/tts, même liste de voix
   que le temps réel — https://docs.x.ai/developers/model-capabilities/audio/text-to-speech). Réservé à l'option
   Réceptionniste, 40 aperçus / jour / artisan (~0,004 $ l'aperçu : 15 $ / 1 M caractères). Rien n'est stocké. */
const TTS_VOICES = new Set(["altair", "ara", "atlas", "aurora", "carina", "castor", "celeste", "cosmo", "eve", "helios", "helix", "iris", "kepler", "leo", "liora", "lumen", "luna", "lux", "naksh", "orion", "perseus", "rex", "rigel", "sal", "sirius", "ursa", "zagan", "zenith", "3ixfadarbuwy"])
async function voicePreview(sb: import("@supabase/supabase-js").SupabaseClient, userId: string, body: Json): Promise<ApiResult> {
  const key = env("XAI_API_KEY")
  if (!key) return { status: 503, body: { error: "La clé XAI_API_KEY n'est pas configurée sur le serveur." } }
  const ent = await loadEntitlements(sb, userId)
  if (!can(ent, "reception")) return { status: 402, body: { error: upgradeError("reception", ent), code: "upgrade" } }
  const voice = String(body.voice || "").toLowerCase()
  if (!TTS_VOICES.has(voice)) return { status: 400, body: { error: "Voix inconnue." } }
  const text = String(body.text || "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 320)
  if (text.length < 4) return { status: 400, body: { error: "Texte d'aperçu manquant." } }
  const phone = body.quality === "phone"
  const speed = Math.min(1.2, Math.max(0.85, Number(body.speed) || 1))
  if (!await consume(userId, "voice_previews", dayKey(), 40)) return { status: 429, body: { error: "Limite d'aperçus atteinte pour aujourd'hui. Utilisez « Tester ma réceptionniste »." } }
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000)
  try {
    const r = await fetch("https://api.x.ai/v1/tts", {
      method: "POST", signal: ctl.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      // « Son téléphone » : WAV 8 kHz, la bande passante d'une vraie ligne (Twilio G.711) ; sinon MP3 24 kHz.
      body: JSON.stringify({ text, voice_id: voice, language: "fr", speed, output_format: phone ? { codec: "wav", sample_rate: 8000 } : { codec: "mp3", sample_rate: 24000, bit_rate: 64000 } }),
    })
    if (!r.ok) return { status: 502, body: { error: `Aperçu indisponible (xAI ${r.status}).` } }
    const bytes = new Uint8Array(await r.arrayBuffer())
    let bin = ""
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return { status: 200, body: { ok: true, mime: phone ? "audio/wav" : "audio/mpeg", audio: btoa(bin) } }
  } catch {
    return { status: 504, body: { error: "La voix met trop de temps à répondre. Réessaie." } }
  } finally { clearTimeout(t) }
}

export async function handleAccount(authorization?: string, body?: unknown, headers?: Headers): Promise<ApiResult> {
  const input = parseBody(body)
  const action0 = String(input.action || "status")
  // update78 · acceptation d'invitation employé : pas de session (le jeton suffit)
  if (action0 === "equipe_preview" || action0 === "equipe_accept") {
    try {
      const admin = adminClient()
      if (action0 === "equipe_preview") return await previewEquipeInvite(admin, String(input.token || ""))
      return await acceptEquipeInvite(admin, input)
    } catch {
      return { status: 503, body: { error: "Invitation indisponible pour le moment." } }
    }
  }
  const session = await authed(authorization)
  if (isResult(session)) return session
  const { supabase, userId } = session
  try {
    const action = action0
    if (action === "status") return await status(supabase, userId)
    if (action === "plan") { // AD-51 · forfait effectif lu en base (jamais user_metadata)
      const ent = await loadEntitlements(supabase, userId, { strict: true })
      return { status: 200, body: { ok: true, plan: ent.aknoPlan, billing: ent.billingEnabled } }
    }
    if (action === "weather") { // AD-105 · météo des chantiers (WeatherKit), silencieuse en cas d'échec
      if (!await rateLimit(userId, "weather", 30)) return { status: 200, body: { ok: true, available: false } }
      const weather = await handleWeather(input)
      // Diagnostic sans accès aux logs Vercel : compteur du jour « wx:ok » ou « wx:<raison> » (table usage_counters, lisible en SQL).
      await consume(userId, "wx:" + (weather.available === true ? "ok" : String(weather.reason || "aucune_donnee")).slice(0, 60), dayKey(), 0)
      return { status: 200, body: weather as Json }
    }
    if (!await rateLimit(userId, "account", 20)) return { status: 429, body: { error: "Trop de requêtes. Patiente une minute." } }
    if (action === "checkout" || action === "upgrade") return LEGACY_CHECKOUT_GONE
    if (action === "checkout_sync") return await checkoutSync(supabase, userId, input)
    if (action === "chantier_guard") return await chantierGuard(supabase, userId)
    if (action === "export_data") { // AD-51 · export RGPD (JSON), lu avec le jeton de l'artisan
      if (!await rateLimit(userId, "export_data", 3)) return { status: 429, body: { error: "Trop d'exports. Patiente une minute." } }
      return { status: 200, body: { ok: true, export: await exportAccountData(supabase, { id: userId, email: session.email }) } }
    }
    if (action === "portal" || action === "billing_portal") return await billingPortal(userId, headers)
    // update71 · Stripe Connect (paiement des factures sur le compte de l'artisan) — inactif tant que STRIPE_CONNECT_ENABLED≠1
    if (action === "connect_status") { try { return { status: 200, body: { ok: true, ...(await connectRefresh(adminClient(), userId)) } } } catch { return { status: 200, body: { ok: true, enabled: false, connected: false, charges: false } } } }
    if (action === "connect_onboard") return await connectOnboard(adminClient(), userId, session.email, `${appUrl() || `https://${header(headers, "host")}`}/reglages?connect=1`)
    if (action === "save_calcom") return await saveCalcom(userId, input)
    if (action === "siret_lookup") return await siretLookup(input)
    if (action === "voice_preview") return await voicePreview(supabase, userId, input)
    if (action === "accept_cgv") {
      const version = String(input.version || "").slice(0, 20)
      if (!version) return { status: 400, body: { error: "Version manquante." } }
      const { error } = await supabase.from("artisans").update({ cgv_version: version, cgv_accepted_at: new Date().toISOString() }).eq("id", userId)
      return error ? { status: 500, body: { error: "Enregistrement impossible." } } : { status: 200, body: { ok: true } }
    }
    if (action === "sms_test") {
      const ent = await loadEntitlements(supabase, userId)
      const { data: a } = await supabase.from("artisans").select("telephone, entreprise_telephone, sms_sender, entreprise_nom, nom_entreprise").eq("id", userId).maybeSingle()
      const to = String(input.to || a?.telephone || a?.entreprise_telephone || "")
      const r = await sendSmsMetered({ artisanId: userId, to, body: "Akno : ceci est un SMS de test. Tes SMS clients sont prêts.", kind: "test", sender: a?.sms_sender || a?.entreprise_nom || a?.nom_entreprise }, ent.quotas.sms)
      return r.ok ? { status: 200, body: { ok: true } } : { status: r.skipped ? 503 : 502, body: { error: r.error } }
    }
    if (action === "delete_account") { // update70 · suppression du compte (App Store / Google Play)
      if (!await rateLimit(userId, "delete_account", 3)) return { status: 429, body: { error: "Trop de tentatives. Patiente une minute." } }
      let admin
      try { admin = adminClient() } catch { return { status: 503, body: { error: "Suppression indisponible pour le moment. Écris au support." } } }
      return await deleteAccount(admin, userId, input)
    }
    if (action === "booking_link") { // update78 · lien public + options SMS agenda
      const { data, error } = await supabase.from("artisans").select("booking_token, booking_slug, booking_on, agenda_sms, entreprise_nom, nom_entreprise").eq("id", userId).maybeSingle()
      if (error && /booking_token|column/i.test(error.message || "")) return { status: 409, body: { error: "Applique d'abord la migration update78 (lien de réservation)." } }
      let token = data?.booking_token as string | null
      if (!token) {
        const { data: up, error: uerr } = await supabase.from("artisans").update({ booking_token: crypto.randomUUID() }).eq("id", userId).select("booking_token").maybeSingle()
        if (uerr) return { status: 409, body: { error: "Applique d'abord la migration update78 (lien de réservation)." } }
        token = up?.booking_token || null
      }
      if (input.booking_on === true || input.booking_on === false || input.agenda_sms === true || input.agenda_sms === false) {
        const patch: Record<string, unknown> = {}
        if (input.booking_on === true || input.booking_on === false) patch.booking_on = input.booking_on
        if (input.agenda_sms === true || input.agenda_sms === false) patch.agenda_sms = input.agenda_sms
        await supabase.from("artisans").update(patch).eq("id", userId)
      }
      const company = String(data?.entreprise_nom || data?.nom_entreprise || "").trim()
      let slug = String((data as { booking_slug?: string } | null)?.booking_slug || "").trim()
      try {
        const admin = adminClient()
        const ensured = await ensureBookingSlug(admin, userId, company)
        if (ensured) slug = ensured
      } catch { /* slug facultatif si service role absent */ }
      const { data: fresh } = await supabase.from("artisans").select("booking_token, booking_slug, booking_on, agenda_sms").eq("id", userId).maybeSingle()
      const slugOut = String(fresh?.booking_slug || slug || "").trim()
      const base = (appUrl() || origin(headers)).replace(/\/$/, "")
      const url = slugOut ? `${base}/r/${slugOut}` : `${base}/reserver/${fresh?.booking_token || token}`
      return { status: 200, body: { ok: true, token: fresh?.booking_token || token, slug: slugOut || undefined, booking_on: fresh?.booking_on !== false, agenda_sms: fresh?.agenda_sms !== false, url } }
    }
    if (action === "agenda_on_arrive") { // update78 · SMS « on arrive » immédiat (le cron quotidien est trop tard)
      const id = String(input.appointment_id || "")
      if (!id) return { status: 400, body: { error: "Intervention introuvable." } }
      const { data: apt } = await supabase.from("appointments").select("id, artisan_id, employe_id, telephone_client, travel_minutes, status, sms_on_the_way_at").eq("id", id).maybeSingle()
      if (!apt) return { status: 404, body: { error: "Intervention introuvable." } }
      // patron ou employé assigné
      if (apt.artisan_id !== userId) {
        const { data: me } = await supabase.from("employes").select("id").eq("user_id", userId).maybeSingle()
        if (!me || me.id !== apt.employe_id) return { status: 403, body: { error: "Cette intervention ne t'est pas assignée." } }
      }
      const patch: Record<string, unknown> = { status: "en_route" }
      let smsOk = false
      if (apt.telephone_client && !apt.sms_on_the_way_at) {
        const { artisan } = await artisanSmsOn(adminClient(), apt.artisan_id)
        const r = await sendAptSms(adminClient(), apt.artisan_id, apt.telephone_client, onArriveSmsText(companyOfApt(artisan), apt.travel_minutes), "on_arrive")
        if (r.ok) { patch.sms_on_the_way_at = new Date().toISOString(); smsOk = true }
      }
      const { error } = await supabase.from("appointments").update(patch).eq("id", id)
      if (error && /column|status/i.test(error.message || "")) return { status: 409, body: { error: "Applique d'abord la migration update78." } }
      return { status: 200, body: { ok: true, sms: smsOk, status: "en_route" } }
    }
    if (action === "equipe_invite") { // update78 · invitation e-mail (Resend) ; SMS en plus si un mobile est renseigné
      const ent = await loadEntitlements(supabase, userId)
      const deps = { send: (x: Parameters<typeof sendSmsMetered>[0]) => sendSmsMetered(x, ent.quotas.sms), consume, day: dayKey(), url: appUrl() || "", appUrl: appUrl() || origin(headers) }
      const r78 = await handleEquipeInvite78(supabase, userId, input, deps)
      // pas d'e-mail sur la fiche : on retombe sur l'invitation SMS (update65)
      if (r78.status === 400 && /e-mail/i.test(String((r78.body as { error?: string }).error || ""))) {
        return await handleEquipeInvite(supabase, userId, input, deps)
      }
      return r78
    }
    if (action === "provision_number") { // update76 · achat autonome du numéro Twilio (compte Akno)
      const ent = await loadEntitlements(supabase, userId)
      if (!can(ent, "reception")) return { status: 403, body: { error: upgradeError("reception", ent) } }
      if (!await rateLimit(userId, "provision_number", 3)) return { status: 429, body: { error: "Attribution déjà en cours. Patiente une minute." } }
      let admin
      try { admin = adminClient() } catch { return { status: 503, body: { error: FALLBACK_MSG, fallback: true } } }
      const { data: a } = await admin.from("artisans").select("email, entreprise_nom, nom_entreprise, prenom").eq("id", userId).maybeSingle()
      const row = a as { email?: string; entreprise_nom?: string; nom_entreprise?: string; prenom?: string } | null
      let bundleSid = "", addressSid = "", bundleStatus = ""
      try {
        const { data: reg } = await admin.from("artisans").select("twilio_bundle_sid, twilio_address_sid, twilio_bundle_status").eq("id", userId).maybeSingle()
        const g = reg as { twilio_bundle_sid?: string; twilio_address_sid?: string; twilio_bundle_status?: string } | null
        bundleSid = g?.twilio_bundle_sid || ""; addressSid = g?.twilio_address_sid || ""; bundleStatus = g?.twilio_bundle_status || ""
      } catch { /* colonnes absentes tant que la migration update76 n'est pas appliquée */ }
      const r = await provisionArtisanNumber(admin, userId, {
        twilio: twilioNumbers(),
        artisanEmail: row?.email || session.email,
        artisanName: row?.entreprise_nom || row?.nom_entreprise || row?.prenom,
        bundleSid, addressSid, bundleStatus,
        appUrl: appUrl() || origin(headers),
      })
      if (r.ok) return { status: 200, body: { ok: true, phone: r.phone, existing: !!r.existing, pending: !!r.pending } }
      return { status: r.pending ? 202 : 503, body: { error: r.error, fallback: true, pending: !!r.pending, needs_bundle: !!r.needs_bundle } }
    }
    if (action === "regulatory_submit") { // update76 · justificatifs (flag TWILIO_BUNDLE_PER_ARTISAN)
      if (!bundlePerArtisan()) return { status: 404, body: { error: "Action inconnue." } }
      if (!await rateLimit(userId, "regulatory_submit", 5)) return { status: 429, body: { error: "Trop de tentatives. Patiente une minute." } }
      let admin
      try { admin = adminClient() } catch { return { status: 503, body: { error: "Enregistrement impossible pour le moment." } } }
      const r = await submitRegulatory(admin, userId, input as { company?: string; siret?: string; address?: string; city?: string; postal?: string; representative?: string; email?: string })
      return r.ok ? { status: 200, body: { ok: true, status: r.status } } : { status: 400, body: { error: r.error } }
    }
    if (action === "chantier_rapport") {
      const chantierId = String(input.chantier_id || "").trim()
      const email = String(input.email || "").trim()
      const pdf = String(input.pdf_base64 || "").replace(/\s/g, "")
      if (!chantierId) return { status: 400, body: { error: "Chantier introuvable." } }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { status: 400, body: { error: "Adresse e-mail invalide." } }
      }
      if (!pdf || pdf.length < 100) return { status: 400, body: { error: "PDF manquant." } }
      const { data: chantier } = await supabase
        .from("chantiers")
        .select("id, artisan_id, title, client_nom")
        .eq("id", chantierId)
        .eq("artisan_id", userId)
        .maybeSingle()
      if (!chantier) return { status: 404, body: { error: "Chantier introuvable." } }
      const { data: artisan } = await supabase
        .from("artisans")
        .select("email, entreprise_email, entreprise_nom, nom_entreprise")
        .eq("id", userId)
        .maybeSingle()
      const company = String(artisan?.entreprise_nom || artisan?.nom_entreprise || "Votre entreprise").trim()
      const replyTo = replyToFor(undefined, String(artisan?.entreprise_email || artisan?.email || ""))
      const title = String(chantier.title || "").trim()
      const mailed = await sendResend({
        to: email,
        subject: `Rapport de fin de chantier – ${company}`,
        html: chantierRapportEmailHtml({
          client: String(chantier.client_nom || "").trim() || undefined,
          title: title || undefined,
          company,
        }),
        company,
        replyTo,
        attachments: [{ filename: "rapport-fin-de-chantier.pdf", content: pdf }],
      })
      if (!mailed.ok) return { status: 502, body: { error: mailed.error } }
      const sentAt = new Date().toISOString()
      const { error } = await supabase
        .from("chantiers")
        .update({ rapport_envoye_at: sentAt })
        .eq("id", chantierId)
        .eq("artisan_id", userId)
      if (error) return { status: 500, body: { error: "Enregistrement impossible." } }
      return { status: 200, body: { ok: true, rapport_envoye_at: sentAt, email } }
    }
    return { status: 400, body: { error: "Action inconnue." } }
  } catch (e) {
    await reportError(e, { route: "account", action: String(input.action || "") })
    return { status: 500, body: { error: "Erreur serveur." } }
  }
}

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store")
  nativeCors(req.headers, res) // update70 · app native (Capacitor)
  if (req.method === "OPTIONS") { res.status(204).end(); return }
  if (req.method !== "POST") { res.status(405).json({ error: "Méthode non autorisée." }); return }
  const { status: code, body } = await handleAccount(header(req.headers, "authorization") || undefined, req.body, req.headers)
  res.status(code).json(body)
}

export type { PlanId }
