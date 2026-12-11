import { natureJuridiqueLabel } from "./natureJuridique";

export type EntrepriseLookup = {
  nom: string;
  adresse: string;
  cpVille: string;
  forme: string;
  ape: string;
};

type ApiEtablissement = {
  siret?: string;
  adresse?: string;
  code_postal?: string;
  libelle_commune?: string;
};

type ApiResult = {
  siren?: string;
  matching_etablissements?: ApiEtablissement[];
  nom_complet?: string;
  nom_raison_sociale?: string;
  nature_juridique?: string;
  activite_principale?: string;
  siege?: {
    adresse?: string;
    code_postal?: string;
    libelle_commune?: string;
  };
};

function streetFromSiege(siege: ApiResult["siege"]): string {
  let raw = (siege?.adresse ?? "").trim();
  if (!raw) return "";
  const cp = siege?.code_postal?.trim() ?? "";
  const ville = siege?.libelle_commune?.trim() ?? "";
  if (cp && ville) {
    const suffixes = [
      `${cp} ${ville}`,
      `${cp}${ville}`,
      `${cp} ${ville.toUpperCase()}`,
    ];
    for (const suffix of suffixes) {
      if (raw.endsWith(suffix)) {
        raw = raw.slice(0, -suffix.length).trim();
        break;
      }
    }
  }
  return raw;
}

export function parseResult(row: ApiResult, siretDigits = ""): EntrepriseLookup {
  // AD-52 · adresse de l'établissement du SIRET saisi (pas forcément le siège).
  const etab = (row.matching_etablissements ?? []).find((e) => e.siret === siretDigits);
  const siege = etab ?? row.siege;
  const cp = siege?.code_postal?.trim() ?? "";
  const ville = siege?.libelle_commune?.trim() ?? "";
  const cpVille = [cp, ville].filter(Boolean).join(" ");
  return {
    nom: (row.nom_complet ?? row.nom_raison_sociale ?? "").trim(),
    adresse: streetFromSiege(siege),
    cpVille,
    forme: natureJuridiqueLabel(row.nature_juridique),
    ape: (row.activite_principale ?? "").trim(),
  };
}

export async function fetchEntrepriseBySiret(
  siretDigits: string,
  signal?: AbortSignal,
): Promise<EntrepriseLookup | null> {
  const url = `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(siretDigits)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { results?: ApiResult[] };
  // AD-52 · la recherche est plein texte : on ne garde que l'entreprise dont le SIREN correspond au SIRET saisi.
  const siren = siretDigits.slice(0, 9);
  const first = data.results?.find((r) => !r.siren || r.siren === siren);
  if (!first) return null;
  const parsed = parseResult(first, siretDigits);
  if (!parsed.nom && !parsed.adresse) return null;
  return parsed;
}