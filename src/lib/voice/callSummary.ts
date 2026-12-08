/** Résumé affiché quand la transcription ne contient que la voix d'Akno. */
export const SILENT_CLIENT_CALL_SUMMARY =
  "Appel court, le client n'a rien dit. Rappelez-le.";

export function normalizeSummaryText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Transcription bridge : lignes « Akno: » / « Client: ». */
export function transcriptHasOnlyAssistantSpeech(
  transcript: string | null | undefined,
): boolean {
  const raw = (transcript ?? "").trim();
  if (!raw) return false;
  const lines = raw.split(/\n/).map((line) => line.trim()).filter(Boolean);
  let sawAssistant = false;
  for (const line of lines) {
    if (/^Akno:\s*/i.test(line)) {
      if (line.replace(/^Akno:\s*/i, "").trim()) sawAssistant = true;
      continue;
    }
    if (/^Client:\s*/i.test(line)) {
      if (line.replace(/^Client:\s*/i, "").trim().length > 0) return false;
      continue;
    }
  }
  return sawAssistant;
}

export function textMatchesAccueil(text: string, accueil: string): boolean {
  const a = normalizeSummaryText(accueil);
  const r = normalizeSummaryText(text);
  if (!a || !r) return false;
  if (r === a) return true;
  if (a.length >= 16 && r.includes(a)) return true;
  if (r.length >= 16 && a.includes(r)) return true;
  return false;
}

export function isSilentClientCall(opts: {
  transcript?: string | null;
  resume?: string | null;
  motif?: string | null;
  accueil?: string | null;
}): boolean {
  if (transcriptHasOnlyAssistantSpeech(opts.transcript)) return true;
  const accueil = (opts.accueil ?? "").trim();
  if (!accueil) return false;
  if (textMatchesAccueil(opts.resume ?? "", accueil)) return true;
  if (textMatchesAccueil(opts.motif ?? "", accueil)) return true;
  return false;
}

export function displayCallSummary(opts: {
  transcript?: string | null;
  resume?: string | null;
  motif?: string | null;
  besoinDetail?: string | null;
  accueil?: string | null;
}): string {
  if (isSilentClientCall(opts)) return SILENT_CLIENT_CALL_SUMMARY;
  const resume = (opts.resume ?? "").trim();
  const besoinDetail = (opts.besoinDetail ?? "").trim();
  const motif = (opts.motif ?? "").trim();
  if (resume) return resume;
  if (besoinDetail) return besoinDetail;
  if (motif && motif.toLowerCase() !== "autre") return motif;
  return "Sans objet";
}