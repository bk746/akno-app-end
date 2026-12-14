import { supabase } from "../../lib/supabase";
import { agendaFromRaw } from "./agendaSetupSave";
import { chantierFromRaw } from "./chantierSetupSave";
import { facturationFromRaw } from "./facturationSetupSave";

export type SetupPageId = "reception" | "agenda" | "chantier" | "facturation";

export type ArtisanSetupRow = {
  reception_config: unknown;
  message_accueil: string | null;
  horaires?: unknown;
  agenda_sms?: boolean | null;
  booking_on?: boolean | null;
  entreprise_nom?: string | null;
  nom_entreprise?: string | null;
  entreprise_siret?: string | null;
  entreprise_adresse?: string | null;
  entreprise_cp_ville?: string | null;
};

const SETUP_SELECT =
  "reception_config, message_accueil, horaires, agenda_sms, booking_on, entreprise_nom, nom_entreprise, entreprise_siret, entreprise_adresse, entreprise_cp_ville";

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

export function isReceptionConfigured(row: ArtisanSetupRow): boolean {
  const voice = voiceFromRaw(row.reception_config);
  const message = (row.message_accueil ?? "").trim();
  const presentation = presentationFromRaw(row.reception_config);
  return voice.length > 0 && (message.length > 0 || presentation.length > 0);
}

export function isAgendaConfigured(row: ArtisanSetupRow): boolean {
  const prefs = agendaFromRaw(row.reception_config);
  return prefs?.done === true;
}

function dbText(value: unknown): string {
  if (value == null) return "";
  return String(value).trim();
}

export function isChantierConfigured(row: ArtisanSetupRow): boolean {
  return chantierFromRaw(row.reception_config)?.done === true;
}

export function isFacturationConfigured(row: ArtisanSetupRow): boolean {
  const nom = dbText(row.entreprise_nom) || dbText(row.nom_entreprise);
  const siret = dbText(row.entreprise_siret).replace(/\D/g, "");
  const adresse = dbText(row.entreprise_adresse);
  const cpVille = dbText(row.entreprise_cp_ville);
  const done = facturationFromRaw(row.reception_config)?.done === true;
  return (
    nom.length > 0 &&
    siret.length === 14 &&
    adresse.length > 0 &&
    cpVille.length > 0 &&
    done
  );
}

export function isPageConfigured(
  page: SetupPageId,
  row: ArtisanSetupRow,
): boolean {
  if (page === "reception") return isReceptionConfigured(row);
  if (page === "agenda") return isAgendaConfigured(row);
  if (page === "facturation") return isFacturationConfigured(row);
  if (page === "chantier") return isChantierConfigured(row);
  return true;
}

/**
 * Agenda : carte setup visible seulement après la Réception… sauf si le forfait n'a pas de réceptionniste.
 * AD-53 · forfait Lite (sans réceptionniste IA) : jamais de « Configure ta réceptionniste »,
 * et l'Agenda ne reste plus bloqué à attendre une réceptionniste que l'artisan n'a pas.
 */
export function shouldShowSetupGate(
  page: SetupPageId,
  row: ArtisanSetupRow,
  preview: boolean,
  receptionIncluded = true,
): boolean {
  if (preview) return true;
  if (page === "reception" && !receptionIncluded) return false;
  if (page === "agenda" && receptionIncluded && !isReceptionConfigured(row)) return false;
  return !isPageConfigured(page, row);
}

/** Forme minimale du compte (useAccount) utile ici, pour ne pas dépendre de tout accountApi. */
export type SetupAccountLike = {
  entitlements: { billingEnabled: boolean; override?: boolean; aknoPlan: string };
} | null;

/**
 * AD-53 · Le forfait inclut-il la réceptionniste IA ?
 * Forfait serveur (subscriptions, via /api/account) prioritaire ; tant qu'il charge, repli sur
 * user_metadata.plan (choisi à l'inscription) pour ne pas flasher la modale réceptionniste sur un compte Lite.
 * Paiement désactivé ou plan_override : tout est ouvert (comme les droits de l'interface).
 */
export function receptionIncludedFor(account: SetupAccountLike, metaPlan: unknown): boolean {
  if (account) {
    const e = account.entitlements;
    if (!e.billingEnabled || e.override) return true;
    return e.aknoPlan !== "lite";
  }
  return metaPlan !== "lite";
}

/* AD-103 · dernière ligne « réglages » connue, par compte (mémoire + localStorage) : les cartes
   « Configure ton/ta … » sont décidées dès le premier rendu de l'onglet, sans attendre le réseau
   (avant : rien, puis la carte apparaissait en retard). Revalidée à chaque lecture réseau / temps réel. */
const SETUP_ROW_CACHE_PREFIX = "akno.setup-row.";
const setupRowMemory = new Map<string, ArtisanSetupRow>();

export function rememberArtisanSetupRow(userId: string, row: ArtisanSetupRow): void {
  setupRowMemory.set(userId, row);
  try {
    localStorage.setItem(SETUP_ROW_CACHE_PREFIX + userId, JSON.stringify(row));
  } catch {
    /* stockage indisponible */
  }
}

export function peekArtisanSetupRow(userId: string | null | undefined): ArtisanSetupRow | null {
  if (!userId) return null;
  const mem = setupRowMemory.get(userId);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(SETUP_ROW_CACHE_PREFIX + userId);
    if (!raw) return null;
    const row = JSON.parse(raw) as ArtisanSetupRow | null;
    if (!row || typeof row !== "object") return null;
    setupRowMemory.set(userId, row);
    return row;
  } catch {
    return null;
  }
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
  rememberArtisanSetupRow(userId, data as ArtisanSetupRow);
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

/** Aperçu local : ?setup=<page>, réservé à cet artisan. */
export const SETUP_PREVIEW_USER_ID = "91b410bb-6d3a-4da1-82dc-be08a9ee82c5";

export function isSetupPreview(
  userId: string | null | undefined,
  page: SetupPageId,
): boolean {
  if (userId !== SETUP_PREVIEW_USER_ID) return false;
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("setup") === page;
}

export function isReceptionSetupPreview(userId: string | null | undefined): boolean {
  return isSetupPreview(userId, "reception");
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