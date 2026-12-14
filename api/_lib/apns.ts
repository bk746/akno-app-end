/* AD-104 · Notifications natives iOS (APNs) : HTTP/2 + JWT ES256 avec les modules Node, aucune dépendance en plus.
   Variables Vercel : APNS_KEY_ID, APNS_TEAM_ID, APNS_KEY (contenu du .p8, « \n » littéraux acceptés),
   APNS_BUNDLE_ID (défaut com.akno.app), APNS_ENV (« sandbox » ou « production », défaut production).
   Sans ces variables, tout est ignoré en silence (les notifications web continuent normalement). */
import { connect, type ClientHttp2Session } from "node:http2"
import { createPrivateKey, sign, type KeyObject } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { env } from "./mail.js"

export type ApnsEnv = "sandbox" | "production"
export type ApnsToken = { token: string; env: ApnsEnv }
export type ApnsMessage = { title: string; body: string; url: string; tag?: string; badge?: number }

const HOSTS: Record<ApnsEnv, string> = {
  production: "api.push.apple.com",
  sandbox: "api.sandbox.push.apple.com",
}
const JWT_TTL_MS = 50 * 60 * 1000
const REQUEST_TIMEOUT_MS = 8000

type ApnsConfig = { keyId: string; teamId: string; key: string; bundleId: string; defaultEnv: ApnsEnv }

function config(): ApnsConfig | null {
  const keyId = (env("APNS_KEY_ID") || "").trim()
  const teamId = (env("APNS_TEAM_ID") || "").trim()
  let key = (env("APNS_KEY") || "").trim().replace(/^["']|["']$/g, "").replace(/\\n/g, "\n").trim()
  if (!keyId || !teamId || !key) return null
  // Corps seul collé sans les lignes -----BEGIN/END----- : on les ajoute.
  if (!/-----BEGIN/.test(key)) key = `-----BEGIN PRIVATE KEY-----\n${key.replace(/\s+/g, "").replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----`
  const bundleId = (env("APNS_BUNDLE_ID") || "com.akno.app").trim() || "com.akno.app"
  const defaultEnv: ApnsEnv = (env("APNS_ENV") || "").trim().toLowerCase() === "sandbox" ? "sandbox" : "production"
  return { keyId, teamId, key, bundleId, defaultEnv }
}

export function apnsConfigured(): boolean {
  return config() !== null
}

export function apnsDefaultEnv(): ApnsEnv {
  return config()?.defaultEnv ?? (((env("APNS_ENV") || "").trim().toLowerCase() === "sandbox") ? "sandbox" : "production")
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url")

let cachedJwt: { value: string; at: number; id: string } | null = null
let cachedKey: { pem: string; key: KeyObject } | null = null

function providerToken(cfg: ApnsConfig, force = false): string {
  const id = `${cfg.keyId}:${cfg.teamId}`
  if (!force && cachedJwt && cachedJwt.id === id && Date.now() - cachedJwt.at < JWT_TTL_MS) return cachedJwt.value
  if (!cachedKey || cachedKey.pem !== cfg.key) cachedKey = { pem: cfg.key, key: createPrivateKey(cfg.key) }
  const header = b64url(JSON.stringify({ alg: "ES256", kid: cfg.keyId }))
  const claims = b64url(JSON.stringify({ iss: cfg.teamId, iat: Math.floor(Date.now() / 1000) }))
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key: cachedKey.key, dsaEncoding: "ieee-p1363" })
  const value = `${header}.${claims}.${b64url(signature)}`
  cachedJwt = { value, at: Date.now(), id }
  return value
}

type ApnsReply = { status: number; reason: string }

function post(session: ClientHttp2Session, headers: Record<string, string>, path: string, body: string): Promise<ApnsReply> {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (fn: () => void) => { if (!settled) { settled = true; fn() } }
    let req: ReturnType<ClientHttp2Session["request"]>
    try { req = session.request({ ":method": "POST", ":path": path, ...headers }) }
    catch (e) { reject(e); return }
    let status = 0
    let raw = ""
    req.setEncoding("utf8")
    req.setTimeout(REQUEST_TIMEOUT_MS, () => { req.close(); done(() => reject(new Error("APNs : délai dépassé."))) })
    req.on("response", (h) => { status = Number(h[":status"]) || 0 })
    req.on("data", (c) => { raw += c })
    req.on("error", (e) => done(() => reject(e)))
    req.on("end", () => {
      let reason = ""
      try { reason = String((JSON.parse(raw) as { reason?: string }).reason || "") } catch { /* corps vide (200) */ }
      done(() => resolve({ status, reason }))
    })
    req.end(body)
  })
}

/** Envoie la notification aux appareils iOS donnés. Renvoie le nombre d'envois réussis ; ne lève jamais d'exception. */
export async function sendApns(sb: SupabaseClient, rows: ApnsToken[], message: ApnsMessage): Promise<{ sent: number; error: string }> {
  const cfg = config()
  if (!cfg || !rows.length) return { sent: 0, error: "" }
  const payload = JSON.stringify({
    aps: {
      alert: { title: message.title, body: message.body },
      sound: "default",
      ...(typeof message.badge === "number" ? { badge: message.badge } : {}),
      "thread-id": message.tag || "akno",
    },
    // Même donnée que la notification web : l'app s'en sert pour ouvrir le bon RDV / chantier au toucher.
    url: message.url,
  })
  const sessions: Partial<Record<ApnsEnv, ClientHttp2Session>> = {}
  const session = (e: ApnsEnv): ClientHttp2Session => {
    const existing = sessions[e]
    if (existing && !existing.closed && !existing.destroyed) return existing
    const s = connect(`https://${HOSTS[e]}`)
    s.on("error", () => { /* remonté par chaque requête */ })
    s.setTimeout(REQUEST_TIMEOUT_MS * 2, () => s.destroy())
    sessions[e] = s
    return s
  }
  const collapse: Record<string, string> = message.tag && Buffer.byteLength(message.tag) <= 64 ? { "apns-collapse-id": message.tag } : {}

  const attempt = async (token: string, e: ApnsEnv, forceJwt = false): Promise<ApnsReply> => {
    const headers: Record<string, string> = {
      authorization: `bearer ${providerToken(cfg, forceJwt)}`,
      "apns-topic": cfg.bundleId,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "apns-expiration": String(Math.floor(Date.now() / 1000) + 86_400),
      ...collapse,
    }
    return post(session(e), headers, `/3/device/${token}`, payload)
  }

  let sent = 0
  let lastError = ""
  try {
    await Promise.all(rows.map(async (row) => {
      try {
        let usedEnv = row.env
        let r = await attempt(row.token, usedEnv)
        if (r.status === 403 && /ExpiredProviderToken|InvalidProviderToken/.test(r.reason) ) r = await attempt(row.token, usedEnv, true)
        if (r.status === 400 && r.reason === "BadDeviceToken") {
          // Jeton d'un autre environnement (Xcode = sandbox, TestFlight / App Store = production) : on essaie l'autre serveur.
          const other: ApnsEnv = usedEnv === "sandbox" ? "production" : "sandbox"
          const r2 = await attempt(row.token, other)
          if (r2.status === 200) {
            usedEnv = other
            await sb.from("device_tokens").update({ env: other, updated_at: new Date().toISOString() }).eq("token", row.token)
          }
          r = r2
        }
        if (r.status === 200) { sent++; return }
        console.error("[apns] envoi refusé", { env: usedEnv, status: r.status, reason: r.reason, token: row.token.slice(0, 8) })
        if (r.status === 410 || r.reason === "Unregistered" || r.reason === "BadDeviceToken" || r.reason === "DeviceTokenNotForTopic") {
          await sb.from("device_tokens").delete().eq("token", row.token)
          lastError = "Appareil iOS désinscrit. Rouvre l'app Akno pour réactiver les notifications."
        } else if (r.status === 403) {
          lastError = "Envoi refusé par Apple (clé APNs, Team ID ou Key ID invalide)."
        } else {
          lastError = `Échec d'envoi iOS${r.status ? ` (${r.status}${r.reason ? ` ${r.reason}` : ""})` : ""}.`
        }
      } catch (e) {
        console.error("[apns] erreur d'envoi", e instanceof Error ? e.message.slice(0, 160) : e)
        lastError = "Échec d'envoi iOS."
      }
    }))
  } finally {
    for (const s of Object.values(sessions)) { try { s?.close() } catch { /* déjà fermé */ } }
  }
  return { sent, error: lastError }
}

/** Jetons iOS de l'artisan (liste vide si la table n'existe pas encore : la migration n'est pas appliquée). */
export async function loadApnsTokens(sb: SupabaseClient, userId: string): Promise<ApnsToken[]> {
  if (!apnsConfigured()) return []
  const { data, error } = await sb.from("device_tokens").select("token, env").eq("user_id", userId).eq("platform", "ios")
  if (error) { console.error("[apns] lecture des jetons impossible", error.message); return [] }
  return (data || []).map((r) => ({ token: String((r as { token: string }).token), env: (r as { env?: string }).env === "sandbox" ? "sandbox" as const : "production" as const }))
}

const TOKEN_RE = /^[0-9a-f]{64,200}$/

/** Enregistre le jeton de l'iPhone pour le compte connecté (un jeton déjà utilisé par un autre compte est réattribué). */
export async function saveDeviceToken(sb: SupabaseClient, userId: string, input: { token?: unknown; platform?: unknown }) {
  const token = String(input.token || "").trim().toLowerCase()
  if (String(input.platform || "ios") !== "ios" || !TOKEN_RE.test(token)) return { ok: false as const, error: "Jeton de notification invalide." }
  const now = new Date().toISOString()
  const { data: existing, error: readErr } = await sb.from("device_tokens").select("id").eq("token", token).maybeSingle()
  if (readErr) return { ok: false as const, error: readErr.message }
  const { error } = existing
    ? await sb.from("device_tokens").update({ user_id: userId, updated_at: now }).eq("token", token)
    : await sb.from("device_tokens").insert({ user_id: userId, token, platform: "ios", env: apnsDefaultEnv(), updated_at: now })
  return error ? { ok: false as const, error: error.message } : { ok: true as const }
}

/** Désinscrit l'iPhone du compte (déconnexion). */
export async function deleteDeviceToken(sb: SupabaseClient, userId: string, token: string) {
  const t = String(token || "").trim().toLowerCase()
  if (!t) return { ok: true as const }
  const { error } = await sb.from("device_tokens").delete().eq("token", t).eq("user_id", userId)
  return error ? { ok: false as const, error: error.message } : { ok: true as const }
}
