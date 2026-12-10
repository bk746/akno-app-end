import { supabase } from "./supabase"

export type RelanceApiRes = { ok: boolean; error?: string }

export async function postManualRelance(body: {
  devis_id?: string
  facture_id?: string
}): Promise<RelanceApiRes> {
  return postRelanceAction("manual", body)
}

/** Arrête les relances automatiques d'un devis ou d'une facture. */
export async function postPauseRelance(body: {
  devis_id?: string
  facture_id?: string
}): Promise<RelanceApiRes> {
  return postRelanceAction("pause", body)
}

async function postRelanceAction(
  action: "manual" | "pause",
  body: { devis_id?: string; facture_id?: string },
): Promise<RelanceApiRes> {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) return { ok: false, error: "Reconnecte-toi pour relancer." }
  try {
    const res = await fetch("/api/relances", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action, ...body }),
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
    return { ok: false, error: "Connexion impossible. Vérifie ton réseau." }
  }
}