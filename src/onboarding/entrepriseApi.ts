export type EntrepriseLookup = {
  nom: string;
  adresse: string;
  cpVille: string;
  forme: string;
  ape: string;
};

type ApiResult = {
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

const NATURE_LABELS: Record<string, string> = {
  "1000": "Entrepreneur individuel",
  "5499": "SAS, société par actions simplifiée",
  "5710": "SASU",
  "5720": "SARL",
  "6540": "SCI",
};

function natureLabel(code: string | undefined): string {
  if (!code) return "";
  return NATURE_LABELS[code] ?? `Forme ${code}`;
}

function parseResult(row: ApiResult): EntrepriseLookup {
  const siege = row.siege;
  const cp = siege?.code_postal?.trim() ?? "";
  const ville = siege?.libelle_commune?.trim() ?? "";
  const cpVille = [cp, ville].filter(Boolean).join(" ");
  return {
    nom: (row.nom_complet ?? row.nom_raison_sociale ?? "").trim(),
    adresse: (siege?.adresse ?? "").trim(),
    cpVille,
    forme: natureLabel(row.nature_juridique),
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
  const first = data.results?.[0];
  if (!first) return null;
  const parsed = parseResult(first);
  if (!parsed.nom && !parsed.adresse) return null;
  return parsed;
}