/* Suivi des SMS · /api/twilio?event=sms-status doit toujours répondre 204 à Twilio (alertes 11200).
   Aucun SMS réel : Supabase est simulé en local. */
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
    res.setHeader("Content-Range", "0-0/1")
    res.statusCode = 200
    res.end("[]")
  })
})
await new Promise<void>(r => sbServer.listen(0, "127.0.0.1", () => r()))
const port = (sbServer.address() as AddressInfo).port

const APP = "https://akno-app-end.vercel.app"
process.env.VITE_SUPABASE_URL = "http://127.0.0.1:" + port
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role"
process.env.TWILIO_AUTH_TOKEN = "fake-token"
process.env.APP_URL = APP

const { POST } = await import("../api/twilio")

const sign = (url: string, params: Record<string, string>) =>
  createHmac("sha1", "fake-token").update(url + Object.keys(params).sort().map(k => k + params[k]).join("")).digest("base64")
async function post(path: string, params: Record<string, string>, signed = true) {
  const url = APP + path
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" }
  if (signed) headers["x-twilio-signature"] = sign(url, params)
  return POST(new Request(url, { method: "POST", headers, body: new URLSearchParams(params).toString() }))
}

let res = await post("/api/twilio?event=sms-status", { MessageSid: "SMtest1", MessageStatus: "delivered" })
check("sms-status · livré : 204 (plus de 500)", res.status === 204)
check("sms-status · statut écrit dans sms_log", seen.some(s => s.startsWith("PATCH /rest/v1/sms_log") && s.includes('"status":"delivered"')))

res = await post("/api/twilio?event=sms-status", { MessageSid: "SMtest2", MessageStatus: "undelivered", ErrorCode: "30007" })
check("sms-status · échec de livraison : 204", res.status === 204)

res = await post("/api/twilio?event=sms-status", { MessageStatus: "sent" })
check("sms-status · sans MessageSid : 204", res.status === 204)

// Panne base (service_role absent) : erreur signalée, Twilio reçoit quand même 204.
delete process.env.SUPABASE_SERVICE_ROLE_KEY
res = await post("/api/twilio?event=sms-status", { MessageSid: "SMtest3", MessageStatus: "delivered" })
check("sms-status · erreur interne : toujours 204", res.status === 204)
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role"

res = await post("/api/twilio?event=sms-status", { MessageSid: "SMtest4", MessageStatus: "delivered" }, false)
check("sms-status · signature absente : 403 (inchangé)", res.status === 403)

res = await post("/api/twilio?event=sms-in", { From: "+33600000000", To: "+33973057824", Body: "bonjour" })
check("sms-in · réponse TwiML inchangée (200)", res.status === 200)

sbServer.close()
console.log("\n" + ok + " OK, " + ko + " KO")
process.exit(ko ? 1 : 0)
