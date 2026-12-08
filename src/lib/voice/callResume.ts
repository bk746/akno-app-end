/** Résumé affiché et enregistré quand l'appelant n'a pas parlé. */
export const SILENT_CALL_RESUME = "Appel court, le client n'a rien dit";

const CLIENT_SPEAKER = /^(client|appelant|user|utilisateur)\s*:/i;
const ASSISTANT_SPEAKER =
  /^(akno|assistante|assistant|ia|réceptionniste|receptionniste)\s*:/i;
const SPEAKER = /^[^:\n]{1,40}:/;

function linesOf(transcript: string | null | undefined): string[] {
  return String(transcript ?? "")
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function norm(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Transcription limitée à la phrase d'accueil : répliques Akno seulement,
 * ou un seul bloc sans tour de parole du client.
 */
export function transcriptIsGreetingOnly(
  transcript: string | null | undefined,
): boolean {
  const lines = linesOf(transcript);
  if (lines.length === 0) return false;
  if (lines.some((line) => CLIENT_SPEAKER.test(line))) return false;
  const labelled = lines.filter((line) => SPEAKER.test(line));
  if (labelled.length === 0) return true;
  if (lines.some((line) => !SPEAKER.test(line))) return false;
  return labelled.every((line) => ASSISTANT_SPEAKER.test(line));
}

function assistantBody(transcript: string | null | undefined): string {
  return linesOf(transcript)
    .filter((line) => !CLIENT_SPEAKER.test(line))
    .map((line) => line.replace(ASSISTANT_SPEAKER, "").trim())
    .filter(Boolean)
    .join(" ");
}

/** Le résumé recopie l'accueil ou le texte de l'assistante. */
export function resumeCopiesGreeting(
  resume: string | null | undefined,
  transcript: string | null | undefined,
  accueil?: string | null,
): boolean {
  const text = norm(resume ?? "");
  if (!text) return false;
  const welcome = norm(accueil ?? "");
  if (welcome && text === welcome) return true;
  const said = norm(assistantBody(transcript));
  return !!said && text === said;
}

export function silentCallResume(
  resume: string | null | undefined,
  besoin: string | null | undefined,
  fallback: string,
  transcript: string | null | undefined,
  accueil?: string | null,
): string {
  if (
    transcriptIsGreetingOnly(transcript) ||
    resumeCopiesGreeting(resume, transcript, accueil)
  ) {
    return SILENT_CALL_RESUME;
  }
  return (resume ?? "").trim() || (besoin ?? "").trim() || fallback;
}
