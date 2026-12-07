import { api } from "../../lib/accountApi";
import { supabase } from "../../lib/supabase";
import {
  loadEntrepriseSettingsFromArtisans,
  readFacturationSettingsFromStorage,
} from "../../store/facturationSettings";
import { refreshContactRowsFromSupabase } from "../../store/devis";

export type PremiersPasStepId =
  | "entreprise"
  | "receptionniste"
  | "client"
  | "devisCree"
  | "devisEnvoye";

export type PremiersPasFlags = Record<PremiersPasStepId, boolean>;

export const PREMIERS_PAS_ORDER: PremiersPasStepId[] = [
  "entreprise",
  "receptionniste",
  "client",
  "devisCree",
  "devisEnvoye",
];

export function premiersPasHiddenKey(userId: string) {
  return `akno_premiers_pas_hidden_${userId}`;
}

export function premiersPasCompleteKey(userId: string) {
  return `akno_premiers_pas_complete_${userId}`;
}

function digitsSiret(raw: string) {
  return raw.replace(/\D/g, "");
}

function entrepriseComplete(siret: string, adresse: string) {
  return digitsSiret(siret).length >= 9 && adresse.trim().length > 3;
}

export async function fetchPremiersPasFlags(
  userId: string,
): Promise<PremiersPasFlags> {
  const local = readFacturationSettingsFromStorage().entreprise;
  let entrepriseOk = entrepriseComplete(local.siret, local.adresse);
  const remote = await loadEntrepriseSettingsFromArtisans();
  if (remote) {
    entrepriseOk = entrepriseComplete(remote.siret, remote.adresse);
  }

  const account = await api("/api/account", { action: "status" });
  const integrations = account.integrations as
    | { twilio_number?: string }
    | undefined;
  const receptionOk = !!String(integrations?.twilio_number || "").trim();

  const contacts = await refreshContactRowsFromSupabase();
  const clientOk = contacts.length > 0;

  const { data: devisRows } = await supabase
    .from("devis")
    .select("statut")
    .eq("artisan_id", userId);
  const rows = devisRows ?? [];
  const devisCree = rows.length > 0;
  const devisEnvoye = rows.some(
    (r) => String((r as { statut?: string }).statut || "").toLowerCase() !== "brouillon",
  );

  return {
    entreprise: entrepriseOk,
    receptionniste: receptionOk,
    client: clientOk,
    devisCree,
    devisEnvoye,
  };
}