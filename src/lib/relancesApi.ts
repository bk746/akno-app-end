import { supabase } from "./supabase"

export type RelanceApiRes = { ok: boolean; error?: string }

export async function postManualRelance(body: {
  devis_id?: string
  facture_id?: string
}): Promise<RelanceApiRes> {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) return { ok: false, error: "Non authentifié." }
  try {
    const res = await fetch("/api/relances", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "manual", ...body }),
    })
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
    const error =
      typeof payload.error === "string"
        ? payload.error
        : res.ok
          ? undefined
          : "Relance impossible."
    return { ok: res.ok && payload.ok !== false, error }
  } catch {
    return { ok: false, error: "Connexion impossible. Vérifiez votre réseau." }
  }
}