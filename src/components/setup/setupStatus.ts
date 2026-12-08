import { supabase } from "../../lib/supabase";

export type SetupPageId = "reception";

export type ArtisanSetupRow = {
  reception_config: unknown;
  message_accueil: string | null;
};

const SETUP_SELECT = "reception_config, message_accueil";

function voiceFromRaw(raw: unknown): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
  const v = (raw as Record<string, unknown>).voice;
  return typeof v === "string" ? v.trim() : "";
}

function presentationFromRaw(raw: unknown): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
  const p = (raw as Record<string, unknown>).presentation;
  return typeof p === "string" ? p.trim() : "";
}

export function isPageConfigured(
  page: SetupPageId,
  row: ArtisanSetupRow,
): boolean {
  if (page !== "reception") return true;
  const voice = voiceFromRaw(row.reception_config);
  const message = (row.message_accueil ?? "").trim();
  const presentation = presentationFromRaw(row.reception_config);
  return voice.length > 0 && (message.length > 0 || presentation.length > 0);
}

export async function fetchArtisanSetupRow(
  userId: string,
): Promise<ArtisanSetupRow | null> {
  const { data, error } = await supabase
    .from("artisans")
    .select(SETUP_SELECT)
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.warn("[setup] fetchArtisanSetupRow", error.message);
    return null;
  }
  if (!data) return null;
  return data as ArtisanSetupRow;
}

export async function isPageConfiguredForUser(
  page: SetupPageId,
  userId: string,
): Promise<boolean> {
  const row = await fetchArtisanSetupRow(userId);
  if (!row) return false;
  return isPageConfigured(page, row);
}

export function subscribeArtisanSetup(
  userId: string,
  onRow: (row: ArtisanSetupRow) => void,
): () => void {
  const channel = supabase
    .channel(`setup-artisan-${userId}`)
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "artisans",
        filter: `id=eq.${userId}`,
      },
      (payload) => {
        const next = payload.new as ArtisanSetupRow;
        if (next) onRow(next);
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/** Aperçu local : ?setup=reception, réservé à cet artisan. N'écrit rien en base. */
export const SETUP_PREVIEW_USER_ID = "91b410bb-6d3a-4da1-82dc-be08a9ee82c5";

export function isReceptionSetupPreview(userId: string | null | undefined): boolean {
  if (userId !== SETUP_PREVIEW_USER_ID) return false;
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("setup") === "reception";
}

const RECEPTION_SETUP_RESUME_KEY = "akno.reception-setup.resume";

export function markReceptionSetupResume(): void {
  try {
    sessionStorage.setItem(RECEPTION_SETUP_RESUME_KEY, "numero");
  } catch {
    /* navigation privée */
  }
}

export function readReceptionSetupResume(): boolean {
  try {
    return sessionStorage.getItem(RECEPTION_SETUP_RESUME_KEY) === "numero";
  } catch {
    return false;
  }
}

export function clearReceptionSetupResume(): void {
  try {
    sessionStorage.removeItem(RECEPTION_SETUP_RESUME_KEY);
  } catch {
    /* navigation privée */
  }
}