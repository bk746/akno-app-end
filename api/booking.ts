import { nativeCors } from "./_lib/http.js"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import {
  adminClient,
  bookingDurationLabelFr,
  bookingWhenLabelParis,
  looksLikeEmail,
  publicBookingConfirmEmailHtml,
  replyToFor,
  sendResend,
} from "./_lib/mail.js"
import { sendAptSms, confirmSmsText, companyOf as companyOfSms, artisanSmsOn } from "./_lib/agendaSms.js"
import { monthKey, usage } from "./_lib/limits.js"
import { loadEffectiveAknoPlan, loadEntitlements } from "./_lib/plans.js"
import { notifyArtisan } from "./_lib/push.js"
import { smsCapable, smsConfigured } from "./_lib/sms.js"
import { bridgeArtisan } from "./_lib/twilioVoice.js"
import { sendArtisanBookingRecap, smsReminderActive } from "./_lib/artisanRecap.js"
import { ensureClientFiche } from "./_lib/clientFiche.js"
import { waitUntil } from "@vercel/functions"

type Json = Record<string, unknown>
const TZ = "Europe/Paris"
const env = (name: string) => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name]
const DAYS_FR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"]

export type BookingSlot = { start: string; end?: string; label: string; date: string; heure: string }

type SlotsInput = { date_from?: string; date_to?: string; preferred_day?: string; duree_minutes?: number }
type BookInput = {
  client?: string
  telephone?: string
  email?: string
  date?: string
  heure?: string
  duree_minutes?: number
  objet?: string
  adresse?: string
  ville?: string
  notes?: string
  kind?: string
  source?: string
}

function parisParts(d: Date) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  })
  const p = Object.fromEntries(fmt.formatToParts(d).filter(x => x.type !== "literal").map(x => [x.type, x.value]))
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour), minute: Number(p.minute), weekday: p.weekday || "" }
}

function pad(n: number) { return String(n).padStart(2, "0") }
function isoDay(y: number, m: number, d: number) { return `${y}-${pad(m)}-${pad(d)}` }

function zonedTimeToUtc(y: number, m: number, d: number, h: number, min: number) {
  const utcGuess = Date.UTC(y, m - 1, d, h, min, 0)
  const p = parisParts(new Date(utcGuess))
  const asIf = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
  return new Date(utcGuess + (Date.UTC(y, m - 1, d, h, min) - asIf))
}

function addDaysYmd(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return isoDay(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

function todayParis() {
  const p = parisParts(new Date())
  return isoDay(p.year, p.month, p.day)
}

function formatParisLabel(iso: string) {
  return new Date(iso).toLocaleString("fr-FR", {
    timeZone: TZ, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  })
}

function formatHourFr(iso: string) {
  const p = parisParts(new Date(iso))
  if (p.minute === 0) return `${p.hour} h`
  return `${p.hour} h ${pad(p.minute)}`
}

function publicBookPushBody(client: string, startIso: string) {
  const day = new Date(startIso).toLocaleDateString("fr-FR", {
    timeZone: TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
  })
  return `${client} · ${day} à ${formatHourFr(startIso)}`
}

function slotView(startIso: string, endIso?: string): BookingSlot {
  const p = parisParts(new Date(startIso))
  return {
    start: new Date(startIso).toISOString(),
    end: endIso ? new Date(endIso).toISOString() : undefined,
    label: formatParisLabel(startIso),
    date: isoDay(p.year, p.month, p.day),
    heure: `${pad(p.hour)}:${pad(p.minute)}`,
  }
}

function isBusiness(startIso: string, endIso?: string) {
  const p = parisParts(new Date(startIso))
  const dow = new Date(startIso).toLocaleString("en-US", { timeZone: TZ, weekday: "short" })
  if (!["Mon", "Tue", "Wed", "Thu", "Fri"].includes(dow) || p.hour < 8) return false
  if (endIso) {
    const e = parisParts(new Date(endIso))
    if (e.hour > 18 || (e.hour === 18 && e.minute > 0)) return false
    return true
  }
  return p.hour < 17 || (p.hour === 17 && p.minute === 0)
}

function parsePreferredDay(raw?: string): { from?: string; to?: string; weekday?: number } {
  const v = (raw || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  if (!v) return {}
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return { from: v, to: v }
  const today = todayParis()
  if (v === "aujourd'hui" || v === "aujourdhui") return { from: today, to: today }
  if (v === "demain") { const t = addDaysYmd(today, 1); return { from: t, to: t } }
  const idx = DAYS_FR.findIndex(d => d.normalize("NFD").replace(/[\u0300-\u036f]/g, "") === v)
  if (idx >= 0) return { weekday: idx, from: today, to: addDaysYmd(today, 13) }
  return {}
}

function resolveRange(input: SlotsInput) {
  const pref = parsePreferredDay(input.preferred_day)
  const today = todayParis()
  const tomorrow = addDaysYmd(today, 1)
  let from = input.date_from || pref.from || tomorrow
  let to = input.date_to || pref.to || addDaysYmd(from, 4)
  if (from < today) from = today
  if (to < from) to = from
  return { from, to, weekday: pref.weekday }
}

function toE164(raw?: string) {
  if (!raw) return undefined
  const d = raw.replace(/[^\d+]/g, "")
  if (d.startsWith("+") && d.length >= 10) return d
  if (d.startsWith("0033")) return `+${d.slice(2)}`
  if (d.startsWith("33") && d.length >= 11) return `+${d}`
  if (/^0[1-9]\d{8}$/.test(d)) return `+33${d.slice(1)}`
  return undefined
}

async function verifyUser(authorization?: string) {
  const access = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : ""
  if (!access) return { error: { status: 401, body: { error: "Non authentifié." } } }
  const supabaseUrl = env("VITE_SUPABASE_URL") || env("SUPABASE_URL")
  const supabaseKey = env("VITE_SUPABASE_ANON_KEY") || env("SUPABASE_ANON_KEY")
  if (!supabaseUrl || !supabaseKey) return { error: { status: 503, body: { error: "Configuration Supabase manquante." } } }
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: { user }, error } = await supabase.auth.getUser(access)
  if (error || !user) return { error: { status: 401, body: { error: "Session invalide." } } }
  const db = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${access}` } },
  })
  return { user, db }
}

/* update44 : un agenda par artisan.
   1) clé Cal.com propre à l'artisan (table artisan_secrets, jamais lisible par le navigateur) ;
   2) sinon clé globale CALCOM_API_KEY, réservée au compte CALCOM_OWNER_ARTISAN_ID s'il est défini ;
   3) sinon agenda interne Akno : créneaux libres calculés depuis ses propres rendez-vous. */
type CalCfg = { key: string; eventTypeId?: number }

async function resolveCalConfig(userId: string): Promise<CalCfg | null> {
  try {
    const admin = adminClient()
    const { data } = await admin.from("artisan_secrets").select("calcom_api_key, calcom_event_type_id").eq("artisan_id", userId).maybeSingle()
    const key = String((data as { calcom_api_key?: string } | null)?.calcom_api_key || "").trim()
    if (key) {
      const ev = Number((data as { calcom_event_type_id?: number } | null)?.calcom_event_type_id)
      return { key, eventTypeId: Number.isFinite(ev) && ev > 0 ? ev : undefined }
    }
  } catch { /* pas de service role : on passe à la clé globale */ }
  const global = (env("CALCOM_API_KEY") || "").trim()
  const owner = (env("CALCOM_OWNER_ARTISAN_ID") || "").trim()
  if (global && (!owner || owner === userId)) {
    const ev = Number(env("CALCOM_EVENT_TYPE_ID"))
    return { key: global, eventTypeId: Number.isFinite(ev) && ev > 0 ? ev : undefined }
  }
  return null
}

function calHeaders(cfg: CalCfg, version: string) {
  return {
    Authorization: `Bearer ${cfg.key}`,
    "Content-Type": "application/json",
    "cal-api-version": version,
  }
}

async function calFetch(cfg: CalCfg, path: string, version: string, init?: RequestInit) {
  const r = await fetch(`https://api.cal.com${path}`, { ...init, headers: { ...calHeaders(cfg, version), ...(init?.headers || {}) } })
  const payload = await r.json().catch(() => ({})) as Json
  return { r, payload }
}

/** Vérifie une clé Cal.com (utilisé par Réglages → Agenda). */
export async function checkCalcomKey(key: string) {
  const me = await calFetch({ key }, "/v2/me", "2024-06-14")
  return me.r.ok
}

type CalEventType = { id?: number; hidden?: boolean; lengthInMinutes?: number; length?: number }

function collectEventTypes(data: unknown): CalEventType[] {
  if (!data) return []
  if (Array.isArray(data)) return data as CalEventType[]
  if (typeof data !== "object") return []
  const o = data as { eventTypes?: CalEventType[]; eventTypeGroups?: { eventTypes?: CalEventType[] }[] }
  if (Array.isArray(o.eventTypes)) return o.eventTypes
  if (Array.isArray(o.eventTypeGroups)) return o.eventTypeGroups.flatMap(g => g.eventTypes || [])
  return []
}

const eventTypeCache = new Map<string, { id: number; lengthInMinutes?: number }>()
const SLOTS_CACHE_MS = 30_000
const slotsCache = new Map<string, { at: number; value: { ok: boolean; timezone: string; slots: BookingSlot[]; error?: string } }>()

async function resolveEventType(cfg: CalCfg): Promise<{ id: number; lengthInMinutes?: number }> {
  const cacheId = `${cfg.key.slice(-10)}|${cfg.eventTypeId || ""}`
  const hit = eventTypeCache.get(cacheId)
  if (hit) return hit
  const n = cfg.eventTypeId || NaN
  if (Number.isFinite(n) && n > 0) {
    const v: { id: number; lengthInMinutes?: number } = { id: n }
    eventTypeCache.set(cacheId, v)
    return v
  }
  let { r, payload } = await calFetch(cfg, "/v2/event-types", "2026-06-12")
  let list = collectEventTypes(payload.data)
  if (!list.length) {
    const me = await calFetch(cfg, "/v2/me", "2024-06-14")
    const username = (me.payload.data as { username?: string } | undefined)?.username
    if (username) {
      ({ r, payload } = await calFetch(cfg, `/v2/event-types?username=${encodeURIComponent(username)}`, "2026-06-12"))
      list = collectEventTypes(payload.data)
    }
  }
  if (!r.ok && !list.length) throw new Error("Impossible de lire les types d'événement Cal.com.")
  const first = list.find(x => !x.hidden && x.id) || list.find(x => x.id)
  if (!first?.id) throw new Error("Aucun type d'événement Cal.com n'a été trouvé. Ajoute CALCOM_EVENT_TYPE_ID.")
  const v = { id: first.id, lengthInMinutes: first.lengthInMinutes || first.length }
  eventTypeCache.set(cacheId, v)
  return v
}

function flattenSlots(data: unknown): BookingSlot[] {
  const out: BookingSlot[] = []
  if (!data || typeof data !== "object") return out
  for (const items of Object.values(data as Record<string, unknown>)) {
    if (!Array.isArray(items)) continue
    for (const item of items) {
      const start = typeof item === "string" ? item : (item as { start?: string })?.start
      const end = typeof item === "object" && item ? (item as { end?: string }).end : undefined
      if (!start) continue
      if (new Date(start).getTime() <= Date.now()) continue
      if (!isBusiness(start, end)) continue
      out.push(slotView(start, end))
    }
  }
  out.sort((a, b) => a.start.localeCompare(b.start))
  return out
}

async function providerGetSlots(cfg: CalCfg, input: SlotsInput, opts?: { fresh?: boolean }): Promise<{ ok: boolean; timezone: string; slots: BookingSlot[]; error?: string }> {
  const eventType = await resolveEventType(cfg)
  const eventTypeId = eventType.id
  const range = resolveRange(input)
  const duration = Math.max(15, Number(input.duree_minutes) || eventType.lengthInMinutes || 60)
  const cacheKey = `${cfg.key.slice(-10)}|${eventTypeId}|${range.from}|${range.to}|${range.weekday ?? ""}|${duration}`
  if (!opts?.fresh) {
    const hit = slotsCache.get(cacheKey)
    if (hit && Date.now() - hit.at < SLOTS_CACHE_MS) return hit.value
  }
  const q = new URLSearchParams({
    eventTypeId: String(eventTypeId),
    start: range.from,
    end: range.to,
    timeZone: TZ,
    format: "range",
  })
  if (input.duree_minutes || eventType.lengthInMinutes) q.set("duration", String(duration))
  const { r, payload } = await calFetch(cfg, `/v2/slots?${q}`, "2024-09-04")
  if (!r.ok) {
    const msg = String((payload as { error?: { message?: string }; message?: string }).error?.message || payload.message || "Impossible de lire les créneaux Cal.com.")
    const value = { ok: false, timezone: TZ, slots: [] as BookingSlot[], error: msg }
    slotsCache.set(cacheKey, { at: Date.now(), value })
    return value
  }
  let slots = flattenSlots(payload.data)
  if (range.weekday != null) slots = slots.filter(s => parisParts(new Date(s.start)).weekday && new Date(s.start).toLocaleString("en-US", { timeZone: TZ, weekday: "short" }) === ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][range.weekday!])
  const value = { ok: true, timezone: TZ, slots: slots.slice(0, 16) }
  slotsCache.set(cacheKey, { at: Date.now(), value })
  return value
}

function parseBookStart(input: BookInput) {
  const d = (input.date || "").trim()
  const h = (input.heure || "").trim().replace("h", ":")
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: "La date doit être au format AAAA-MM-JJ." }
  const hm = h.match(/^(\d{1,2}):(\d{2})$/)
  if (!hm) return { error: "L'heure doit être au format HH:MM." }
  const hours = Number(hm[1]), mins = Number(hm[2])
  if (hours < 8 || hours > 17 || (hours === 17 && mins > 0)) return { error: "Les rendez-vous sont possibles de 8 h à 18 h." }
  const start = zonedTimeToUtc(Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8, 10)), hours, mins)
  if (Number.isNaN(start.getTime())) return { error: "Date ou heure invalide." }
  const dow = start.toLocaleString("en-US", { timeZone: TZ, weekday: "short" })
  if (!["Mon", "Tue", "Wed", "Thu", "Fri"].includes(dow)) return { error: "Les rendez-vous sont du lundi au vendredi." }
  return { start }
}

async function providerBook(cfg: CalCfg, input: BookInput) {
  const parsed = parseBookStart(input)
  if ("error" in parsed) {
    const alts = await providerGetSlots(cfg, { date_from: input.date, date_to: input.date || addDaysYmd(input.date || todayParis(), 7), duree_minutes: input.duree_minutes }).catch(() => ({ slots: [] as BookingSlot[] }))
    return { ok: false, reason: "invalid", error: parsed.error, alternatives: alts.slots.slice(0, 4) }
  }
  const eventType = await resolveEventType(cfg)
  const duration = Math.max(15, Number(input.duree_minutes) || eventType.lengthInMinutes || 60)
  const daySlots = await providerGetSlots(cfg, { date_from: input.date, date_to: input.date, duree_minutes: duration }, { fresh: true })
  // update60 : Cal.com injoignable ≠ créneau pris (sinon la réceptionniste annonçait à tort « créneau déjà pris »)
  if (!daySlots.ok) return { ok: false, reason: "error", error: daySlots.error || "Impossible de lire l'agenda Cal.com.", alternatives: [] }
  const match = daySlots.slots.find(s => Math.abs(new Date(s.start).getTime() - parsed.start.getTime()) < 60_000)
  if (!match) {
    const wider = daySlots.slots.length ? daySlots : await providerGetSlots(cfg, { date_from: input.date || todayParis(), date_to: addDaysYmd(input.date || todayParis(), 7), duree_minutes: duration })
    return { ok: false, reason: "taken", error: "Ce créneau n'est plus disponible.", alternatives: wider.slots.slice(0, 4) }
  }

  const eventTypeId = eventType.id
  const address = [input.adresse, input.ville].filter(Boolean).join(", ")
  const attendee: Json = {
    name: (input.client || "Client").trim(),
    timeZone: TZ,
    language: "fr",
  }
  const phone = toE164(input.telephone)
  if (phone) attendee.phoneNumber = phone
  const email = (input.email || "").trim()
  if (email && email.includes("@")) attendee.email = email
  if (!attendee.email && !attendee.phoneNumber) {
    const hint = (input.telephone || "").trim()
      ? "Le numéro de téléphone n'est pas valide. Demande-le à nouveau chiffre par chiffre, ou un e-mail."
      : "Il faut un numéro de téléphone ou un e-mail pour confirmer le rendez-vous."
    return { ok: false, reason: "invalid", error: hint, alternatives: [] }
  }

  const body: Json = {
    eventTypeId,
    start: match.start,
    attendee,
    ...(input.duree_minutes ? { lengthInMinutes: duration } : {}),
  }
  if (address) body.location = { type: "attendeeAddress", address }
  const notes = [input.objet, input.notes, address && `Adresse : ${address}`].filter(Boolean).join(" — ")
  if (notes) body.bookingFieldsResponses = { notes }

  const attempt = async (payload: Json) => calFetch(cfg, "/v2/bookings", "2026-02-25", { method: "POST", body: JSON.stringify(payload) })
  let { r, payload } = await attempt(body)
  if (!r.ok && body.location) {
    const retry = { ...body }
    delete retry.location
    ;({ r, payload } = await attempt(retry))
  }
  if (!r.ok && body.bookingFieldsResponses) {
    const retry = { ...body }
    delete retry.location
    delete retry.bookingFieldsResponses
    ;({ r, payload } = await attempt(retry))
  }
  if (!r.ok) {
    const msg = String((payload as { error?: { message?: string }; message?: string }).error?.message || payload.message || "Impossible de réserver ce créneau.")
    // Cal.com refuse : créneau réellement indisponible (message explicite) ou erreur technique.
    const taken = r.status === 409 || /not available|no available|already ha(s|ve) (a )?booking|unavailable|booked|disponible/i.test(msg)
    const alts = taken ? await providerGetSlots(cfg, { date_from: input.date || todayParis(), date_to: addDaysYmd(input.date || todayParis(), 7), duree_minutes: duration }).catch(() => ({ slots: [] as BookingSlot[] })) : { slots: [] as BookingSlot[] }
    return { ok: false, reason: taken ? "taken" : "error", error: msg, alternatives: alts.slots.slice(0, 4) }
  }
  const data = (payload.data && !Array.isArray(payload.data) ? payload.data : Array.isArray(payload.data) ? payload.data[0] : payload.data) as {
    start?: string; end?: string; uid?: string; duration?: number; title?: string
  } | undefined
  const start = data?.start || match.start
  const end = data?.end || match.end || new Date(new Date(start).getTime() + duration * 60_000).toISOString()
  slotsCache.clear()
  return {
    ok: true,
    confirmation: `Rendez-vous confirmé ${formatParisLabel(start)} pour ${attendee.name}.`,
    start,
    end,
    cal_uid: data?.uid,
    label: formatParisLabel(start),
  }
}

/* ---------- Agenda interne (sans Cal.com) ---------- */
const SETUP_DAY_IDS = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"] as const
type SetupDayId = (typeof SETUP_DAY_IDS)[number]
const DOW_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const
const DOW_TO_SETUP: Record<string, SetupDayId> = {
  Mon: "lun", Tue: "mar", Wed: "mer", Thu: "jeu", Fri: "ven", Sat: "sam", Sun: "dim",
}
const SLOT_STEP_MIN = 30
const MAX_SLOTS_PER_DAY = 16
const PUBLIC_SLOT_DAYS = 14

function firstAlignedSlotMin(openMin: number) {
  return Math.ceil(openMin / SLOT_STEP_MIN) * SLOT_STEP_MIN
}

type AgendaDelai = "2h" | "lendemain" | "48h"
type AgendaRules = {
  horaires: Record<SetupDayId, [string, string] | null>
  duree: number
  trajet: number
  max_jour: number
  delai: AgendaDelai
  pause: { on: boolean; start: string; end: string }
}

function defaultHorairesMap(): Record<SetupDayId, [string, string] | null> {
  return {
    lun: ["08:00", "18:00"],
    mar: ["08:00", "18:00"],
    mer: ["08:00", "18:00"],
    jeu: ["08:00", "18:00"],
    ven: ["08:00", "18:00"],
    sam: null,
    dim: null,
  }
}

function parseHoraires(raw: unknown): Record<SetupDayId, [string, string] | null> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaultHorairesMap()
  const o = raw as Record<string, unknown>
  if (!SETUP_DAY_IDS.some(id => id in o)) return defaultHorairesMap()
  const map = {} as Record<SetupDayId, [string, string] | null>
  for (const id of SETUP_DAY_IDS) {
    const v = o[id]
    if (Array.isArray(v) && v.length >= 2) map[id] = [String(v[0]), String(v[1])]
    else map[id] = null
  }
  return map
}

function parseAgendaDelai(raw: unknown): AgendaDelai {
  if (raw === "2h" || raw === "lendemain" || raw === "48h") return raw
  return "lendemain"
}

function parseAgendaPause(raw: unknown): { on: boolean; start: string; end: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { on: false, start: "12:00", end: "13:30" }
  const o = raw as Record<string, unknown>
  return {
    on: o.on === true,
    start: typeof o.start === "string" ? o.start : "12:00",
    end: typeof o.end === "string" ? o.end : "13:30",
  }
}

function parseAgendaRules(horairesRaw: unknown, receptionConfig: unknown, dureeOverride?: number): AgendaRules {
  const horaires = parseHoraires(horairesRaw)
  let duree = 60
  let trajet = 0
  let max_jour = 99
  let delai: AgendaDelai = "lendemain"
  let pause = { on: false, start: "12:00", end: "13:30" }
  if (receptionConfig && typeof receptionConfig === "object" && !Array.isArray(receptionConfig)) {
    const agenda = (receptionConfig as Record<string, unknown>).agenda
    if (agenda && typeof agenda === "object" && !Array.isArray(agenda)) {
      const o = agenda as Record<string, unknown>
      const d = Number(o.duree)
      if (d === 30 || d === 60 || d === 90 || d === 120) duree = d
      const t = Number(o.trajet)
      if (t === 0 || t === 15 || t === 30 || t === 45) trajet = t
      const m = Number(o.max_jour)
      if (Number.isFinite(m) && m >= 1) max_jour = Math.min(24, Math.round(m))
      delai = parseAgendaDelai(o.delai)
      pause = parseAgendaPause(o.pause)
    }
  }
  const durIn = Number(dureeOverride)
  if (Number.isFinite(durIn) && durIn >= 15) duree = Math.round(durIn)
  return { horaires, duree, trajet, max_jour, delai, pause }
}

async function loadAgendaRules(db: SupabaseClient, userId: string, dureeOverride?: number): Promise<AgendaRules> {
  const { data } = await db.from("artisans").select("horaires, reception_config").eq("id", userId).maybeSingle()
  return parseAgendaRules(
    (data as { horaires?: unknown } | null)?.horaires,
    (data as { reception_config?: unknown } | null)?.reception_config,
    dureeOverride,
  )
}

function parseHm(s: string): number | null {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2])
  if (h < 0 || h > 23 || min < 0 || min > 59) return null
  return h * 60 + min
}

function minDelaiMs(rules: AgendaRules, now = Date.now()) {
  if (rules.delai === "2h") return now + 2 * 3600e3
  if (rules.delai === "48h") return now + 48 * 3600e3
  const tomorrow = addDaysYmd(todayParis(), 1)
  return parisDay(tomorrow, 0, 0).getTime()
}

function dayWindow(rules: AgendaRules, ymd: string): { openMin: number; closeMin: number; dow: string; dayId: SetupDayId } | null {
  const probe = parisDay(ymd, 12, 0)
  const dow = probe.toLocaleString("en-US", { timeZone: TZ, weekday: "short" })
  const dayId = DOW_TO_SETUP[dow]
  if (!dayId) return null
  const pair = rules.horaires[dayId]
  if (!pair) return null
  const openMin = parseHm(pair[0]), closeMin = parseHm(pair[1])
  if (openMin == null || closeMin == null || closeMin <= openMin) return null
  return { openMin, closeMin, dow, dayId }
}

function overlapsPause(rules: AgendaRules, ymd: string, startMs: number, endMs: number) {
  if (!rules.pause.on) return false
  const ps = parseHm(rules.pause.start), pe = parseHm(rules.pause.end)
  if (ps == null || pe == null || pe <= ps) return false
  const pauseA = parisDay(ymd, Math.floor(ps / 60), ps % 60).getTime()
  const pauseB = parisDay(ymd, Math.floor(pe / 60), pe % 60).getTime()
  return startMs < pauseB && endMs > pauseA
}

type BusyRange = { a: number; b: number }

function expandBusyForTrajet(busy: BusyRange[], trajetMin: number): BusyRange[] {
  if (!trajetMin) return busy
  const pad = trajetMin * 60_000
  return busy.map(x => ({ a: x.a - pad, b: x.b + pad }))
}

function overlapsBusy(startMs: number, endMs: number, busy: BusyRange[]) {
  return busy.some(x => x.a < endMs && x.b > startMs)
}

type SlotCheckCtx = {
  rules: AgendaRules
  minStartMs: number
  busy: BusyRange[]
  apptCountByDay: Map<string, number>
  weekdayFilter?: number
}

function slotIsAvailable(ctx: SlotCheckCtx, ymd: string, start: Date, end: Date): true | string {
  const startMs = start.getTime(), endMs = end.getTime()
  if (startMs < ctx.minStartMs) return "too_soon"
  const win = dayWindow(ctx.rules, ymd)
  if (!win) return "closed"
  if (ctx.weekdayFilter != null && DOW_SHORT[ctx.weekdayFilter] !== win.dow) return "wrong_day"
  const sp = parisParts(start), ep = parisParts(end)
  const startMin = sp.hour * 60 + sp.minute
  const endMin = ep.hour * 60 + ep.minute
  if (startMin < win.openMin || endMin > win.closeMin) return "outside_hours"
  if (isoDay(sp.year, sp.month, sp.day) !== ymd || isoDay(ep.year, ep.month, ep.day) !== ymd) return "outside_hours"
  const count = ctx.apptCountByDay.get(ymd) || 0
  if (count >= ctx.rules.max_jour) return "day_full"
  if (overlapsPause(ctx.rules, ymd, startMs, endMs)) return "pause"
  if (overlapsBusy(startMs, endMs, ctx.busy)) return "busy"
  return true
}

function parseInternalBookStart(input: BookInput, rules: AgendaRules) {
  const d = (input.date || "").trim()
  const h = (input.heure || "").trim().replace("h", ":")
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: "La date doit être au format AAAA-MM-JJ." }
  const hm = h.match(/^(\d{1,2}):(\d{2})$/)
  if (!hm) return { error: "L'heure doit être au format HH:MM." }
  const hours = Number(hm[1]), mins = Number(hm[2])
  const start = zonedTimeToUtc(Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8, 10)), hours, mins)
  if (Number.isNaN(start.getTime())) return { error: "Date ou heure invalide." }
  const duration = rules.duree
  const win = dayWindow(rules, d)
  if (!win) return { error: "Ce jour n'est pas ouvert aux rendez-vous." }
  const sp = parisParts(start)
  const startMin = sp.hour * 60 + sp.minute
  const endMin = startMin + duration
  if (startMin < win.openMin || endMin > win.closeMin) {
    return { error: "L'heure est en dehors des horaires d'ouverture." }
  }
  const end = new Date(start.getTime() + duration * 60_000)
  return { start, end, ymd: d }
}

function parisDay(ymd: string, h: number, m: number) {
  return zonedTimeToUtc(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)), Number(ymd.slice(8, 10)), h, m)
}

/** Un RDV annulé libère son créneau (statut null = ancien RDV actif). */
function isActiveAppointment(r: unknown): boolean {
  return String((r as { status?: string | null }).status ?? "") !== "annule"
}

async function busyRanges(db: SupabaseClient, userId: string, fromIso: string, toIso: string) {
  const { data } = await db.from("appointments").select("start, end, status").eq("artisan_id", userId).lt("start", toIso).gt("end", fromIso).limit(500)
  return (data || []).filter(isActiveAppointment).map(r => ({ a: new Date(String((r as { start: string }).start)).getTime(), b: new Date(String((r as { end?: string }).end || (r as { start: string }).start)).getTime() }))
}

async function appointmentCountByDay(db: SupabaseClient, userId: string, fromIso: string, toIso: string) {
  const { data } = await db.from("appointments").select("start, status").eq("artisan_id", userId).gte("start", fromIso).lt("start", toIso).limit(500)
  const counts = new Map<string, number>()
  for (const r of (data || []).filter(isActiveAppointment)) {
    const p = parisParts(new Date(String((r as { start: string }).start)))
    const day = isoDay(p.year, p.month, p.day)
    counts.set(day, (counts.get(day) || 0) + 1)
  }
  return counts
}

export const SLOT_TAKEN_MESSAGE = "Ce créneau vient d'être réservé, veuillez en choisir un autre."
export const BOOK_SAVE_ERROR_MESSAGE = "Le rendez-vous n'a pas pu être enregistré. Veuillez réessayer."

/** Idempotence (relais téléphonique) : même créneau, même client = même réservation. */
const IDEM_WINDOW_MS = 30 * 60_000
const digitsOf = (v: unknown) => String(v ?? "").replace(/\D/g, "")
/** Deux numéros désignent la même ligne si leurs 9 derniers chiffres coïncident (06… = +336…). */
function samePhone(a: unknown, b: unknown) {
  const x = digitsOf(a), y = digitsOf(b)
  return x.length >= 9 && y.length >= 9 && x.slice(-9) === y.slice(-9)
}
const normName = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim()

/**
 * Réservation déjà enregistrée pour ce client sur ce créneau, créée pendant cet appel (30 min au plus) :
 * une nouvelle tentative après un délai dépassé retrouve ainsi le RDV créé par la première, au lieu de « créneau pris ».
 */
async function findSameClientBooking(db: SupabaseClient, artisanId: string, input: BookInput, start: Date) {
  const { data, error } = await db
    .from("appointments")
    .select("id, start, end, status, client, telephone_client, created_at")
    .eq("artisan_id", artisanId)
    .gte("start", new Date(start.getTime() - 60_000).toISOString())
    .lte("start", new Date(start.getTime() + 60_000).toISOString())
    .gte("created_at", new Date(Date.now() - IDEM_WINDOW_MS).toISOString())
    .limit(20)
  if (error || !Array.isArray(data)) return null
  const name = normName(input.client)
  const rows = (data as { id: string; start: string; end?: string | null; status?: string | null; client?: string | null; telephone_client?: string | null }[])
    .filter(isActiveAppointment)
    .filter(r => samePhone(r.telephone_client, input.telephone) || (!!name && name !== "client" && normName(r.client) === name))
    .sort((a, b) => String(a.id) < String(b.id) ? -1 : 1)
  return rows[0] || null
}

function idempotentOk(existing: { id: string; start: string; end?: string | null }, name: string) {
  return {
    ok: true,
    confirmation: `Rendez-vous confirmé ${formatParisLabel(existing.start)} pour ${name}.`,
    start: existing.start,
    end: existing.end || existing.start,
    label: formatParisLabel(existing.start),
    provider: "akno",
    appointment_id: existing.id,
    idempotent: true,
    reason: undefined as string | undefined,
  }
}

/**
 * Anti-double réservation sans contrainte en base : après l'insertion, on relit les RDV actifs
 * qui chevauchent (trajet compris). Le plus ancien (created_at, puis id) garde le créneau ;
 * l'insertion concurrente est retirée. `true` = notre RDV garde le créneau.
 */
async function keepsSlotAfterInsert(db: SupabaseClient, userId: string, newId: string, start: Date, end: Date, trajetMin: number): Promise<boolean> {
  const pad = Math.max(0, trajetMin) * 60_000
  const { data, error } = await db
    .from("appointments")
    .select("id, start, end, status, created_at")
    .eq("artisan_id", userId)
    .lt("start", new Date(end.getTime() + pad).toISOString())
    .gt("end", new Date(start.getTime() - pad).toISOString())
    .limit(500)
  if (error || !Array.isArray(data)) {
    // Relecture impossible : on ne confirme pas un créneau incertain.
    await releaseAppointment(db, newId)
    return false
  }
  const rows = (data as { id: string; status?: string | null; created_at?: string | null }[])
    .filter(isActiveAppointment)
    .sort((x, y) => {
      const ax = new Date(String(x.created_at || 0)).getTime() || 0
      const ay = new Date(String(y.created_at || 0)).getTime() || 0
      if (ax !== ay) return ax - ay
      return String(x.id) < String(y.id) ? -1 : String(x.id) > String(y.id) ? 1 : 0
    })
  if (!rows.length || rows[0].id === newId) return true
  await releaseAppointment(db, newId)
  return false
}

/** Retire un RDV inséré en trop : suppression, sinon passage en « annulé ». */
async function releaseAppointment(db: SupabaseClient, id: string) {
  try {
    const { error } = await db.from("appointments").delete().eq("id", id)
    if (!error) return
  } catch { /* on tente l'annulation */ }
  try {
    await db.from("appointments").update({ status: "annule" }).eq("id", id)
  } catch (e) {
    console.error("[booking] doublon non retiré", id, e instanceof Error ? e.message : e)
  }
}

export async function internalSlots(db: SupabaseClient, userId: string, input: SlotsInput) {
  const range = resolveRange(input)
  const rules = await loadAgendaRules(db, userId, input.duree_minutes)
  const duration = rules.duree
  const rangeStart = parisDay(range.from, 0, 0)
  const rangeEnd = parisDay(addDaysYmd(range.to, 1), 0, 0)
  const rawBusy = await busyRanges(db, userId, rangeStart.toISOString(), rangeEnd.toISOString())
  const busy = expandBusyForTrajet(rawBusy, rules.trajet)
  const apptCountByDay = await appointmentCountByDay(db, userId, rangeStart.toISOString(), rangeEnd.toISOString())
  const ctx: SlotCheckCtx = {
    rules,
    minStartMs: minDelaiMs(rules),
    busy,
    apptCountByDay,
    weekdayFilter: range.weekday,
  }
  const out: BookingSlot[] = []
  for (let day = range.from; day <= range.to; day = addDaysYmd(day, 1)) {
    const win = dayWindow(rules, day)
    if (!win) continue
    if (range.weekday != null && DOW_SHORT[range.weekday] !== win.dow) continue
    if ((apptCountByDay.get(day) || 0) >= rules.max_jour) continue
    let dayCount = 0
    for (let m = firstAlignedSlotMin(win.openMin); m + duration <= win.closeMin && dayCount < MAX_SLOTS_PER_DAY; m += SLOT_STEP_MIN) {
      const a = parisDay(day, Math.floor(m / 60), m % 60)
      const b = new Date(a.getTime() + duration * 60_000)
      if (slotIsAvailable(ctx, day, a, b) !== true) continue
      out.push(slotView(a.toISOString(), b.toISOString()))
      dayCount++
    }
  }
  return { ok: true, timezone: TZ, slots: out, provider: "akno" }
}

export async function internalBook(db: SupabaseClient, userId: string, input: BookInput) {
  const rules = await loadAgendaRules(db, userId, input.duree_minutes)
  const parsed = parseInternalBookStart(input, rules)
  if ("error" in parsed) {
    const alts = await internalSlots(db, userId, { date_from: input.date, date_to: addDaysYmd(input.date || todayParis(), 7), duree_minutes: rules.duree })
    return { ok: false, reason: "invalid", error: parsed.error, alternatives: alts.slots.slice(0, 4) }
  }
  const { start, end, ymd } = parsed
  const rawBusy = await busyRanges(db, userId, new Date(start.getTime() - rules.trajet * 60_000).toISOString(), new Date(end.getTime() + rules.trajet * 60_000).toISOString())
  const busy = expandBusyForTrajet(rawBusy, rules.trajet)
  const dayStart = parisDay(ymd, 0, 0)
  const dayEnd = parisDay(addDaysYmd(ymd, 1), 0, 0)
  const apptCountByDay = await appointmentCountByDay(db, userId, dayStart.toISOString(), dayEnd.toISOString())
  const ctx: SlotCheckCtx = {
    rules,
    minStartMs: minDelaiMs(rules),
    busy,
    apptCountByDay,
  }
  const name = (input.client || "Client").trim()
  const source = (input as BookInput & { source?: string }).source || "akno"
  // Idempotence : nouvelle tentative de la réceptionniste après un délai dépassé → le RDV déjà créé par cet appel est renvoyé.
  if (source === "reception") {
    const existing = await findSameClientBooking(db, userId, input, start)
    if (existing) return idempotentOk(existing, name)
  }
  const ok = slotIsAvailable(ctx, ymd, start, end)
  if (ok !== true) {
    const alts = await internalSlots(db, userId, { date_from: input.date, date_to: addDaysYmd(input.date || todayParis(), 7), duree_minutes: rules.duree })
    const msg = ok === "busy" || ok === "day_full" ? "Ce créneau n'est plus disponible." : ok === "too_soon" ? "Ce créneau est trop proche." : "Ce créneau n'est pas disponible."
    return { ok: false, reason: ok === "busy" || ok === "day_full" ? "taken" : "invalid", error: msg, alternatives: alts.slots.slice(0, 4) }
  }
  if (start.getTime() < Date.now()) {
    return { ok: false, reason: "invalid", error: "Ce créneau est déjà passé.", alternatives: [] }
  }
  const saved = await insertAppointmentRow(db, userId, input, start, end, source)
  if (!saved.id) {
    console.error("[booking] insertion RDV refusée", saved.error)
    return { ok: false, reason: "error", error: BOOK_SAVE_ERROR_MESSAGE, alternatives: [] }
  }
  if (!(await keepsSlotAfterInsert(db, userId, saved.id, start, end, rules.trajet))) {
    // Notre insertion a été retirée au profit d'une autre : si c'était la même demande du même client, elle est confirmée.
    if (source === "reception") {
      const existing = await findSameClientBooking(db, userId, input, start)
      if (existing) return idempotentOk(existing, name)
    }
    const alts = await internalSlots(db, userId, { date_from: input.date, date_to: addDaysYmd(input.date || todayParis(), 7), duree_minutes: rules.duree })
    return { ok: false, reason: "taken", error: SLOT_TAKEN_MESSAGE, alternatives: alts.slots.slice(0, 4) }
  }
  if (source !== "public") {
    await sendBookingConfirmSms(db, userId, saved.id, input, start, source)
  }
  if (source === "reception") {
    // AD-62 · RDV pris par la réceptionniste : e-mail de confirmation au client + fiche client, en arrière-plan
    // (le relais vocal attend cette réponse : rien de lent ni de bloquant ici).
    schedulePhoneBookSideEffects({ db, artisanId: userId, appointmentId: saved.id, input, start, end, source })
  }
  return {
    ok: true,
    confirmation: `Rendez-vous confirmé ${formatParisLabel(start.toISOString())} pour ${name}.`,
    start: start.toISOString(),
    end: end.toISOString(),
    label: formatParisLabel(start.toISOString()),
    provider: "akno",
    appointment_id: saved.id,
  }
}


/** Raison lisible quand sendAptSms(confirm_rdv) n'a pas abouti (diagnostic serveur, sans secrets). */
async function reasonConfirmSmsSkipped(
  db: SupabaseClient,
  artisanId: string,
  telephone?: string | null,
): Promise<string> {
  if (!telephone?.trim()) return "numéro client absent"
  if (!smsConfigured()) return "SMS non configurés (Twilio)"
  const { on } = await artisanSmsOn(db, artisanId)
  if (!on) return "agenda_sms désactivé"
  const to = toE164(telephone)
  if (!to) return "numéro invalide"
  if (!smsCapable(to)) return "numéro fixe (SMS impossible, aucun crédit consommé)"
  try {
    if (await loadEffectiveAknoPlan(db, artisanId) === "lite") return "forfait Lite (SMS non inclus)"
  } catch { /* lecture plan impossible */ }
  const { data: optout } = await db.from("sms_optout").select("phone").eq("phone", to).maybeSingle()
  if (optout) return "STOP client"
  try {
    const ent = await loadEntitlements(db, artisanId)
    const quota = ent.quotas.sms
    if (quota > 0) {
      const used = await usage(artisanId, "sms", monthKey())
      if (used >= quota) return "quota SMS du mois atteint"
    }
  } catch { /* quota illisible */ }
  return "échec envoi (Twilio ou réseau)"
}

async function sendBookingConfirmSms(
  db: SupabaseClient,
  artisanId: string,
  appointmentId: string | null,
  input: BookInput,
  start: Date,
  source: string,
) {
  try {
    const { artisan } = await artisanSmsOn(db, artisanId)
    const company = companyOfSms(artisan)
    const tel = artisan?.entreprise_telephone || artisan?.telephone || ""
    if (input.telephone) {
      const motif = (input.objet || input.notes || "").trim() || undefined
      const sms = await sendAptSms(
        db,
        artisanId,
        input.telephone,
        confirmSmsText(company, start.toISOString(), { adresse: input.adresse, ville: input.ville }, tel, motif),
        "confirm_rdv",
      )
      if (sms.ok && appointmentId) {
        await db.from("appointments").update({ sms_confirm_at: new Date().toISOString() }).eq("id", appointmentId)
      } else if (!sms.ok) {
        const reason = await reasonConfirmSmsSkipped(db, artisanId, input.telephone)
        console.error("[booking] SMS confirmation non envoyé (confirm_rdv):", reason, {
          artisanId,
          appointmentId,
          bookingSource: source,
        })
      }
    }
  } catch (e) {
    console.error(
      "[booking] SMS confirmation : erreur inattendue",
      e instanceof Error ? e.message : e,
      { artisanId, appointmentId, bookingSource: source },
    )
  }
}

type PublicBookSideEffectsInput = {
  admin: SupabaseClient
  artisanId: string
  company: string
  bookInput: BookInput
  emailClient: string
  result: { appointment_id?: string | null; start?: string; end?: string }
}

async function runPublicBookSideEffects(input: PublicBookSideEffectsInput) {
  const { admin, artisanId, company, bookInput, emailClient, result } = input
  const jobs: Promise<void>[] = []

  if (result.start) {
    const startDate = new Date(result.start)
    jobs.push(
      sendBookingConfirmSms(admin, artisanId, result.appointment_id ?? null, bookInput, startDate, "public"),
    )
  }

  if (result.start && result.end) {
    jobs.push(
      (async () => {
        try {
          await sendClientBookingConfirmEmail(
            admin,
            artisanId,
            company,
            { ...bookInput, email: emailClient },
            result.start!,
            result.end!,
          )
        } catch (e) {
          console.error(
            "[booking] E-mail confirmation client : erreur inattendue",
            e instanceof Error ? e.message : e,
            { artisanId },
          )
        }
      })(),
    )
  }

  if (result.start) {
    // AD-62 · récap e-mail à l'artisan (la réservation en ligne ne passe pas par /api/notify).
    jobs.push(
      (async () => {
        try {
          await sendArtisanBookingRecap(admin, artisanId, {
            appointmentId: result.appointment_id ?? null,
            client: bookInput.client,
            telephone: bookInput.telephone,
            email: emailClient,
            start: result.start!,
            motif: (bookInput.objet || bookInput.notes || "").trim() || null,
            adresse: bookInput.adresse,
            ville: bookInput.ville,
            sourceLabel: "en ligne",
          })
        } catch (e) {
          console.error("[booking] E-mail récap artisan : erreur inattendue", e instanceof Error ? e.message : e, { artisanId })
        }
      })(),
    )
  }

  if (result.appointment_id && result.start) {
    const clientName = (bookInput.client || "Client").trim() || "Client"
    jobs.push(
      (async () => {
        try {
          await notifyArtisan(
            artisanId,
            {
              title: "Nouveau rendez-vous",
              body: publicBookPushBody(clientName, result.start!),
              url: `/?rdv=${result.appointment_id}`,
              tag: `rdv-${result.appointment_id}`,
              kind: "rdv",
            },
            1,
          )
        } catch { /* push facultatif */ }
      })(),
    )
  }

  await Promise.allSettled(jobs)
}

function schedulePublicBookSideEffects(input: PublicBookSideEffectsInput) {
  const task = runPublicBookSideEffects(input)
  try {
    waitUntil(task)
  } catch {
    void task
  }
}

async function insertAppointmentRow(db: SupabaseClient, artisanId: string, input: BookInput & { kind?: string }, start: Date, end: Date, source: string) {
  const name = (input.client || "Client").trim()
  const row: Record<string, unknown> = {
    artisan_id: artisanId,
    title: (input.objet || "Rendez-vous").trim() || "Rendez-vous",
    client: name,
    start: start.toISOString(),
    end: end.toISOString(),
    telephone_client: input.telephone || null,
    email_client: input.email || null,
    adresse: input.adresse || null,
    ville: input.ville || null,
    notes: input.notes || null,
    kind: input.kind || "rdv",
    status: "prevu",
    booking_source: source,
  }
  let { data, error } = await db.from("appointments").insert(row).select("id").maybeSingle()
  if (error && /column|kind|booking_source|status/i.test(error.message || "")) {
    const core = { artisan_id: artisanId, title: row.title, client: name, start: row.start, end: row.end, telephone_client: row.telephone_client, email_client: row.email_client, adresse: row.adresse, ville: row.ville, notes: row.notes }
    ;({ data, error } = await db.from("appointments").insert(core).select("id").maybeSingle())
  }
  if (error || !data || !(data as { id?: string }).id) return { id: null as string | null, error: error?.message || "insert_failed" }
  return { id: (data as { id: string }).id, error: undefined as string | undefined }
}

/** Miroir Cal.com : insertion puis SMS de confirmation si elle a réussi. */
async function persistAppointment(db: SupabaseClient, artisanId: string, input: BookInput & { kind?: string }, start: Date, end: Date, source: string) {
  const saved = await insertAppointmentRow(db, artisanId, input, start, end, source)
  if (!saved.id) return saved
  if (source !== "public") {
    await sendBookingConfirmSms(db, artisanId, saved.id, input, start, source)
  }
  if (source === "calcom") {
    // AD-62 · même suivi qu'un RDV d'agenda interne pris par la réceptionniste (relais vocal avec Cal.com).
    schedulePhoneBookSideEffects({ db, artisanId, appointmentId: saved.id, input, start, end, source })
  }
  return saved
}

type PhoneBookSideEffectsInput = {
  db: SupabaseClient
  artisanId: string
  appointmentId: string | null
  input: BookInput
  start: Date
  end: Date
  source: string
}

/** AD-62 · Après un RDV téléphonique : e-mail de confirmation client (vouvoiement) et fiche client. Jamais bloquant.
 *  Le récap artisan part avec la notification de fin d'appel (/api/notify type « call ») : pas de doublon ici. */
async function runPhoneBookSideEffects(p: PhoneBookSideEffectsInput) {
  const { db, artisanId, appointmentId, input, start, end, source } = p
  const raw = input as BookInput & { prenom?: string; nom?: string }
  const jobs: Promise<void>[] = []
  const email = (input.email || "").trim()
  if (looksLikeEmail(email)) {
    jobs.push((async () => {
      try {
        await sendClientBookingConfirmEmail(db, artisanId, undefined, { ...input, email }, start.toISOString(), end.toISOString())
      } catch (e) {
        console.error("[booking] E-mail confirmation client (téléphone) : erreur inattendue", e instanceof Error ? e.message : e, { artisanId, appointmentId, bookingSource: source })
      }
    })())
  }
  jobs.push((async () => {
    try {
      await ensureClientFiche(db, artisanId, {
        nom: input.client,
        prenom: raw.prenom,
        nomFamille: raw.nom,
        telephone: input.telephone,
        email,
        adresse: input.adresse,
        ville: input.ville,
      })
    } catch (e) {
      console.error("[booking] Fiche client auto : erreur", e instanceof Error ? e.message : e, { artisanId, appointmentId })
    }
  })())
  await Promise.allSettled(jobs)
}

function schedulePhoneBookSideEffects(p: PhoneBookSideEffectsInput) {
  const task = runPhoneBookSideEffects(p).catch(() => undefined)
  try {
    waitUntil(task)
  } catch {
    void task
  }
}

function cityFromCpVille(raw?: string | null) {
  const v = String(raw || "").trim()
  if (!v) return ""
  const m = v.match(/^\d{5}\s+(.+)$/)
  return (m ? m[1] : v).trim()
}

async function publicArtisan(ref: { token?: string; slug?: string }) {
  const slug = String(ref.slug || "").trim().toLowerCase()
  const token = String(ref.token || "").trim()
  if (!slug && !token) return { error: { status: 400, body: { error: "Lien de réservation invalide." } } }
  if (!slug && token.length < 8) return { error: { status: 400, body: { error: "Lien de réservation invalide." } } }
  const admin = adminClient()
  const cols = "id, entreprise_nom, nom_entreprise, entreprise_metier, entreprise_cp_ville, booking_on, booking_token, booking_slug, agenda_sms"
  const { data, error } = slug
    ? await admin.from("artisans").select(cols).eq("booking_slug", slug).maybeSingle()
    : await admin.from("artisans").select(cols).eq("booking_token", token).maybeSingle()
  if (error && /booking_token|booking_slug|column/i.test(error.message || "")) return { error: { status: 409, body: { error: "Le lien de réservation n'est pas encore actif (migration update78)." } } }
  if (!data) return { error: { status: 404, body: { error: "Lien de réservation introuvable." } } }
  const company = String(data.entreprise_nom || data.nom_entreprise || "").trim() || "l'artisan"
  const metier = String((data as { entreprise_metier?: string }).entreprise_metier || "").trim()
  const ville = cityFromCpVille((data as { entreprise_cp_ville?: string }).entreprise_cp_ville)
  if (data.booking_on === false) {
    const named = String(data.entreprise_nom || data.nom_entreprise || "").trim()
    return { error: { status: 403, body: { error: "Les réservations en ligne sont désactivées pour le moment.", ...(named ? { company: named } : {}) } } }
  }
  return { admin, artisanId: String(data.id), company, metier, ville }
}

async function countPublicBookings(admin: SupabaseClient, artisanId: string, sinceIso: string) {
  const { count, error } = await admin
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("artisan_id", artisanId)
    .eq("booking_source", "public")
    .gte("created_at", sinceIso)
  if (error && /column|booking_source|created_at/i.test(error.message || "")) return null
  return count ?? 0
}

async function publicPhoneBookedToday(
  admin: SupabaseClient,
  artisanId: string,
  telephone?: string,
): Promise<boolean> {
  const e164 = toE164(telephone)
  if (!e164) return false
  const today = todayParis()
  const from = parisDay(today, 0, 0).toISOString()
  const to = parisDay(addDaysYmd(today, 1), 0, 0).toISOString()
  const { data, error } = await admin
    .from("appointments")
    .select("telephone_client")
    .eq("artisan_id", artisanId)
    .eq("booking_source", "public")
    .gte("created_at", from)
    .lt("created_at", to)
    .limit(50)
  if (error && /column|booking_source|created_at/i.test(error.message || "")) return false
  if (error) return false
  return (data || []).some(row =>
    toE164(String((row as { telephone_client?: string }).telephone_client || "")) === e164,
  )
}

async function assertPublicBookAllowed(admin: SupabaseClient, artisanId: string, telephone?: string) {
  const sinceHour = new Date(Date.now() - 3600_000).toISOString()
  const hourly = await countPublicBookings(admin, artisanId, sinceHour)
  if (hourly != null && hourly >= 5) {
    return "Trop de réservations en ligne pour cet artisan. Réessayez un peu plus tard ou appelez directement l'entreprise."
  }
  if (await publicPhoneBookedToday(admin, artisanId, telephone)) {
    return "Un rendez-vous a déjà été réservé avec ce numéro aujourd'hui pour cette entreprise."
  }
  return null
}

async function sendClientBookingConfirmEmail(
  admin: SupabaseClient,
  artisanId: string,
  companyIn: string | undefined,
  input: BookInput,
  startIso: string,
  endIso: string,
) {
  const to = (input.email || "").trim()
  if (!looksLikeEmail(to)) return
  const { data: artisan } = await admin
    .from("artisans")
    .select("email, entreprise_email, entreprise_telephone, telephone, entreprise_nom, nom_entreprise")
    .eq("id", artisanId)
    .maybeSingle()
  const company = (companyIn || "").trim() || String(artisan?.entreprise_nom || artisan?.nom_entreprise || "").trim() || "Votre artisan"
  const artisanEmail = String(artisan?.entreprise_email || artisan?.email || "").trim()
  const companyPhone = String(artisan?.entreprise_telephone || artisan?.telephone || "").trim()
  const adresse = [input.adresse, input.ville].filter(Boolean).join(", ").trim() || (input.adresse || "").trim()
  const motif = (input.objet || input.notes || "").trim()
  const html = publicBookingConfirmEmailHtml({
    clientName: (input.client || "").trim() || undefined,
    company,
    whenLabel: bookingWhenLabelParis(startIso),
    durationLabel: bookingDurationLabelFr(startIso, endIso),
    adresse: adresse || "—",
    motif: motif || undefined,
    companyPhone: companyPhone || undefined,
    smsReminder: await smsReminderActive(admin, artisanId, input.telephone),
  })
  const r = await sendResend({
    to,
    subject: `Rendez-vous confirmé – ${company}`,
    html,
    company,
    replyTo: replyToFor(undefined, artisanEmail || undefined),
  })
  if (!r.ok) {
    console.error("[booking] E-mail confirmation client non envoyé:", r.error, { artisanId })
  }
}

async function handlePublicBooking(input: BookInput & SlotsInput & { action?: string; token?: string; slug?: string }) {
  const found = await publicArtisan({ token: input.token, slug: input.slug })
  if ("error" in found && found.error) return found.error
  const { admin, artisanId, company, metier, ville } = found as {
    admin: SupabaseClient; artisanId: string; company: string; metier: string; ville: string
  }
  if (input.action === "public_slots") {
    const today = todayParis()
    const slots = await internalSlots(admin, artisanId, {
      ...input,
      date_from: input.date_from || today,
      date_to: input.date_to || addDaysYmd(today, PUBLIC_SLOT_DAYS - 1),
    })
    return { status: 200, body: { ...slots, company, metier, ville } }
  }
  const abuse = await assertPublicBookAllowed(admin, artisanId, input.telephone)
  if (abuse) {
    return { status: 429, body: { ok: false, reason: "rate_limit", error: abuse, alternatives: [] } }
  }
  const emailClient = (input.email || "").trim()
  if (!looksLikeEmail(emailClient)) {
    return { status: 400, body: { ok: false, reason: "invalid", error: "Adresse e-mail invalide.", alternatives: [] } }
  }
  const result = await internalBook(admin, artisanId, { ...input, email: emailClient, source: "public" } as BookInput)
  if (!result.ok) return { status: result.reason === "error" ? 503 : 409, body: result }
  schedulePublicBookSideEffects({
    admin,
    artisanId,
    company,
    bookInput: { ...input, email: emailClient, source: "public" } as BookInput,
    emailClient,
    result,
  })
  return { status: 200, body: { ...result, company } }
}

export async function handleBooking(authorization: string | undefined, body: unknown, bridgeId?: string | null): Promise<{ status: number; body: Json }> {
  const input = (body && typeof body === "object" ? body : {}) as Json & SlotsInput & BookInput & { action?: string; token?: string; slug?: string }
  // update78 · lien public /reserver/:token — pas de session
  if (input.action === "public_slots" || input.action === "public_book") {
    try { return await handlePublicBooking({ ...input, action: input.action === "public_book" ? "public_book" : "public_slots" }) } catch {
      return { status: 503, body: { error: "Réservation indisponible pour le moment." } }
    }
  }
  // update56 : le relais téléphonique (voice-bridge) agit pour l'artisan appelé, authentifié par BRIDGE_SECRET.
  const auth = bridgeId ? { user: { id: bridgeId }, db: adminClient() } : await verifyUser(authorization)
  if ("error" in auth && auth.error) return auth.error
  const { user, db } = auth as { user: { id: string }; db: SupabaseClient }

  try {
    const cfg = await resolveCalConfig(user.id)
    if (!cfg) {
      if (input.action === "slots") return { status: 200, body: await internalSlots(db, user.id, input) }
      if (input.action === "book") {
        const result = await internalBook(db, user.id, { ...input, source: "reception" } as BookInput)
        return { status: result.ok ? 200 : result.reason === "error" ? 502 : 409, body: result }
      }
      return { status: 400, body: { error: "Action inconnue." } }
    }
    // update60 : 409 seulement si le créneau est vraiment pris ou invalide ; une panne Cal.com renvoie 502.
    if (input.action === "slots") {
      const result = await providerGetSlots(cfg, input)
      return { status: result.ok ? 200 : 502, body: result }
    }
    if (input.action === "book") {
      let result = await providerBook(cfg, input)
      // Idempotence (relais téléphonique) : Cal.com refuse un créneau déjà réservé par la première tentative du même client.
      if (!result.ok && bridgeId && "reason" in result && result.reason === "taken") {
        const parsed = parseBookStart(input as BookInput)
        if (!("error" in parsed)) {
          const existing = await findSameClientBooking(db, user.id, input as BookInput, parsed.start)
          if (existing) result = { ...idempotentOk(existing, (input.client || "Client").trim()), provider: "calcom" } as unknown as typeof result
        }
      }
      if (result.ok && "start" in result && result.start) {
        try {
          await persistAppointment(db, user.id, { ...input, source: "calcom" } as BookInput, new Date(String(result.start)), new Date(String(result.end || result.start)), "calcom")
        } catch { /* l'agenda Cal.com reste la source, le miroir Akno est facultatif */ }
      }
      return { status: result.ok ? 200 : "reason" in result && result.reason === "error" ? 502 : 409, body: result }
    }
    return { status: 400, body: { error: "Action inconnue." } }
  } catch (e) {
    return { status: 502, body: { ok: false, reason: "error", error: e instanceof Error ? e.message : "Erreur agenda." } }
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
  const { status, body: payload } = await handleBooking(auth, body, bridgeArtisan(req.headers))
  res.status(status).json(payload)
}
