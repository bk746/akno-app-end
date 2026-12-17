/* Fiabilité des appels · callback de statut (toujours 204), repli TwiML après <Connect>, route de secours, voiceFallbackUrl.
   Aucun appel réel : Supabase et Twilio sont simulés en local. */
import http from "node:http"
import { createHmac } from "node:crypto"
import type { AddressInfo } from "node:net"

let ok = 0, ko = 0
const check = (name: string, cond: boolean) => { if (cond) { ok++; console.log("✓", name) } else { ko++; console.log("✘", name) } }

const seen: string[] = []
const sbServer = http.createServer((req, res) => {
  let b = ""; req.on("data", c => b += c); req.on("end", () => {
    seen.push(String(req.method) + " " + String(req.url) + " " + b)
    res.setHeader("Content-Type", "application/json")
    const single = /vnd\.pgrst\.object/.test(String(req.headers.accept || ""))
    let row: Record<string, unknown> | null = null
    const u = String(req.url)
    if (u.includes("artisan_phone_numbers")) row = { artisan_id: "91b410bb-6d3a-4da1-82dc-be08a9ee82c5" }
    else if (u.includes("/calls") && req.method === "GET") row = { id: 82, resume: "Akno: Bonjour, entreprise Test.", motif: "Appel", source: "ia_telephone", telephone_client: "+33600000000", transcript: "Akno: Bonjour, entreprise Test." }
    else if (u.includes("/artisans")) row = { message_accueil: "" }
    if (req.method !== "GET") { res.statusCode = 204; res.end(); return }
    res.end(JSON.stringify(single ? row : row ? [row] : []))
  })
})
await new Promise<void>(r => sbServer.listen(0, "127.0.0.1", () => r()))
const port = (sbServer.address() as AddressInfo).port

const APP = "https://akno-app-end.vercel.app"
process.env.VITE_SUPABASE_URL = "http://127.0.0.1:" + port
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role"
process.env.TWILIO_AUTH_TOKEN = "fake-token"
process.env.TWILIO_ACCOUNT_SID = "ACfake"
process.env.APP_URL = APP

const { POST } = await import("../api/twilio-voice")
const { connectStreamTwiml, technicalFallbackVerbs, fallbackTwiml, STREAM_LOST_TEXT, FALLBACK_TEXT } = await import("../api/_lib/twilioVoice")
const { twilioNumbers } = await import("../api/_lib/phoneProvision")

const sign = (url: string, params: Record<string, string>) =>
  createHmac("sha1", "fake-token").update(url + Object.keys(params).sort().map(k => k + params[k]).join("")).digest("base64")
async function post(path: string, params: Record<string, string>, signed = true) {
  const url = APP + path
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" }
  if (signed) headers["x-twilio-signature"] = sign(url, params)
  return POST(new Request(url, { method: "POST", headers, body: new URLSearchParams(params).toString() }))
}

// 1) Callback de statut : 204 (avant : « Invalid response status code 204 » → 500, alertes 15003) et le travail est fait.
const statusParams = { AccountSid: "ACfake", CallSid: "CAtest0001", CallStatus: "completed", CallDuration: "42", From: "+33600000000", To: "+33973057824", Direction: "inbound" }
let res = await post("/api/twilio-voice?event=status", statusParams)
check("status · fin d'appel : 204 (plus de 500)", res.status === 204)
check("status · durée écrite sur la fiche", seen.some(s => s.startsWith("PATCH /rest/v1/calls") && s.includes('"duration":42')))
check("status · contrôle « client silencieux » exécuté (patchSilentCallAfterEnd)", seen.some(s => s.startsWith("PATCH /rest/v1/calls") && s.includes("le client n'a rien dit")))

// Panne base (service_role absent) : erreur au monitoring, Twilio reçoit quand même 204.
delete process.env.SUPABASE_SERVICE_ROLE_KEY
res = await post("/api/twilio-voice?event=status", { ...statusParams, CallSid: "CAtest0002" })
check("status · erreur interne : toujours 204", res.status === 204)
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role"

res = await post("/api/twilio-voice?event=status", statusParams, false)
check("status · signature absente : 403 (inchangé)", res.status === 403)

// 2) TwiML après <Connect> : joué seulement si le relais ferme le flux.
const tw = connectStreamTwiml("wss://bridge.test/twilio", { artisan_id: "a" }, technicalFallbackVerbs(APP))
const after = tw.split("</Connect>")[1] || ""
check("Connect · message de secours après </Connect> (voix française)", after.startsWith('<Say language="fr-FR" voice="Polly.Lea">') && after.includes("Nous rencontrons un souci technique"))
check("Connect · messagerie puis raccroché", /<Record [^>]*action="https:\/\/akno-app-end\.vercel\.app\/api\/twilio\?event=voicemail"/.test(after) && after.endsWith("<Hangup/></Response>"))
check("Connect · sans « after » : rien d'ajouté (compatibilité)", connectStreamTwiml("wss://x/twilio", {}).endsWith("</Connect></Response>"))
check("textes de secours en vouvoiement", /vous rappelle/.test(STREAM_LOST_TEXT) && /Laissez votre/.test(FALLBACK_TEXT) && !/\b(tu|te|ton|ta)\b/i.test(STREAM_LOST_TEXT + " " + FALLBACK_TEXT))

// Route de secours (voice_fallback_url) : TwiML statique, sans relais ni base.
const n0 = seen.length
res = await post("/api/twilio-voice?event=fallback", { CallSid: "CAfb", From: "+33600000000", To: "+33973057824", ErrorCode: "11200" })
let body = await res.text()
check("fallback · 200 TwiML", res.status === 200 && /text\/xml/.test(res.headers.get("content-type") || ""))
check("fallback · message + messagerie + raccroché, sans relais", body.includes("souci technique") && body.includes("event=voicemail") && body.includes("<Hangup/>") && !body.includes("<Stream"))
check("fallback · aucune lecture en base", seen.length === n0)
res = await post("/api/twilio-voice?event=fallback", { CallSid: "CAfb" }, false)
body = await res.text()
check("fallback · même sans signature valide (panne de config) : TwiML de secours, jamais de silence", res.status === 200 && body === fallbackTwiml(APP))

// 3) Achat de numéro : voiceFallbackUrl transmis à Twilio.
let form = ""
const fakeFetch = (async (_u: string, init?: { body?: string }) => { form = String(init?.body || ""); return new Response(JSON.stringify({ sid: "PNfake", phone_number: "+33900000000" }), { status: 201 }) }) as unknown as typeof fetch
await twilioNumbers(fakeFetch)!.buy({ phoneNumber: "+33900000000", voiceUrl: APP + "/api/twilio-voice", voiceFallbackUrl: APP + "/api/twilio-voice?event=fallback", statusCallback: APP + "/api/twilio-voice?event=status", smsUrl: "x", smsStatusCallback: "y", friendlyName: "Akno test" })
const f = new URLSearchParams(form)
check("achat · VoiceFallbackUrl + méthode POST", f.get("VoiceFallbackUrl") === APP + "/api/twilio-voice?event=fallback" && f.get("VoiceFallbackMethod") === "POST")

sbServer.close()
console.log("\n" + ok + " OK, " + ko + " KO")
process.exit(ko ? 1 : 0)
