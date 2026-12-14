/* AD-105 · Météo des chantiers (Apple WeatherKit REST). JWT ES256 signé avec les modules Node, comme apns.ts.
   Variables Vercel : WEATHERKIT_KEY_ID, WEATHERKIT_KEY (contenu du .p8, « \n » littéraux acceptés),
   WEATHERKIT_SERVICE_ID (défaut com.akno.app), WEATHERKIT_TEAM_ID (repli : APNS_TEAM_ID).
   Sans ces variables, ou si Apple ne répond pas : { available: false } et l'app n'affiche rien. */
import { createPrivateKey, sign, type KeyObject } from "node:crypto"
import { env } from "./mail.js"

const API = "https://weatherkit.apple.com"
const JWT_TTL_MS = 50 * 60 * 1000
const CACHE_MS = 30 * 60 * 1000
const ATTRIBUTION_CACHE_MS = 24 * 60 * 60 * 1000
const REQUEST_TIMEOUT_MS = 6000
const MAX_POINTS = 12
export const WEATHER_LEGAL_URL = "https://developer.apple.com/weatherkit/data-source-attribution/"

type Cfg = { keyId: string; teamId: string; serviceId: string; key: string }

function normalizePem(raw: string): string {
  const flat = raw.trim().replace(/^["']|["']$/g, "").replace(/\\n/g, "\n").trim()
  const m = /-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/.exec(flat)
  const label = m ? m[1] : "PRIVATE KEY"
  // Corps seul, sans espaces ni retours : tolère une clé collée sur une ligne ou avec des espaces à la place des retours.
  const body = (m ? m[2] : flat).replace(/\s+/g, "")
  return "-----BEGIN " + label + "-----\n" + body.replace(/(.{64})/g, "$1\n") + "\n-----END " + label + "-----"
}

let configErrorLogged = ""

function config(): Cfg | null {
  const keyId = (env("WEATHERKIT_KEY_ID") || "").trim()
  const teamId = (env("WEATHERKIT_TEAM_ID") || env("APNS_TEAM_ID") || "").trim()
  const serviceId = (env("WEATHERKIT_SERVICE_ID") || "com.akno.app").trim() || "com.akno.app"
  const rawKey = env("WEATHERKIT_KEY") || ""
  if (!keyId || !teamId || !rawKey.trim()) {
    const missing = [!keyId && "WEATHERKIT_KEY_ID", !teamId && "WEATHERKIT_TEAM_ID/APNS_TEAM_ID", !rawKey.trim() && "WEATHERKIT_KEY"].filter(Boolean).join(", ")
    if (configErrorLogged !== missing) {
      configErrorLogged = missing
      console.error("[weather] configuration incomplète, variables manquantes :", missing)
    }
    return null
  }
  return { keyId, teamId, serviceId, key: normalizePem(rawKey) }
}

export function weatherConfigured(): boolean {
  return config() !== null
}

function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")
}

let cachedJwt: { value: string; at: number; id: string } | null = null
let cachedKey: { pem: string; key: KeyObject } | null = null

function token(cfg: Cfg): string {
  const id = cfg.keyId + ":" + cfg.teamId + ":" + cfg.serviceId
  if (cachedJwt && cachedJwt.id === id && Date.now() - cachedJwt.at < JWT_TTL_MS) return cachedJwt.value
  if (!cachedKey || cachedKey.pem !== cfg.key) cachedKey = { pem: cfg.key, key: createPrivateKey(cfg.key) }
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: "ES256", kid: cfg.keyId, id: cfg.teamId + "." + cfg.serviceId }))
  const claims = b64url(JSON.stringify({ iss: cfg.teamId, iat: now, exp: now + 3600, sub: cfg.serviceId }))
  const sig = sign("sha256", Buffer.from(head + "." + claims), { key: cachedKey.key, dsaEncoding: "ieee-p1363" })
  const value = head + "." + claims + "." + b64url(sig)
  cachedJwt = { value, at: Date.now(), id }
  return value
}

export type WeatherHour = { at: string; t: number; code: string; pop: number; day: boolean }
export type WeatherDay = { at: string; code: string; max: number; min: number; pop: number; gust: number; snow: number }
export type WeatherPayload = {
  current: { t: number; feels: number; code: string; wind: number; gust: number; day: boolean }
  hours: WeatherHour[]
  days: WeatherDay[]
  asOf: string
}
export type WeatherAttribution = { logoLight: string; logoDark: string; name: string; url: string }

let lastFailure = ""
const cache = new Map<string, { at: number; data: WeatherPayload | null }>()
let attributionCache: { at: number; data: WeatherAttribution } | null = null

const FALLBACK_ATTRIBUTION: WeatherAttribution = {
  logoLight: API + "/assets/branding/fr/Apple_Weather_blk_fr-FR_3X_090122.png",
  logoDark: API + "/assets/branding/fr/Apple_Weather_wht_fr-FR_3X_090122.png",
  name: "Apple Météo",
  url: WEATHER_LEGAL_URL,
}

async function fetchJson(url: string, headers: Record<string, string>, track = true): Promise<unknown | null> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS)
  try {
    const r = await fetch(url, { headers, signal: ctrl.signal })
    if (!r.ok) {
      let body = ""
      try {
        body = (await r.text()).slice(0, 400)
      } catch {
        /* ignore */
      }
      console.error("[weather] apple_status=" + r.status + " body=" + body + " path=" + url.replace(API, "").split("?")[0])
      let why = ""
      try {
        why = String((JSON.parse(body) as { reason?: unknown }).reason || "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 40)
      } catch {
        /* corps non JSON : ignoré */
      }
      if (track) lastFailure = "apple_" + r.status + (why ? ":" + why : "")
      return null
    }
    return await r.json()
  } catch (e) {
    console.error("[weather] échec de la requête vers Apple :", e instanceof Error ? e.message : String(e))
    if (track) lastFailure = "network"
    return null
  } finally {
    clearTimeout(t)
  }
}

const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d)
const str = (v: unknown): string => (typeof v === "string" ? v : "")
type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {})
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : [])

function normalize(raw: unknown): WeatherPayload | null {
  const root = obj(raw)
  const cw = obj(root.currentWeather)
  if (!cw.conditionCode) return null
  const now = Date.now()
  const hours = arr(obj(root.forecastHourly).hours)
    .filter((h) => Date.parse(str(h.forecastStart)) >= now - 60 * 60 * 1000)
    .slice(0, 12)
    .map((h) => ({
      at: str(h.forecastStart),
      t: Math.round(num(h.temperature)),
      code: str(h.conditionCode),
      pop: num(h.precipitationChance),
      day: h.daylight !== false,
    }))
  const days = arr(obj(root.forecastDaily).days)
    .slice(0, 10)
    .map((d) => ({
      at: str(d.forecastStart),
      code: str(d.conditionCode),
      max: Math.round(num(d.temperatureMax)),
      min: Math.round(num(d.temperatureMin)),
      pop: num(d.precipitationChance),
      gust: Math.round(num(d.windGustSpeedMax, num(d.windSpeedMax))),
      snow: num(d.snowfallAmount),
    }))
  return {
    current: {
      t: Math.round(num(cw.temperature)),
      feels: Math.round(num(cw.temperatureApparent, num(cw.temperature))),
      code: str(cw.conditionCode),
      wind: Math.round(num(cw.windSpeed)),
      gust: Math.round(num(cw.windGust, num(cw.windSpeed))),
      day: cw.daylight !== false,
    },
    hours,
    days,
    asOf: str(cw.asOf) || new Date().toISOString(),
  }
}

async function weatherFor(cfg: Cfg, lat: number, lng: number): Promise<WeatherPayload | null> {
  const key = lat.toFixed(2) + "," + lng.toFixed(2)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data
  const url = API + "/api/v1/weather/fr/" + lat.toFixed(4) + "/" + lng.toFixed(4) +
    "?dataSets=currentWeather,forecastDaily,forecastHourly&timezone=Europe/Paris"
  let jwt: string
  try {
    jwt = token(cfg)
  } catch (e) {
    console.error("[weather] key_error=impossible de signer le jeton WeatherKit (clé .p8 illisible ?) :", e instanceof Error ? e.message : String(e))
    lastFailure = "key"
    return null
  }
  const raw = await fetchJson(url, { Authorization: "Bearer " + jwt })
  const data = raw ? normalize(raw) : null
  if (raw && !data) {
    console.error("[weather] réponse Apple sans météo actuelle :", JSON.stringify(raw).slice(0, 300))
    lastFailure = "empty"
  }
  // Un échec est mémorisé 5 min seulement (pas 30) pour réessayer vite.
  cache.set(key, { at: data ? Date.now() : Date.now() - CACHE_MS + 5 * 60 * 1000, data })
  if (cache.size > 500) cache.delete(cache.keys().next().value as string)
  return data
}

async function attribution(): Promise<WeatherAttribution> {
  if (attributionCache && Date.now() - attributionCache.at < ATTRIBUTION_CACHE_MS) return attributionCache.data
  const raw = obj(await fetchJson(API + "/attribution/fr-FR", {}, false))
  const light = str(raw["logoLight@3x"]) || str(raw["logoLight@2x"])
  const dark = str(raw["logoDark@3x"]) || str(raw["logoDark@2x"])
  const data: WeatherAttribution = light
    ? {
        logoLight: light.startsWith("http") ? light : API + light,
        logoDark: dark ? (dark.startsWith("http") ? dark : API + dark) : FALLBACK_ATTRIBUTION.logoDark,
        name: str(raw.serviceName) || FALLBACK_ATTRIBUTION.name,
        url: WEATHER_LEGAL_URL,
      }
    : FALLBACK_ATTRIBUTION
  attributionCache = { at: Date.now(), data }
  return data
}

/** Corps de la réponse de l'action « weather » : jamais d'erreur visible, au pire available: false. */
export async function handleWeather(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  lastFailure = ""
  const cfg = config()
  if (!cfg) return { ok: true, available: false, reason: "config" }
  const list = Array.isArray(input.points) ? input.points : [{ lat: input.lat, lng: input.lng }]
  const points = list
    .map((p) => obj(p))
    .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0))
    .slice(0, MAX_POINTS)
  if (points.length === 0) return { ok: true, available: false }
  try {
    const [results, attr] = await Promise.all([
      Promise.all(points.map((p) => weatherFor(cfg, p.lat, p.lng).catch(() => null))),
      attribution().catch(() => FALLBACK_ATTRIBUTION),
    ])
    const out: Record<string, WeatherPayload> = {}
    points.forEach((p, i) => {
      const data = results[i]
      if (data) out[p.lat.toFixed(2) + "," + p.lng.toFixed(2)] = data
    })
    if (Object.keys(out).length === 0) return { ok: true, available: false, reason: lastFailure || "none" }
    return { ok: true, available: true, weather: out, attribution: attr }
  } catch (e) {
    console.error("[weather] erreur inattendue :", e instanceof Error ? e.message : String(e))
    return { ok: true, available: false, reason: "error" }
  }
}
