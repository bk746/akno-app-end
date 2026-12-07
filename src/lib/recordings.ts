import { supabase } from "./supabase";

/** URL de lecture (publique ou signée 1 h) pour un enregistrement d'appel. */
export async function signedRecordingUrl(
  path: string | null | undefined,
): Promise<string | null> {
  const raw = (path ?? "").trim();
  if (!raw) return null;
  if (/^https?:/i.test(raw)) return raw;
  const { data, error } = await supabase.storage
    .from("recordings")
    .createSignedUrl(raw, 3600);
  if (error) {
    console.error("[recordings] createSignedUrl", error.message);
    return null;
  }
  return data?.signedUrl ?? null;
}