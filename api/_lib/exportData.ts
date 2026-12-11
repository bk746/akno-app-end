/* AD-51 · Export RGPD (droit d'accès / portabilité, art. 15 et 20) : toutes les données du compte en JSON.
   Lu avec le jeton de l'artisan (RLS) : impossible d'exporter les données d'un autre compte.
   Les secrets (clés API, jetons de liens publics, abonnements push) ne sont jamais exportés. */
import type { SupabaseClient } from "@supabase/supabase-js"

export const EXPORT_TABLES = [
  "client_fiches", "leads", "calls", "appointments", "devis", "devis_modeles", "factures", "facture_relances", "relances",
  "prestations", "chantiers", "chantier_checklist", "chantier_journal", "chantier_photos", "chantier_pointages", "chantier_employes",
  "employes", "documents_conformite", "signature_events", "sms_log", "subscriptions", "usage_counters", "rapports_mensuels",
  "artisan_phone_numbers",
] as const

/** Colonnes retirées de l'export : jetons d'accès et identifiants techniques sensibles. */
export const SECRET_COLUMNS: Record<string, string[]> = {
  artisans: ["lead_key", "dossier_token", "booking_token", "retell_agent_id"],
  devis: ["token"],
  factures: ["token"],
  employes: ["invite_token"],
}
const MAX_ROWS = 5000

function strip(table: string, rows: Record<string, unknown>[]) {
  const cols = SECRET_COLUMNS[table]
  if (!cols) return rows
  return rows.map(r => { const o = { ...r }; for (const c of cols) delete o[c]; return o })
}

export async function exportAccountData(sb: SupabaseClient, user: { id: string; email?: string | null; created_at?: string | null }) {
  const out: Record<string, unknown> = {
    format: "akno-export-v1",
    exporte_le: new Date().toISOString(),
    compte: { id: user.id, email: user.email || null, cree_le: user.created_at || null },
  }
  const errors: string[] = []
  const { data: artisan, error: aErr } = await sb.from("artisans").select("*").eq("id", user.id).maybeSingle()
  if (aErr) errors.push("artisans")
  out.entreprise = artisan ? strip("artisans", [artisan as Record<string, unknown>])[0] : null
  const tables: Record<string, unknown[]> = {}
  for (const t of EXPORT_TABLES) {
    const { data, error } = await sb.from(t).select("*").eq("artisan_id", user.id).limit(MAX_ROWS)
    if (error) { errors.push(t); continue }
    tables[t] = strip(t, (data || []) as Record<string, unknown>[])
  }
  out.donnees = tables
  if (errors.length) out.tables_non_exportees = errors
  return out
}
