import { api } from "./accountApi";

export type DraftDevisFromCallResult =
  | { ok: true; devisId: string; reused: boolean }
  | { ok: false; error: string };

/** Crée (ou réutilise) un brouillon de devis à partir d'un appel réceptionniste. */
export async function draftDevisFromCall(
  callId: string | number,
): Promise<DraftDevisFromCallResult> {
  const numeric =
    typeof callId === "number" ? callId : Number(String(callId).trim());
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return { ok: false, error: "Identifiant d'appel invalide." };
  }
  const res = await api("/api/devis", { action: "draft", call_id: numeric }, 55000);
  if (!res.ok) {
    return {
      ok: false,
      error: res.error || "Impossible de générer le devis pour le moment.",
    };
  }
  const devisId = String(res.devis_id ?? "").trim();
  if (!devisId) {
    return { ok: false, error: "Réponse serveur incomplète." };
  }
  return { ok: true, devisId, reused: res.reused === true };
}