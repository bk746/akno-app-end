import { supabase } from "./supabase";

/** Durée de validité d'un lien signé d'enregistrement (secondes). */
export const RECORDING_URL_TTL_S = 3600;
/** On renouvelle le lien 5 min avant son expiration. */
export const RECORDING_RENEW_MARGIN_MS = 5 * 60_000;

export type SignedRecording = {
  url: string;
  /** Expiration (ms epoch) ; null = lien direct (pas de signature à renouveler). */
  expiresAt: number | null;
};

/** Lien de lecture avec sa date d'expiration (lien public direct ou lien signé 1 h). */
export async function signRecording(
  path: string | null | undefined,
  now: number = Date.now(),
): Promise<SignedRecording | null> {
  const raw = (path ?? "").trim();
  if (!raw) return null;
  if (/^https?:/i.test(raw)) return { url: raw, expiresAt: null };
  try {
    const { data, error } = await supabase.storage
      .from("recordings")
      .createSignedUrl(raw, RECORDING_URL_TTL_S);
    if (error || !data?.signedUrl) {
      console.error("[recordings] createSignedUrl", error?.message);
      return null;
    }
    return { url: data.signedUrl, expiresAt: now + RECORDING_URL_TTL_S * 1000 };
  } catch (err) {
    console.error("[recordings] createSignedUrl", err);
    return null;
  }
}

/** Délai avant de renouveler le lien (null = rien à renouveler). */
export function recordingRenewDelay(
  rec: SignedRecording | null,
  now: number = Date.now(),
): number | null {
  if (!rec || rec.expiresAt == null) return null;
  return Math.max(0, rec.expiresAt - RECORDING_RENEW_MARGIN_MS - now);
}

/** URL de lecture (publique ou signée 1 h) pour un enregistrement d'appel. */
export async function signedRecordingUrl(
  path: string | null | undefined,
): Promise<string | null> {
  return (await signRecording(path))?.url ?? null;
}
