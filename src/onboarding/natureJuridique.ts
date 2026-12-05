const NATURE_JURIDIQUE_LABELS: Record<string, string> = {
  "1000": "Entrepreneur individuel",
  "5498": "EURL",
  "5499": "SARL",
  "5710": "SAS",
  "5720": "SASU",
  "5599": "SA",
  "5505": "SA",
  "5202": "SNC",
  "6540": "SCI",
  "9220": "Association",
};

/** Libellé lisible à partir du code INSEE, sinon « Autre ». */
export function natureJuridiqueLabel(code: string | undefined | null): string {
  if (!code) return "";
  const key = code.trim();
  if (!key) return "";
  return NATURE_JURIDIQUE_LABELS[key] ?? "Autre";
}

/** Normalise une saisie (code ou libellé) pour enregistrement. */
export function resolveFormeJuridique(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^\d{4}$/.test(trimmed)) {
    return natureJuridiqueLabel(trimmed);
  }
  return trimmed;
}