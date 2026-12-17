/* update70 · Suppression du compte artisan (App Store 5.1.1(v), Google Play « Account deletion »).
   Appelée par /api/account { action: "delete_account", confirm: "SUPPRIMER" } avec le jeton de l'artisan.
   - Abonnement Stripe résilié immédiatement, client Stripe supprimé (Stripe conserve ses propres factures).
   - Fichiers supprimés : enregistrements d'appels, dossier de conformité, photos d'équipe, logo.
   - Cas 1 (aucune facture émise, aucun devis signé) : suppression complète du compte Auth (cascade sur toutes les tables).
   - Cas 2 (factures émises ou devis signés, à conserver 10 ans : art. L123-22 C. com., preuve de signature) :
     toutes les autres données sont supprimées, le compte Auth est anonymisé et bloqué (connexion impossible).
   Aucune migration SQL nécessaire. Les déclencheurs de protection (factures émises, devis signés) restent actifs.
   AD-51 : photos de chantier (sous-dossiers) et bucket agenda supprimés, numéro Twilio libéré (jamais bloquant :
   en cas d'échec, l'erreur est journalisée et Keryan est prévenu pour le libérer à la main). */
import type { SupabaseClient } from "@supabase/supabase-js"
import { billingEnabled } from "./plans.js"
import { stripe } from "./stripe.js"
import { notifyKeryan, sidForRelease, twilioNumbers, type TwilioNumbers } from "./phoneProvision.js"

export const DELETE_WORD = "SUPPRIMER"
export const BUCKETS = ["recordings", "conformite", "equipe", "logos", "chantiers", "agenda"] as const
export type DeleteDeps = { twilio?: TwilioNumbers | null; notify?: Parameters<typeof notifyKeryan>[1] }
// Ordre important : les tables qui en référencent d'autres sans ON DELETE d'abord.
const TABLES_RETAINED_MODE = [
  "facture_relances", "relances", "appointments", "leads", "client_fiches",
  "chantier_checklist", "chantier_journal", "chantier_photos", "chantier_pointages", "chantier_employes", "chantiers", "employes",
  "devis_modeles", "prestations", "documents_conformite", "push_subscriptions", "sms_log", "usage_counters",
  "rapports_mensuels", "artisan_secrets", "artisan_phone_numbers", "subscriptions",
  "payment_accounts", "phone_provision_locks",
] as const

type Result = { status: number; body: Record<string, unknown> }
type Step = { step: string; ok: boolean; error?: string }

/** Supprime récursivement prefix/… (les photos de chantier sont rangées dans artisan/chantier/photo.jpg). */
async function purgePrefix(admin: SupabaseClient, bucket: string, prefix: string, depth: number): Promise<string | null> {
  for (let round = 0; round < 20; round++) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000 })
    if (error) return /not found|bucket/i.test(error.message || "") && depth === 0 ? null : error.message
    const items = data || []
    const files = items.filter(f => f.name && f.id).map(f => `${prefix}/${f.name}`)
    const dirs = items.filter(f => f.name && !f.id).map(f => `${prefix}/${f.name}`)
    if (depth < 4) for (const d of dirs) { const e = await purgePrefix(admin, bucket, d, depth + 1); if (e) return e }
    if (!files.length) break
    const { error: e2 } = await admin.storage.from(bucket).remove(files)
    if (e2) return e2.message
    if (items.length < 1000) break
  }
  return null
}

async function removeFolder(admin: SupabaseClient, bucket: string, prefix: string, log: Step[]) {
  try {
    const err = await purgePrefix(admin, bucket, prefix, 0)
    log.push(err ? { step: `storage:${bucket}`, ok: false, error: err } : { step: `storage:${bucket}`, ok: true })
  } catch (e) { log.push({ step: `storage:${bucket}`, ok: false, error: String((e as Error)?.message || e) }) }
}

/** Libère les numéros Twilio encore attribués. Ne bloque jamais la suppression. */
async function releaseNumbers(admin: SupabaseClient, userId: string, log: Step[], deps: DeleteDeps) {
  try {
    const { data } = await admin.from("artisan_phone_numbers").select("phone_number, twilio_sid, status").eq("artisan_id", userId)
    const rows = ((data || []) as { phone_number: string; twilio_sid?: string | null; status?: string | null }[]).filter(r => r.status !== "released")
    if (!rows.length) return
    const twilio = deps.twilio === undefined ? twilioNumbers() : deps.twilio
    for (const r of rows) {
      try {
        // Numéro auto · twilio_sid vide (numéro attribué à la main) : on retrouve le SID chez Twilio par le numéro.
        const sid = await sidForRelease(twilio, r)
        if (sid) {
          if (!twilio) throw new Error("Twilio n'est pas configuré pour libérer le numéro.")
          await twilio.release(sid)
        }
        log.push({ step: `twilio:${r.phone_number}`, ok: true })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        log.push({ step: `twilio:${r.phone_number}`, ok: false, error: msg })
        try {
          await notifyKeryan({ artisanId: userId, subject: "Akno : numéro Twilio à libérer à la main (compte supprimé)", html: `<p>Numéro ${r.phone_number} (${r.twilio_sid}).</p><p>${msg}</p>` }, deps.notify)
        } catch { /* jamais bloquant */ }
      }
    }
  } catch (e) { log.push({ step: "twilio", ok: false, error: String((e as Error)?.message || e) }) }
}

async function cancelStripe(admin: SupabaseClient, userId: string, log: Step[]) {
  if (!billingEnabled()) return
  const { data: sub } = await admin.from("subscriptions").select("stripe_customer_id, stripe_subscription_id").eq("artisan_id", userId).maybeSingle()
  const s = sub as { stripe_customer_id?: string | null; stripe_subscription_id?: string | null } | null
  if (s?.stripe_subscription_id) {
    const r = await stripe("DELETE", `/subscriptions/${encodeURIComponent(s.stripe_subscription_id)}`)
    log.push({ step: "stripe:subscription", ok: r.ok || r.status === 404, error: r.ok ? undefined : `HTTP ${r.status}` })
  }
  if (s?.stripe_customer_id) {
    const r = await stripe("DELETE", `/customers/${encodeURIComponent(s.stripe_customer_id)}`)
    log.push({ step: "stripe:customer", ok: r.ok || r.status === 404, error: r.ok ? undefined : `HTTP ${r.status}` })
  }
}

export async function deleteAccount(admin: SupabaseClient, userId: string, input: Record<string, unknown>, deps: DeleteDeps = {}): Promise<Result> {
  if (String(input.confirm || "").trim().toUpperCase() !== DELETE_WORD) return { status: 400, body: { error: `Tape ${DELETE_WORD} pour confirmer.` } }
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return { status: 400, body: { error: "Compte invalide." } }
  const log: Step[] = []

  // 1. Paiement : plus aucun prélèvement
  try { await cancelStripe(admin, userId, log) } catch (e) { log.push({ step: "stripe", ok: false, error: String((e as Error)?.message || e) }) }
  if (log.some(s => s.step.startsWith("stripe") && !s.ok)) return { status: 502, body: { error: "La résiliation de l'abonnement a échoué. Rien n'a été supprimé, réessaie dans un instant.", log } }

  // 2. Numéro de la réceptionniste, puis fichiers
  await releaseNumbers(admin, userId, log, deps)
  for (const b of BUCKETS) await removeFolder(admin, b, userId, log)

  // 3. Pièces à conserver ?
  const [{ count: emitted }, { count: signed }] = await Promise.all([
    admin.from("factures").select("id", { count: "exact", head: true }).eq("artisan_id", userId).not("numero", "is", null),
    admin.from("devis").select("id", { count: "exact", head: true }).eq("artisan_id", userId).not("signe_le", "is", null),
  ])
  const retain = (emitted || 0) > 0 || (signed || 0) > 0

  // Devis non signés d'abord (leur journal de signature part avec eux), puis brouillons de factures
  const del = async (table: string, f: (q: any) => any = q => q) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const { error } = await f(admin.from(table).delete().eq("artisan_id", userId))
    log.push({ step: `db:${table}`, ok: !error, error: error?.message })
    return !error
  }
  await del("devis", q => q.is("signe_le", null))
  await del("factures", q => q.is("numero", null))
  // AD-104 · jetons de notification iOS (supprimés en cascade avec le compte, mais pas en mode « pièces conservées »)
  { const { error } = await admin.from("device_tokens").delete().eq("user_id", userId); log.push({ step: "db:device_tokens", ok: !error, error: error?.message }) }

  if (!retain) {
    const { error } = await admin.auth.admin.deleteUser(userId)
    if (error) return { status: 500, body: { error: "La suppression du compte a échoué. Écris au support.", log: [...log, { step: "auth:delete", ok: false, error: error.message }] } }
    return { status: 200, body: { ok: true, mode: "deleted" } }
  }

  // 4. Conservation légale : on supprime tout le reste, puis on anonymise et bloque le compte
  await admin.from("devis").update({ call_id: null }).eq("artisan_id", userId)
  for (const t of TABLES_RETAINED_MODE) await del(t)
  await del("calls")
  const rnd = crypto.getRandomValues(new Uint8Array(24)).reduce((a, b) => a + b.toString(16).padStart(2, "0"), "")
  const { error } = await admin.auth.admin.updateUserById(userId, {
    email: `supprime+${userId}@akno.invalid`, email_confirm: true, password: rnd,
    ban_duration: "876000h", user_metadata: { deleted: true, deleted_at: new Date().toISOString() },
  })
  if (error) return { status: 500, body: { error: "Tes données ont été supprimées mais le compte n'a pas pu être fermé. Écris au support.", log: [...log, { step: "auth:ban", ok: false, error: error.message }] } }
  return { status: 200, body: { ok: true, mode: "retained", retained: { factures: emitted || 0, devis_signes: signed || 0 } } }
}
