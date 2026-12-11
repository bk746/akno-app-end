import { supabase } from "../../lib/supabase";
import { conditionsAvecAcompte } from "../../lib/devisDoc";
import { readReceptionConfigBlob } from "./agendaSetupSave";

export type FacturationSetupMeta = { done?: boolean };

function objOrEmpty(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function facturationFromRaw(raw: unknown): FacturationSetupMeta | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const facturation = (raw as Record<string, unknown>).facturation;
  if (!facturation || typeof facturation !== "object" || Array.isArray(facturation)) {
    return null;
  }
  return { done: (facturation as Record<string, unknown>).done === true };
}

export async function restoreFacturationOnReceptionConfig(
  meta: FacturationSetupMeta,
): Promise<void> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId || !meta.done) return;
  const prev = await readReceptionConfigBlob();
  await supabase
    .from("artisans")
    // AD-52 · garde devis / factures / mentions déjà réglés dans Réglages → Facturation.
    .update({ reception_config: { ...prev, facturation: { ...objOrEmpty(prev.facturation), ...meta } } })
    .eq("id", userId);
}

function dataUrlToUpload(
  dataUrl: string,
): { bytes: Uint8Array; contentType: string; ext: string } | null {
  const match = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const contentType = match[1]!.toLowerCase();
  const ext = contentType.includes("png")
    ? "png"
    : contentType.includes("webp")
      ? "webp"
      : "jpg";
  try {
    const raw = atob(match[2]!);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    return { bytes, contentType, ext };
  } catch {
    return null;
  }
}

async function uploadLogo(
  userId: string,
  logoDataUrl: string,
): Promise<{ path: string | null; error: string | null }> {
  const parsed = dataUrlToUpload(logoDataUrl);
  if (!parsed) return { path: null, error: "Format de logo invalide." };
  const path = `${userId}/logo.${parsed.ext}`;
  const { error } = await supabase.storage.from("logos").upload(path, parsed.bytes, {
    contentType: parsed.contentType,
    upsert: true,
  });
  if (error) return { path: null, error: error.message };
  return { path, error: null };
}

export const RELANCE_DELAIS_DEFAUT = [3, 7];

/** Entiers ≥ 1, uniques, triés ; [3, 7] si vide. */
export function normalizeRelanceDelais(values: readonly unknown[]): number[] {
  const parsed = values
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1);
  const uniq = [...new Set(parsed)].sort((a, b) => a - b);
  return uniq.length ? uniq : [...RELANCE_DELAIS_DEFAUT];
}

export type FacturationSetupSaveInput = {
  entrepriseNom: string;
  forme: string;
  entrepriseEi: boolean;
  capital: string;
  adresse: string;
  cpVille: string;
  telephone: string;
  email: string;
  siret: string;
  ape: string;
  rcsRm: string;
  tvaNonApplicable: boolean;
  tvaIntra: string;
  tvaSurDebits: boolean;
  assuranceNom: string;
  assuranceNumero: string;
  assuranceZone: string;
  assuranceAdresse: string;
  devisCouleur: string;
  logoDataUrl: string | null;
  /** « Supprimer » sur un logo déjà enregistré : logo_path repasse à null. */
  logoRemoved?: boolean;
  iban: string;
  bic: string;
  delaiPaiementJours: number;
  acomptePct: number;
  devisValiditeJours: number;
  devisConditions: string;
  mediateur: string;
  relancesAuto: boolean;
  relanceDelaisDevis: number[];
};

export async function saveFacturationSetup(
  input: FacturationSetupSaveInput,
): Promise<{ ok: true; logoFailed: boolean } | { ok: false; error: string }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return { ok: false, error: "Non authentifié." };

  const nom = input.entrepriseNom.trim();
  const prev = await readReceptionConfigBlob();
  const reception_config = {
    ...prev,
    // AD-52 · ne pas écraser les sous-clés devis / factures / mentions.
    facturation: { ...objOrEmpty(prev.facturation), done: true },
  };

  const patch: Record<string, unknown> = {
    nom_entreprise: nom,
    entreprise_nom: nom,
    entreprise_forme: input.forme.trim() || null,
    entreprise_ei: input.entrepriseEi,
    entreprise_capital:
      input.entrepriseEi || !input.capital.trim() ? null : input.capital.trim(),
    entreprise_adresse: input.adresse.trim(),
    entreprise_cp_ville: input.cpVille.trim(),
    entreprise_telephone: input.telephone.trim() || null,
    entreprise_email: input.email.trim() || null,
    entreprise_siret: input.siret.replace(/\D/g, ""),
    entreprise_ape: input.ape.trim() || null,
    entreprise_rcs_rm: input.rcsRm.trim() || null,
    tva_non_applicable: input.tvaNonApplicable,
    entreprise_tva: input.tvaNonApplicable
      ? null
      : input.tvaIntra.replace(/\s/g, "").toUpperCase() || null,
    tva_sur_debits: input.tvaSurDebits,
    assurance_nom: input.assuranceNom.trim(),
    assurance_numero: input.assuranceNumero.trim(),
    assurance_zone: input.assuranceZone.trim(),
    assurance_adresse: input.assuranceAdresse.trim(),
    devis_couleur: /^#[0-9a-f]{6}$/i.test(input.devisCouleur)
      ? input.devisCouleur
      : null,
    iban: input.iban.replace(/\s/g, "").toUpperCase() || null,
    bic: input.bic.replace(/\s/g, "").toUpperCase() || null,
    delai_paiement_jours: input.delaiPaiementJours,
    acompte_pct: input.acomptePct,
    devis_validite_jours: input.devisValiditeJours,
    devis_conditions:
      conditionsAvecAcompte(input.devisConditions, input.acomptePct) || null,
    entreprise_mediateur: input.mediateur.trim(),
    relances_auto: input.relancesAuto,
    // Colonne integer[] : uniquement des entiers (les délais des devis).
    relance_delais: normalizeRelanceDelais(input.relanceDelaisDevis),
    reception_config,
  };

  // Le logo est envoyé à part : son échec ne doit pas empêcher d'enregistrer le reste.
  let logoFailed = false;
  if (input.logoDataUrl?.startsWith("data:")) {
    try {
      const logo = await uploadLogo(userId, input.logoDataUrl);
      if (logo.error || !logo.path) {
        logoFailed = true;
        console.error("[facturation-setup] envoi du logo impossible :", logo.error);
      } else {
        patch.logo_path = logo.path;
      }
    } catch (err) {
      logoFailed = true;
      console.error("[facturation-setup] envoi du logo impossible :", err);
    }
  } else if (input.logoRemoved) {
    patch.logo_path = null;
  }

  const { error } = await supabase.from("artisans").update(patch).eq("id", userId);
  if (error) {
    console.error("[facturation-setup] enregistrement impossible :", error);
    return { ok: false, error: error.message || "save_failed" };
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("akno-refresh"));
  }

  return { ok: true, logoFailed };
}

export const FACTURATION_SETUP_SELECT =
  "nom_entreprise, entreprise_nom, entreprise_forme, entreprise_ei, entreprise_capital, entreprise_adresse, entreprise_cp_ville, entreprise_telephone, entreprise_email, entreprise_siret, entreprise_ape, entreprise_rcs_rm, entreprise_tva, tva_non_applicable, tva_sur_debits, assurance_nom, assurance_numero, assurance_zone, assurance_adresse, devis_couleur, logo_path, iban, bic, delai_paiement_jours, acompte_pct, devis_validite_jours, devis_conditions, entreprise_mediateur, relances_auto, relance_delais, reception_config";