import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { getAuthUser, supabase } from "../lib/supabase";
import {
  chantierPhotoUploadSettings,
  readChantierReglages,
} from "./chantierReglages";
import {
  deleteChecklistItemRemote,
  fetchChantierChecklistMap,
  buildPendingDefaultChecklist,
  insertChecklistItem,
  isPendingChecklistItemId,
  seedDefaultChecklistForChantier,
  uncheckedChecklistCount,
  updateChecklistItemDone,
  type ChantierChecklistItem,
} from "./checklist";
import {
  deleteChantierPointageRemote,
  fetchChantierPointagesMap,
  insertChantierPointage,
  updateChantierPointage,
  type ChantierPointage,
  type PointageSaveInput,
} from "./pointages";

export type { ChantierChecklistItem } from "./checklist";
export type { ChantierPointage, PointageSaveInput } from "./pointages";

const STORAGE_KEY = "akno-chantiers";
const CHANTIERS_BUCKET = "chantiers";
const SIGNED_URL_TTL_SEC = 3600;
const MEDIA_MIGRATED_ITEMS_KEY = (userId: string) =>
  `akno-chantiers-media-items:${userId}`;

export type ChantierStatus =
  | "En cours"
  | "À venir"
  | "Terminé"
  | "En retard";

/** Valeurs possibles à la création (alignées sur le statut calculé). */
export type ChantierStatusInput = ChantierStatus;

export type NewChantierInput = {
  title: string;
  client: string;
  adresse: string;
  phone: string;
  startDate: string;
  endDate: string;
  status: ChantierStatusInput;
  equipe: string[];
  notes: string;
  lat: number | null;
  lng: number | null;
  /** Statut choisi dans le formulaire. Absent = calcul automatique selon les dates. */
  statutId?: string | null;
};

export type Chantier = {
  id: string;
  client: string;
  title: string;
  adresse: string;
  equipe: string[];
  /** Miroir pour ChantierFiche (non modifié). */
  address: string;
  employeeIds: string[];
  lng: number;
  lat: number;
  status: ChantierStatus;
  progress: number;
  startDate: string;
  endDate: string;
  notes: string;
  phone: string;
  photos: ChantierPhoto[];
  documents: ChantierDocument[];
  history: ChantierEvent[];
  journal: JournalEntry[];
  pointages: ChantierPointage[];
  checklist: ChantierChecklistItem[];
  /** Statut choisi dans les Réglages. `null` = automatique selon les dates. */
  statutId: string | null;
  /** Envoi du rapport de fin de chantier. */
  rapportEnvoyeAt: string | null;
  /** Épinglé en tête de la liste Chantier. */
  favori?: boolean;
};

export type JournalEntry = {
  id: string;
  /** ISO 8601 (date et heure de la note) */
  date: string;
  text: string;
  /** URL signée pour affichage. */
  photo?: string;
  /** Chemin Storage (suppression). */
  photoPath?: string;
};

export type ChantierEvent = {
  id: string;
  /** ISO 8601 */
  date: string;
  text: string;
};

export type ChantierDocumentStatus = "Signé" | "Payée" | "En attente";

export type ChantierDocument = {
  id: string;
  title: string;
  amount: number;
  date: string;
  status: ChantierDocumentStatus;
};

export type ChantierPhotoPhase = "avant" | "pendant" | "apres";

export type ChantierPhoto = {
  id: string;
  /** ISO 8601 */
  date: string;
  /** URL signée (affichage). */
  dataUrl: string;
  path?: string;
  phase?: ChantierPhotoPhase;
};

type ChantierInput = Omit<
  Chantier,
  | "address"
  | "employeeIds"
  | "photos"
  | "documents"
  | "history"
  | "journal"
  | "pointages"
  | "checklist"
  | "statutId"
  | "rapportEnvoyeAt"
> &
  Partial<
    Pick<
      Chantier,
      | "address"
      | "employeeIds"
      | "photos"
      | "documents"
      | "history"
      | "journal"
      | "pointages"
      | "checklist"
      | "statutId"
      | "rapportEnvoyeAt"
    >
  >;

const DAY_MS = 86_400_000;

function parseDay(iso: string): number {
  return new Date(`${iso}T00:00:00`).getTime();
}

function todayStart(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

type DatedChantier = Pick<
  Chantier,
  "startDate" | "endDate" | "status" | "progress"
> & { statutId?: string | null };

export const STATUT_AVENIR_ID = "statut-avenir";
export const STATUT_ENCOURS_ID = "statut-encours";
export const STATUT_TERMINE_ID = "statut-termine";
export const STATUT_RETARD_ID = "statut-retard";

export function statutIdForFormStatus(status: ChantierStatusInput): string {
  if (status === "À venir") return STATUT_AVENIR_ID;
  if (status === "Terminé") return STATUT_TERMINE_ID;
  if (status === "En retard") return STATUT_RETARD_ID;
  return STATUT_ENCOURS_ID;
}

export function statusFromStatutId(
  id: string | null | undefined,
): ChantierStatus | null {
  if (id === STATUT_AVENIR_ID) return "À venir";
  if (id === STATUT_ENCOURS_ID) return "En cours";
  if (id === STATUT_TERMINE_ID) return "Terminé";
  if (id === STATUT_RETARD_ID) return "En retard";
  return null;
}

/**
 * Statut calculé : Terminé reste Terminé ; sinon À venir (avant le début),
 * En cours (du début à la fin incluse), En retard (fin dépassée).
 * Un statut choisi dans le formulaire (statutId) n'est pas remplacé.
 */
export function getStatus(c: DatedChantier): ChantierStatus {
  const pinned = statusFromStatutId(c.statutId);
  if (pinned) return pinned;
  if (c.status === "Terminé") return "Terminé";
  const start = parseDay(c.startDate);
  const end = parseDay(c.endDate);
  const today = todayStart();
  if (Number.isNaN(start) || Number.isNaN(end)) return c.status;
  if (today < start) return "À venir";
  if (today > end) return "En retard";
  return "En cours";
}

/** Progression 0–100 : jours écoulés / jours totaux (Terminé = 100). */
export function getProgress(c: DatedChantier): number {
  if (c.status === "Terminé") return 100;
  const start = parseDay(c.startDate);
  const end = parseDay(c.endDate);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  const today = todayStart();
  if (today <= start) return 0;
  const total = Math.max(1, Math.round((end - start) / DAY_MS));
  const elapsed = Math.round((today - start) / DAY_MS);
  const computed = Math.min(
    100,
    Math.max(0, Math.round((elapsed / total) * 100)),
  );
  // Données de démo : avancement saisi < calculé quand la fin est dépassée (ex. Isolation combles).
  if (today > end && c.progress > 0 && c.progress < computed) {
    return c.progress;
  }
  return computed;
}

const AUTO_STATUT_FALLBACK: Record<
  string,
  { name: string; color: string }
> = {
  [STATUT_AVENIR_ID]: { name: "À venir", color: "#007AFF" },
  [STATUT_ENCOURS_ID]: { name: "En cours", color: "#FF9500" },
  [STATUT_TERMINE_ID]: { name: "Terminé", color: "#34C759" },
};

export type ResolvedChantierStatus = {
  /** Identifiant choisi, ou `null` si le chantier suit les dates. */
  statutId: string | null;
  resolvedId: string;
  name: string;
  color: string;
  late: boolean;
  finished: boolean;
};

function endDatePassed(c: Pick<Chantier, "endDate">): boolean {
  const end = parseDay(c.endDate);
  return !Number.isNaN(end) && todayStart() > end;
}

/** Statut par défaut rattaché au calcul de dates (hors alerte « En retard »). */
export function automaticStatutId(
  c: Pick<Chantier, "status" | "startDate" | "endDate" | "progress">,
): string {
  const computed = getStatus(c);
  if (computed === "Terminé") return STATUT_TERMINE_ID;
  if (computed === "À venir") return STATUT_AVENIR_ID;
  return STATUT_ENCOURS_ID;
}

export function resolveChantierStatus(
  c: Pick<
    Chantier,
    "status" | "startDate" | "endDate" | "progress" | "statutId"
  >,
): ResolvedChantierStatus {
  const pinned = statusFromStatutId(c.statutId);
  if (pinned) {
    const statuts = readChantierReglages().suivi.statuts;
    const chosen = statuts.find((s) => s.id === c.statutId);
    const fallback =
      AUTO_STATUT_FALLBACK[c.statutId ?? ""] ??
      AUTO_STATUT_FALLBACK[STATUT_ENCOURS_ID];
    return {
      statutId: c.statutId,
      resolvedId: c.statutId ?? STATUT_ENCOURS_ID,
      name: pinned,
      color:
        pinned === "En retard"
          ? "#FF3B30"
          : (chosen?.color ?? fallback?.color ?? "#FF9500"),
      late: false,
      finished: pinned === "Terminé",
    };
  }
  const statuts = readChantierReglages().suivi.statuts;
  const byId = new Map(statuts.map((s) => [s.id, s]));
  const chosen =
    c.statutId && byId.has(c.statutId) ? byId.get(c.statutId) : undefined;
  const autoId = automaticStatutId(c);
  const resolved = chosen ?? byId.get(autoId);
  const resolvedId = resolved?.id ?? autoId;
  const fallback = AUTO_STATUT_FALLBACK[resolvedId] ?? AUTO_STATUT_FALLBACK[autoId];
  const finished =
    resolvedId === STATUT_TERMINE_ID || c.status === "Terminé";
  return {
    statutId: chosen ? chosen.id : null,
    resolvedId,
    name: resolved?.name ?? fallback?.name ?? "En cours",
    color: resolved?.color ?? fallback?.color ?? "#FF9500",
    late: !finished && endDatePassed(c),
    finished,
  };
}

function toIsoDay(ms: number): string {
  const d = new Date(ms);
  d.setHours(12, 0, 0, 0);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function formatShortDay(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
  });
}

function newPhotoId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `photo-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function normalizePhotos(raw: unknown): ChantierPhoto[] {
  if (!Array.isArray(raw)) return [];
  const fallbackDate = new Date().toISOString();
  return raw.flatMap((item, index) => {
    if (typeof item === "string" && item.length > 0) {
      return [
        {
          id: `legacy-${index}-${item.length}`,
          date: fallbackDate,
          dataUrl: item,
        },
      ];
    }
    if (item && typeof item === "object") {
      const p = item as Partial<ChantierPhoto>;
      const dataUrl = typeof p.dataUrl === "string" ? p.dataUrl.trim() : "";
      const path = typeof p.path === "string" ? p.path.trim() : "";
      if (dataUrl.length > 0 || path.length > 0) {
        return [
          {
            id: p.id ?? newPhotoId(),
            date: p.date ?? fallbackDate,
            dataUrl,
            ...(path ? { path } : {}),
            phase:
              p.phase === "avant" || p.phase === "apres" || p.phase === "pendant"
                ? p.phase
                : "pendant",
          },
        ];
      }
    }
    return [];
  });
}

export function chantierPhotoHasSource(photo: ChantierPhoto): boolean {
  return Boolean(photo.dataUrl?.trim() || photo.path?.trim());
}

export function chantierPhotoDisplaySrc(photo: ChantierPhoto): string {
  return photo.dataUrl?.trim() ?? "";
}

export async function resolveChantierPhotoDisplayUrls(
  photos: ChantierPhoto[],
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const pathsToSign = new Set<string>();
  for (const photo of photos) {
    const existing = photo.dataUrl?.trim();
    if (existing) {
      out[photo.id] = existing;
      continue;
    }
    const path = photo.path?.trim();
    if (path) pathsToSign.add(path);
  }
  if (pathsToSign.size === 0) return out;
  const signed = await signedUrlsForPaths([...pathsToSign]);
  for (const photo of photos) {
    if (out[photo.id]) continue;
    const path = photo.path?.trim();
    if (!path) continue;
    const url = signed.get(path);
    if (url) out[photo.id] = url;
  }
  return out;
}

function withCompatFields(raw: ChantierInput): Chantier {
  const adresse = raw.adresse ?? raw.address ?? "";
  const equipe = raw.equipe ?? raw.employeeIds ?? [];
  return {
    ...raw,
    adresse,
    equipe,
    address: adresse,
    employeeIds: [...equipe],
    photos: normalizePhotos(raw.photos),
    history: Array.isArray(raw.history) ? raw.history : [],
    journal: Array.isArray(raw.journal) ? raw.journal : [],
    pointages: Array.isArray(raw.pointages) ? raw.pointages : [],
    checklist: Array.isArray(raw.checklist) ? raw.checklist : [],
    statutId:
      typeof raw.statutId === "string" && raw.statutId.trim()
        ? raw.statutId
        : null,
    rapportEnvoyeAt:
      typeof raw.rapportEnvoyeAt === "string" ? raw.rapportEnvoyeAt : null,
    documents: Array.isArray(raw.documents) ? raw.documents : [],
    favori: Boolean(raw.favori),
  };
}

export type AddPhotosResult = "ok" | "upload_failed";

export type PointageSaveResult = "ok" | "failed";

export type ChecklistMutationResult = "ok" | "failed";

export type MarkChantierDoneResult =
  | "ok"
  | "missing_avant_apres"
  | "missing_checklist";

export type MarkChantierDoneOptions = {
  ignoreChecklist?: boolean;
};

export function chantierHasAvantApresPhotos(
  chantier: Pick<Chantier, "photos">,
): boolean {
  let avant = false;
  let apres = false;
  for (const p of chantier.photos) {
    const phase = p.phase ?? "pendant";
    if (phase === "avant") avant = true;
    if (phase === "apres") apres = true;
  }
  return avant && apres;
}

type ChantiersContextValue = {
  chantiers: Chantier[];
  /** Premier chargement Supabase terminé. */
  chantiersLoaded: boolean;
  addPhotos: (
    chantierId: string,
    files: File[],
    phase: ChantierPhotoPhase,
  ) => Promise<AddPhotosResult>;
  updatePhotoPhase: (
    chantierId: string,
    photoId: string,
    phase: ChantierPhotoPhase,
  ) => Promise<boolean>;
  addChantier: (input: NewChantierInput) => Chantier;
  /** Insertion Supabase + équipe + état local (sans placeholder optimiste). */
  addChantierAsync: (
    input: NewChantierInput,
    coords: ChantierCoordsInput,
    opts?: {
      replaceOptimisticId?: string;
      /** L’appelant fait le setChantiers (ex. ouverture fiche dans le même batch). */
      deferStoreUpdate?: boolean;
    },
  ) => Promise<AddChantierResult>;
  /**
   * Création : chantier local (id provisoire + checklist par défaut) affiché
   * tout de suite, remplacé ensuite via addChantierAsync({ replaceOptimisticId }).
   */
  beginOptimisticChantier: (
    input: NewChantierInput,
    coords: ChantierCoordsInput,
  ) => Chantier;
  /** Retire un chantier provisoire (échec d'enregistrement). */
  discardOptimisticChantier: (chantierId: string) => void;
  /** Ajoute ou remplace un chantier dans la liste locale. */
  commitChantierToStore: (
    chantier: Chantier,
    opts?: { replaceId?: string },
  ) => void;
  /** Recharge depuis Supabase (source de vérité) et nettoie le cache local. */
  refreshChantiersFromSupabase: () => Promise<void>;
  /** Décale la date de fin (+N jours ou nouvelle date) et journalise. */
  extendChantier: (
    chantierId: string,
    change: { days: number } | { endDate: string },
  ) => void;
  /** Met à jour les champs éditables d'un chantier. */
  updateChantier: (chantierId: string, patch: ChantierEditPatch) => void;
  /** Ajoute une note au journal (date et heure = maintenant). */
  addJournalEntry: (
    chantierId: string,
    entry: { text: string; photoFile?: File },
  ) => Promise<AddPhotosResult>;
  /** Supprime une note du journal. */
  deleteJournalEntry: (
    chantierId: string,
    entryId: string,
  ) => Promise<void>;
  /** Supprime définitivement le chantier. */
  deleteChantier: (chantierId: string) => void;
  /** Bascule l’épingle favori (liste Chantier). */
  toggleChantierFavorite: (chantierId: string) => void;
  /** Passe le chantier en Terminé (100 %) si les photos obligatoires sont présentes. */
  markChantierDone: (
    chantierId: string,
    options?: MarkChantierDoneOptions,
  ) => MarkChantierDoneResult;
  /** `null` = automatique selon les dates. `statut-termine` passe par markChantierDone. */
  setChantierStatut: (
    chantierId: string,
    statutId: string | null,
  ) => MarkChantierDoneResult | "failed";
  noteRapportEnvoye: (chantierId: string, at: string) => void;
  seedChantierDefaultChecklist: (
    chantierId: string,
  ) => Promise<ChecklistMutationResult>;
  toggleChecklistItem: (
    chantierId: string,
    itemId: string,
  ) => Promise<ChecklistMutationResult>;
  addChecklistItem: (
    chantierId: string,
    label: string,
  ) => Promise<ChecklistMutationResult>;
  deleteChecklistItem: (
    chantierId: string,
    itemId: string,
  ) => Promise<void>;
  savePointage: (
    chantierId: string,
    input: PointageSaveInput,
    pointageId?: string,
  ) => Promise<PointageSaveResult>;
  deletePointage: (chantierId: string, pointageId: string) => Promise<void>;
};

export type ChantierEditPatch = Partial<NewChantierInput> & {
  photos?: ChantierPhoto[];
};

const ChantiersContext = createContext<ChantiersContextValue | null>(null);

function normalizeList(items: unknown[]): Chantier[] {
  return items.map((item) =>
    withCompatFields(item as ChantierInput),
  );
}

function isLegacyDemoChantier(id: string): boolean {
  return id.startsWith("demo-");
}

function dbStatusToUi(s: string | null | undefined): ChantierStatus {
  const v = (s ?? "").toLowerCase();
  if (v === "done" || v === "termine" || v === "terminé") return "Terminé";
  if (v === "upcoming" || v === "a_venir") return "À venir";
  if (v === "late" || v === "en_retard" || v === "en retard") return "En retard";
  return "En cours";
}

function uiStatusToDb(status: ChantierStatusInput): string {
  if (status === "À venir") return "upcoming";
  if (status === "Terminé") return "done";
  return "active";
}

function newChantierId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `chantier-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export type ChantierCoordsInput = { lat: number | null; lng: number | null };

function localCoordsFromInput(
  input: NewChantierInput,
  coords: ChantierCoordsInput,
): { lat: number; lng: number } {
  const lat =
    coords.lat !== null && coords.lat !== undefined ? coords.lat : input.lat;
  const lng =
    coords.lng !== null && coords.lng !== undefined ? coords.lng : input.lng;
  if (lat === null || lng === null) return { lat: 0, lng: 0 };
  return { lat, lng };
}

function buildChantierFromInput(
  input: NewChantierInput,
  id: string,
  coords: ChantierCoordsInput,
): Chantier {
  const { lat, lng } = localCoordsFromInput(input, coords);
  return withCompatFields({
    ...input,
    id,
    lat,
    lng,
    status: input.status as ChantierStatus,
    progress: 0,
  });
}

export type AddChantierResult =
  | { ok: true; chantier: Chantier }
  | { ok: false; error: string };

async function insertChantierRemote(
  input: NewChantierInput,
  coords: ChantierCoordsInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const user = await getAuthUser();
  if (!user) return { ok: false, error: "Non authentifié." };

  const adresse = input.adresse.trim();
  const { data, error } = await supabase
    .from("chantiers")
    .insert({
      artisan_id: user.id,
      title: input.title.trim() || "Chantier",
      client_nom: input.client.trim() || null,
      client_telephone: input.phone.trim() || null,
      address: adresse || null,
      lat: coords.lat,
      lng: coords.lng,
      status: uiStatusToDb(input.status),
      statut_id: input.statutId ?? null,
      notes: input.notes.trim() || null,
      start_date: input.startDate || null,
      end_date: input.endDate || null,
    })
    .select("id")
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message || "insert_failed" };
  }

  const chantierId = String(data.id);
  if (input.equipe.length > 0) {
    const rows = input.equipe.map((employe_id) => ({
      chantier_id: chantierId,
      employe_id,
      artisan_id: user.id,
    }));
    const { error: insErr } = await supabase
      .from("chantier_employes")
      .insert(rows);
    if (insErr) {
      await supabase.from("chantiers").delete().eq("id", chantierId);
      return { ok: false, error: insErr.message };
    }
  }

  return { ok: true, id: chantierId };
}

async function fetchChantierEquipeMap(
  artisanId: string,
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  const { data, error } = await supabase
    .from("chantier_employes")
    .select("chantier_id, employe_id")
    .eq("artisan_id", artisanId);
  if (error) {
    console.warn("[chantiers] chantier_employes", error.message);
    return map;
  }
  for (const row of data ?? []) {
    const cid = String((row as { chantier_id: string }).chantier_id);
    const eid = String((row as { employe_id: string }).employe_id);
    const list = map.get(cid) ?? [];
    list.push(eid);
    map.set(cid, list);
  }
  return map;
}

async function syncChantierEmployes(
  artisanId: string,
  chantierId: string,
  employeIds: string[],
): Promise<void> {
  const { error: delErr } = await supabase
    .from("chantier_employes")
    .delete()
    .eq("chantier_id", chantierId)
    .eq("artisan_id", artisanId);
  if (delErr) {
    console.warn("[chantiers] sync delete", delErr.message);
    return;
  }
  if (employeIds.length === 0) return;
  const rows = employeIds.map((employe_id) => ({
    chantier_id: chantierId,
    employe_id,
    artisan_id: artisanId,
  }));
  const { error: insErr } = await supabase
    .from("chantier_employes")
    .insert(rows);
  if (insErr) console.warn("[chantiers] sync insert", insErr.message);
}

function mapChantierFromDb(
  row: Record<string, unknown>,
  equipe: string[] = [],
): Chantier {
  const today = new Date().toISOString().slice(0, 10);
  const client = String(row.client_nom ?? row.client ?? "").trim() || "Client";
  const adresse = String(row.address ?? row.adresse ?? "").trim();
  const statutId =
    row.statut_id === null || row.statut_id === undefined
      ? null
      : String(row.statut_id);
  const pinned = statusFromStatutId(statutId);
  return withCompatFields({
    id: String(row.id),
    client,
    title: String(row.title ?? "Chantier").trim() || "Chantier",
    adresse,
    equipe: [...equipe],
    lat: Number(row.lat) || 0,
    lng: Number(row.lng) || 0,
    status: pinned ?? dbStatusToUi(String(row.status ?? "")),
    progress: 0,
    startDate: String(row.start_date ?? row.startDate ?? today),
    endDate: String(row.end_date ?? row.endDate ?? today),
    notes: String(row.notes ?? ""),
    phone: String(row.client_telephone ?? row.phone ?? ""),
    statutId,
    rapportEnvoyeAt:
      row.rapport_envoye_at === null || row.rapport_envoye_at === undefined
        ? null
        : String(row.rapport_envoye_at),
  });
}

const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

function storagePathForChantier(
  artisanId: string,
  chantierId: string,
  fileId: string,
): string {
  return `${artisanId}/${chantierId}/${fileId}.jpg`;
}

async function compressImageFile(file: File): Promise<Blob> {
  const { maxEdge, quality } = chantierPhotoUploadSettings();
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
  return blob ?? file;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const parts = dataUrl.split(",");
  if (parts.length < 2) return null;
  const mime = parts[0]?.match(/:(.*?);/)?.[1] ?? "image/jpeg";
  try {
    const bin = atob(parts[1] ?? "");
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  } catch {
    return null;
  }
}

async function signedUrlForPath(path: string): Promise<string | null> {
  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.url;
  const { data, error } = await supabase.storage
    .from(CHANTIERS_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SEC);
  if (error || !data?.signedUrl) return null;
  signedUrlCache.set(path, {
    url: data.signedUrl,
    expiresAt: Date.now() + SIGNED_URL_TTL_SEC * 1000,
  });
  return data.signedUrl;
}

async function signedUrlsForPaths(
  paths: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const pending: string[] = [];
  for (const path of paths) {
    const cached = signedUrlCache.get(path);
    if (cached && cached.expiresAt > Date.now() + 60_000) {
      out.set(path, cached.url);
    } else {
      pending.push(path);
    }
  }
  if (pending.length === 0) return out;
  const { data, error } = await supabase.storage
    .from(CHANTIERS_BUCKET)
    .createSignedUrls(pending, SIGNED_URL_TTL_SEC);
  if (error || !data) return out;
  for (const row of data) {
    const path = row.path;
    if (!path || !row.signedUrl || row.error) continue;
    out.set(path, row.signedUrl);
    signedUrlCache.set(path, {
      url: row.signedUrl,
      expiresAt: Date.now() + SIGNED_URL_TTL_SEC * 1000,
    });
  }
  return out;
}

async function uploadChantierImage(
  artisanId: string,
  chantierId: string,
  blob: Blob,
  fileId?: string,
): Promise<{ ok: true; path: string; id: string } | { ok: false }> {
  const id =
    fileId && isUuid(fileId)
      ? fileId
      : typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : newPhotoId();
  const path = storagePathForChantier(artisanId, chantierId, id);
  const { error } = await supabase.storage
    .from(CHANTIERS_BUCKET)
    .upload(path, blob, {
      contentType: "image/jpeg",
      upsert: false,
    });
  if (error) return { ok: false };
  return { ok: true, path, id };
}

async function removeStoragePaths(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await supabase.storage.from(CHANTIERS_BUCKET).remove(paths);
  for (const p of paths) signedUrlCache.delete(p);
}

type ChantierMediaBundle = { photos: ChantierPhoto[]; journal: JournalEntry[] };

async function fetchChantierMedia(
  artisanId: string,
  chantierIds: string[],
): Promise<Map<string, ChantierMediaBundle>> {
  const map = new Map<string, ChantierMediaBundle>();
  if (chantierIds.length === 0) return map;
  for (const id of chantierIds) {
    map.set(id, { photos: [], journal: [] });
  }
  const [photoRes, journalRes] = await Promise.all([
    supabase
      .from("chantier_photos")
      .select("id, chantier_id, path, phase, created_at")
      .eq("artisan_id", artisanId)
      .in("chantier_id", chantierIds)
      .order("created_at", { ascending: true }),
    supabase
      .from("chantier_journal")
      .select("id, chantier_id, texte, photo_path, created_at")
      .eq("artisan_id", artisanId)
      .in("chantier_id", chantierIds)
      .order("created_at", { ascending: false }),
  ]);
  const photoPaths: string[] = [];
  const journalPaths: string[] = [];
  for (const row of photoRes.data ?? []) {
    const p = String((row as { path: string }).path ?? "");
    if (p) photoPaths.push(p);
  }
  for (const row of journalRes.data ?? []) {
    const p = (row as { photo_path: string | null }).photo_path;
    if (p) journalPaths.push(p);
  }
  const signed = await signedUrlsForPaths([...photoPaths, ...journalPaths]);

  for (const row of photoRes.data ?? []) {
    const r = row as {
      id: string;
      chantier_id: string;
      path: string;
      phase: string | null;
      created_at: string;
    };
    const cid = String(r.chantier_id);
    const bundle = map.get(cid);
    if (!bundle) continue;
    const url = signed.get(r.path) ?? "";
    bundle.photos.push({
      id: String(r.id),
      date: r.created_at,
      dataUrl: url,
      path: r.path,
      phase:
        r.phase === "avant" || r.phase === "apres" || r.phase === "pendant"
          ? r.phase
          : "pendant",
    });
  }
  for (const row of journalRes.data ?? []) {
    const r = row as {
      id: string;
      chantier_id: string;
      texte: string;
      photo_path: string | null;
      created_at: string;
    };
    const cid = String(r.chantier_id);
    const bundle = map.get(cid);
    if (!bundle) continue;
    const photoPath = r.photo_path ?? undefined;
    bundle.journal.push({
      id: String(r.id),
      date: r.created_at,
      text: String(r.texte ?? ""),
      ...(photoPath
        ? {
            photoPath,
            photo: signed.get(photoPath) ?? "",
          }
        : {}),
    });
  }
  return map;
}

function readMigratedMediaKeys(userId: string): Set<string> {
  try {
    const raw = localStorage.getItem(MEDIA_MIGRATED_ITEMS_KEY(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x) => typeof x === "string") as string[]);
  } catch {
    return new Set();
  }
}

function writeMigratedMediaKeys(userId: string, keys: Set<string>): void {
  try {
    localStorage.setItem(
      MEDIA_MIGRATED_ITEMS_KEY(userId),
      JSON.stringify([...keys]),
    );
  } catch {
    /* quota */
  }
}

function mediaMigrationKey(
  kind: "p" | "j",
  chantierId: string,
  itemId: string,
): string {
  return `${kind}:${chantierId}:${itemId}`;
}

async function migrateLocalMediaToSupabase(
  userId: string,
  localChantiers: Chantier[],
  remoteIds: Set<string>,
): Promise<void> {
  const migrated = readMigratedMediaKeys(userId);
  let dirty = false;

  for (const c of localChantiers) {
    if (!remoteIds.has(c.id)) continue;

    for (const photo of c.photos) {
      const key = mediaMigrationKey("p", c.id, photo.id);
      if (migrated.has(key)) continue;
      if (!photo.dataUrl?.startsWith("data:")) {
        migrated.add(key);
        dirty = true;
        continue;
      }
      const blob = dataUrlToBlob(photo.dataUrl);
      if (!blob) {
        migrated.add(key);
        dirty = true;
        continue;
      }
      const uploaded = await uploadChantierImage(
        userId,
        c.id,
        blob,
        isUuid(photo.id) ? photo.id : undefined,
      );
      if (!uploaded.ok) continue;
      const { error } = await supabase.from("chantier_photos").insert({
        id: uploaded.id,
        chantier_id: c.id,
        artisan_id: userId,
        path: uploaded.path,
        phase: photo.phase ?? "pendant",
        created_at: photo.date || new Date().toISOString(),
      });
      if (error) {
        if (error.code === "23505") {
          migrated.add(key);
          dirty = true;
        }
        continue;
      }
      migrated.add(key);
      dirty = true;
    }

    for (const entry of c.journal) {
      const key = mediaMigrationKey("j", c.id, entry.id);
      if (migrated.has(key)) continue;
      let photoPath: string | null = null;
      if (entry.photo?.startsWith("data:")) {
        const blob = dataUrlToBlob(entry.photo);
        if (blob) {
          const uploaded = await uploadChantierImage(
            userId,
            c.id,
            blob,
            isUuid(entry.id) ? entry.id : undefined,
          );
          if (!uploaded.ok) continue;
          photoPath = uploaded.path;
        }
      }
      const rowId = isUuid(entry.id) ? entry.id : newPhotoId();
      const { error } = await supabase.from("chantier_journal").insert({
        id: rowId,
        chantier_id: c.id,
        artisan_id: userId,
        texte: entry.text,
        photo_path: photoPath,
        created_at: entry.date || new Date().toISOString(),
      });
      if (error) {
        if (error.code === "23505") {
          migrated.add(key);
          dirty = true;
        }
        continue;
      }
      migrated.add(key);
      dirty = true;
    }
  }

  if (dirty) writeMigratedMediaKeys(userId, migrated);
}

function stripMediaForStorage(c: Chantier): Chantier {
  return {
    ...c,
    photos: [],
    journal: c.journal.map(({ id, date, text }) => ({ id, date, text })),
    pointages: [],
    checklist: [],
  };
}

/** Créations locales encore en cours d'envoi (ids provisoires). */
const pendingCreateChantierIds = new Set<string>();

function dedupeChantiersById(list: Chantier[]): Chantier[] {
  const byId = new Map<string, Chantier>();
  for (const c of list) byId.set(c.id, c);
  return [...byId.values()];
}

function upsertChantierList(
  prev: Chantier[],
  chantier: Chantier,
  opts?: { replaceId?: string },
): Chantier[] {
  const replaceId = opts?.replaceId;
  let list = replaceId ? prev.filter((c) => c.id !== replaceId) : prev;
  const index = list.findIndex((c) => c.id === chantier.id);
  if (index >= 0) {
    const next = [...list];
    next[index] = chantier;
    list = next;
  } else {
    // Le plus récent en tête, comme le chargement Supabase (created_at desc).
    list = [chantier, ...list];
  }
  return dedupeChantiersById(list);
}

function mergeRemoteChantiers(
  remote: Chantier[],
  prev: Chantier[],
  media: Map<string, ChantierMediaBundle>,
  pointages: Map<string, ChantierPointage[]>,
  checklist: Map<string, ChantierChecklistItem[]>,
): Chantier[] {
  const prevById = new Map(prev.map((c) => [c.id, c]));
  return remote.map((r) => {
    const p = prevById.get(r.id);
    const m = media.get(r.id);
    const remotePhotos = m?.photos ?? [];
    const localPhotos = p?.photos ?? [];
    const photos =
      remotePhotos.length > 0
        ? remotePhotos
        : localPhotos.length > 0
          ? localPhotos
          : [];
    return withCompatFields({
      ...r,
      photos,
      journal: m?.journal ?? p?.journal ?? [],
      pointages: pointages.get(r.id) ?? p?.pointages ?? [],
      checklist: checklist.get(r.id) ?? p?.checklist ?? [],
      history: p?.history ?? r.history ?? [],
      documents: p?.documents ?? r.documents ?? [],
      favori: p?.favori ?? r.favori,
    });
  });
}

function reconcileChantiersWithRemote(
  remote: Chantier[],
  prev: Chantier[],
  media: Map<string, ChantierMediaBundle>,
  pointages: Map<string, ChantierPointage[]>,
  checklist: Map<string, ChantierChecklistItem[]>,
): Chantier[] {
  const merged = mergeRemoteChantiers(remote, prev, media, pointages, checklist);
  const mergedIds = new Set(merged.map((c) => c.id));
  const pending = prev.filter(
    (c) => pendingCreateChantierIds.has(c.id) && !mergedIds.has(c.id),
  );
  return dedupeChantiersById([...merged, ...pending]);
}

async function fetchChantiersFromSupabase(): Promise<Chantier[]> {
  const user = await getAuthUser();
  if (!user) return [];
  const [chantierRes, equipeMap] = await Promise.all([
    supabase
      .from("chantiers")
      .select(
        "id, title, client_nom, client_telephone, address, lat, lng, status, notes, start_date, end_date, statut_id, rapport_envoye_at",
      )
      .eq("artisan_id", user.id)
      .order("created_at", { ascending: false }),
    fetchChantierEquipeMap(user.id),
  ]);
  const { data, error } = chantierRes;
  if (error) {
    console.warn("[chantiers] fetch", error.message);
    return [];
  }
  return (data ?? []).map((r) => {
    const id = String((r as { id: string }).id);
    return mapChantierFromDb(
      r as Record<string, unknown>,
      equipeMap.get(id) ?? [],
    );
  });
}

function readStorage(): Chantier[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [];
    return dedupeChantiersById(
      normalizeList(parsed).filter((c) => !isLegacyDemoChantier(c.id)),
    );
  } catch {
    return [];
  }
}

function writeStorage(items: Chantier[]): boolean {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items.map((c) => stripMediaForStorage(withCompatFields(c)))),
    );
    return true;
  } catch (e) {
    const dom = e as DOMException;
    if (dom?.name === "QuotaExceededError" || dom?.code === 22) return false;
    return false;
  }
}

function useChantiersState(): ChantiersContextValue {
  const [rawChantiers, setChantiers] = useState<Chantier[]>(() =>
    readStorage(),
  );
  const [chantiersLoaded, setChantiersLoaded] = useState(false);

  useEffect(() => {
    writeStorage(dedupeChantiersById(rawChantiers));
  }, [rawChantiers]);

  const refreshChantiersFromSupabase = useCallback(async () => {
    try {
    const localSnapshot = readStorage();
    const remote = await fetchChantiersFromSupabase();
    const user = await getAuthUser();
    if (!user) {
      if (remote.length > 0) {
        setChantiers((prev) =>
          reconcileChantiersWithRemote(
            remote,
            prev,
            new Map(),
            new Map(),
            new Map(),
          ),
        );
      }
      setChantiersLoaded(true);
      return;
    }
    const remoteIds = new Set(remote.map((c) => c.id));
    await migrateLocalMediaToSupabase(user.id, localSnapshot, remoteIds);
    const ids = remote.map((c) => c.id);
    const [media, pointagesMap, checklistMap] = await Promise.all([
      fetchChantierMedia(user.id, ids),
      fetchChantierPointagesMap(user.id, ids),
      fetchChantierChecklistMap(user.id, ids),
    ]);
    setChantiers((prev) =>
      reconcileChantiersWithRemote(
        remote,
        prev,
        media,
        pointagesMap,
        checklistMap,
      ),
    );
    } finally {
      setChantiersLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refreshChantiersFromSupabase();
  }, [refreshChantiersFromSupabase]);

  // Statut et progression : dates, sauf si le formulaire a choisi un statut.
  const chantiers = useMemo(
    () =>
      rawChantiers.map((c) => ({
        ...c,
        status: getStatus(c),
        progress: getProgress(c),
      })),
    [rawChantiers],
  );

  const addPhotos = useCallback(
    async (
      chantierId: string,
      files: File[],
      phase: ChantierPhotoPhase,
    ): Promise<AddPhotosResult> => {
      if (files.length === 0) return "ok";
      const user = await getAuthUser();
      if (!user) return "upload_failed";
      const created: ChantierPhoto[] = [];
      for (const file of files) {
        const blob = await compressImageFile(file);
        const uploaded = await uploadChantierImage(user.id, chantierId, blob);
        if (!uploaded.ok) return "upload_failed";
        const { error } = await supabase.from("chantier_photos").insert({
          id: uploaded.id,
          chantier_id: chantierId,
          artisan_id: user.id,
          path: uploaded.path,
          phase,
        });
        if (error) {
          await removeStoragePaths([uploaded.path]);
          return "upload_failed";
        }
        const url = (await signedUrlForPath(uploaded.path)) ?? "";
        created.push({
          id: uploaded.id,
          date: new Date().toISOString(),
          dataUrl: url,
          path: uploaded.path,
          phase,
        });
      }
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId
            ? withCompatFields({
                ...c,
                photos: [...(c.photos ?? []), ...created],
              })
            : c,
        ),
      );
      const missingUrl = created.some((p) => !p.dataUrl?.trim() && p.path);
      if (missingUrl) {
        const patched = await resolveChantierPhotoDisplayUrls(created);
        if (Object.keys(patched).length > 0) {
          setChantiers((prev) =>
            prev.map((c) =>
              c.id === chantierId
                ? withCompatFields({
                    ...c,
                    photos: c.photos.map((p) => {
                      const url = patched[p.id];
                      return url && !p.dataUrl?.trim()
                        ? { ...p, dataUrl: url }
                        : p;
                    }),
                  })
                : c,
            ),
          );
        }
      }
      return "ok";
    },
    [],
  );

  const updatePhotoPhase = useCallback(
    async (
      chantierId: string,
      photoId: string,
      phase: ChantierPhotoPhase,
    ): Promise<boolean> => {
      const user = await getAuthUser();
      if (!user) return false;
      const { error } = await supabase
        .from("chantier_photos")
        .update({ phase })
        .eq("id", photoId)
        .eq("chantier_id", chantierId)
        .eq("artisan_id", user.id);
      if (error) return false;
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId
            ? {
                ...c,
                photos: c.photos.map((p) =>
                  p.id === photoId ? { ...p, phase } : p,
                ),
              }
            : c,
        ),
      );
      return true;
    },
    [],
  );

  const commitChantierToStore = useCallback(
    (chantier: Chantier, opts?: { replaceId?: string }) => {
      setChantiers((prev) =>
        upsertChantierList(prev, withCompatFields(chantier), opts),
      );
    },
    [],
  );

  const addChantierAsync = useCallback(
    async (
      input: NewChantierInput,
      coords: ChantierCoordsInput,
      opts?: {
        replaceOptimisticId?: string;
        deferStoreUpdate?: boolean;
      },
    ): Promise<AddChantierResult> => {
      const remote = await insertChantierRemote(input, coords);
      if (!remote.ok) return remote;
      // La checklist par défaut est affichée tout de suite (ids provisoires),
      // puis remplacée par les lignes Supabase : pas de bouton « Ajouter la
      // checklist par défaut » qui clignote à l'ouverture de la fiche.
      const created = withCompatFields({
        ...buildChantierFromInput(input, remote.id, coords),
        checklist: buildPendingDefaultChecklist(remote.id),
      });
      if (!opts?.deferStoreUpdate) {
        setChantiers((prev) =>
          upsertChantierList(prev, created, {
            replaceId: opts?.replaceOptimisticId,
          }),
        );
      }
      if (opts?.replaceOptimisticId) {
        pendingCreateChantierIds.delete(opts.replaceOptimisticId);
      }
      const applySeeded = (seeded: ChantierChecklistItem[] | null) => {
        setChantiers((prev) =>
          prev.map((c) => {
            if (c.id !== remote.id) return c;
            const keep = c.checklist.filter(
              (i) => !isPendingChecklistItemId(i.id),
            );
            if (seeded && seeded.length > 0) {
              return { ...c, checklist: [...seeded, ...keep] };
            }
            return keep.length === c.checklist.length
              ? c
              : { ...c, checklist: keep };
          }),
        );
      };
      void getAuthUser().then((user) => {
        if (!user) {
          applySeeded(null);
          return;
        }
        void seedDefaultChecklistForChantier(remote.id, user.id).then(
          applySeeded,
          () => applySeeded(null),
        );
      });
      return { ok: true, chantier: created };
    },
    [],
  );

  const beginOptimisticChantier = useCallback(
    (input: NewChantierInput, coords: ChantierCoordsInput): Chantier => {
      const tempId = newChantierId();
      pendingCreateChantierIds.add(tempId);
      const optimistic = withCompatFields({
        ...buildChantierFromInput(input, tempId, coords),
        checklist: buildPendingDefaultChecklist(tempId),
      });
      setChantiers((prev) => upsertChantierList(prev, optimistic));
      return optimistic;
    },
    [],
  );

  const discardOptimisticChantier = useCallback((chantierId: string) => {
    pendingCreateChantierIds.delete(chantierId);
    setChantiers((prev) => prev.filter((c) => c.id !== chantierId));
  }, []);

  const addChantier = useCallback(
    (input: NewChantierInput): Chantier => {
      const coords: ChantierCoordsInput = {
        lat: input.lat === 0 && input.lng === 0 ? null : input.lat,
        lng: input.lat === 0 && input.lng === 0 ? null : input.lng,
      };
      const tempId = newChantierId();
      pendingCreateChantierIds.add(tempId);
      const optimistic = buildChantierFromInput(input, tempId, coords);
      setChantiers((prev) => upsertChantierList(prev, optimistic));
      void addChantierAsync(input, coords, { replaceOptimisticId: tempId }).then(
        (result) => {
          pendingCreateChantierIds.delete(tempId);
          if (!result.ok) {
            setChantiers((prev) => prev.filter((c) => c.id !== tempId));
          }
        },
      );
      return optimistic;
    },
    [addChantierAsync],
  );

  const extendChantier = useCallback(
    (chantierId: string, change: { days: number } | { endDate: string }) => {
      setChantiers((prev) =>
        prev.map((c) => {
          if (c.id !== chantierId) return c;
          const oldEnd = parseDay(c.endDate);
          const newEnd =
            "days" in change
              ? toIsoDay(oldEnd + change.days * DAY_MS + DAY_MS / 2)
              : change.endDate;
          if (!newEnd || newEnd === c.endDate || Number.isNaN(parseDay(newEnd))) {
            return c;
          }
          const diff = Math.round((parseDay(newEnd) - oldEnd) / DAY_MS);
          const label = formatShortDay(newEnd);
          const text =
            diff > 0
              ? `+${diff} jour${diff > 1 ? "s" : ""}, fin le ${label}`
              : `${diff} jour${diff < -1 ? "s" : ""}, fin le ${label}`;
          return {
            ...c,
            endDate: newEnd,
            history: [
              ...c.history,
              { id: newPhotoId(), date: new Date().toISOString(), text },
            ],
          };
        }),
      );
    },
    [],
  );

  const updateChantier = useCallback(
    (chantierId: string, patch: ChantierEditPatch) => {
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId
            ? withCompatFields({
                ...c,
                ...patch,
                lat: patch.lat ?? c.lat,
                lng: patch.lng ?? c.lng,
                status: (patch.status ?? c.status) as ChantierStatus,
              })
            : c,
        ),
      );
      if (patch.equipe) {
        const equipe = patch.equipe;
        void getAuthUser().then((user) => {
          if (user) void syncChantierEmployes(user.id, chantierId, equipe);
        });
      }
      if (patch.statutId !== undefined) {
        void getAuthUser().then((user) => {
          if (!user) return;
          void supabase
            .from("chantiers")
            .update({
              ...(patch.status != null
                ? { status: uiStatusToDb(patch.status) }
                : {}),
              statut_id: patch.statutId ?? null,
            })
            .eq("id", chantierId)
            .eq("artisan_id", user.id);
        });
      }
    },
    [],
  );

  const addJournalEntry = useCallback(
    async (
      chantierId: string,
      entry: { text: string; photoFile?: File },
    ): Promise<AddPhotosResult> => {
      const user = await getAuthUser();
      if (!user) return "upload_failed";
      const text = entry.text.trim();
      if (!text && !entry.photoFile) return "upload_failed";

      let photoPath: string | null = null;
      if (entry.photoFile) {
        const blob = await compressImageFile(entry.photoFile);
        const uploaded = await uploadChantierImage(user.id, chantierId, blob);
        if (!uploaded.ok) return "upload_failed";
        photoPath = uploaded.path;
      }

      const rowId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : newPhotoId();
      const { error } = await supabase.from("chantier_journal").insert({
        id: rowId,
        chantier_id: chantierId,
        artisan_id: user.id,
        texte: text || " ",
        photo_path: photoPath,
      });
      if (error) {
        if (photoPath) await removeStoragePaths([photoPath]);
        return "upload_failed";
      }

      const photoUrl = photoPath
        ? ((await signedUrlForPath(photoPath)) ?? "")
        : undefined;
      const created: JournalEntry = {
        id: rowId,
        date: new Date().toISOString(),
        text: text || " ",
        ...(photoUrl && photoPath
          ? { photo: photoUrl, photoPath }
          : {}),
      };
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId
            ? { ...c, journal: [created, ...c.journal] }
            : c,
        ),
      );
      return "ok";
    },
    [],
  );

  const deleteJournalEntry = useCallback(
    async (chantierId: string, entryId: string) => {
      const user = await getAuthUser();
      let photoPath: string | undefined;
      setChantiers((prev) => {
        const chantier = prev.find((c) => c.id === chantierId);
        const entry = chantier?.journal.find((e) => e.id === entryId);
        photoPath = entry?.photoPath;
        return prev.map((c) =>
          c.id === chantierId
            ? { ...c, journal: c.journal.filter((e) => e.id !== entryId) }
            : c,
        );
      });
      if (!user) return;
      if (photoPath) await removeStoragePaths([photoPath]);
      await supabase
        .from("chantier_journal")
        .delete()
        .eq("id", entryId)
        .eq("chantier_id", chantierId)
        .eq("artisan_id", user.id);
    },
    [],
  );

  const deleteChantier = useCallback((chantierId: string) => {
    setChantiers((prev) => prev.filter((c) => c.id !== chantierId));
  }, []);

  const toggleChantierFavorite = useCallback((chantierId: string) => {
    setChantiers((prev) =>
      prev.map((c) =>
        c.id === chantierId ? { ...c, favori: !c.favori } : c,
      ),
    );
  }, []);

  const markChantierDone = useCallback(
    (
      chantierId: string,
      options?: MarkChantierDoneOptions,
    ): MarkChantierDoneResult => {
      const target = rawChantiers.find((c) => c.id === chantierId);
      if (!target || getStatus(target) === "Terminé") return "ok";
      if (
        readChantierReglages().photos.avantApresObligatoires &&
        !chantierHasAvantApresPhotos(target)
      ) {
        return "missing_avant_apres";
      }
      if (
        !options?.ignoreChecklist &&
        target.checklist.length > 0 &&
        uncheckedChecklistCount(target.checklist) > 0
      ) {
        return "missing_checklist";
      }
      setChantiers((prev) =>
        prev.map((c) =>
          c.id !== chantierId
            ? c
            : {
                ...c,
                status: "Terminé",
                statutId: STATUT_TERMINE_ID,
                progress: 100,
                history: [
                  ...c.history,
                  {
                    id: newPhotoId(),
                    date: new Date().toISOString(),
                    text: "Marqué terminé",
                  },
                ],
              },
        ),
      );
      void getAuthUser().then((user) => {
        if (!user) return;
        void supabase
          .from("chantiers")
          .update({
            status: uiStatusToDb("Terminé"),
            statut_id: STATUT_TERMINE_ID,
            termine_at: new Date().toISOString(),
          })
          .eq("id", chantierId)
          .eq("artisan_id", user.id);
      });
      return "ok";
    },
    [rawChantiers],
  );

  const setChantierStatut = useCallback(
    (
      chantierId: string,
      statutId: string | null,
    ): MarkChantierDoneResult | "failed" => {
      const target = rawChantiers.find((c) => c.id === chantierId);
      if (!target) return "failed";
      const current = resolveChantierStatus(target);
      if (statutId === STATUT_TERMINE_ID) {
        if (getStatus(target) === "Terminé") {
          setChantiers((prev) =>
            prev.map((c) =>
              c.id === chantierId ? { ...c, statutId: STATUT_TERMINE_ID } : c,
            ),
          );
          void getAuthUser().then((user) => {
            if (!user) return;
            void supabase
              .from("chantiers")
              .update({ statut_id: STATUT_TERMINE_ID })
              .eq("id", chantierId)
              .eq("artisan_id", user.id);
          });
          return "ok";
        }
        return markChantierDone(chantierId);
      }
      const leavingDone =
        current.finished || target.status === "Terminé";
      const nextStatus: ChantierStatus = leavingDone
        ? getStatus({ ...target, status: "En cours" })
        : target.status;
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId
            ? {
                ...c,
                statutId,
                status: leavingDone ? nextStatus : c.status,
              }
            : c,
        ),
      );
      void getAuthUser().then((user) => {
        if (!user) return;
        const patch: Record<string, unknown> = { statut_id: statutId };
        if (leavingDone) {
          patch.termine_at = null;
          patch.status = uiStatusToDb(
            nextStatus === "À venir" ? "À venir" : "En cours",
          );
        }
        void supabase
          .from("chantiers")
          .update(patch)
          .eq("id", chantierId)
          .eq("artisan_id", user.id);
      });
      return "ok";
    },
    [markChantierDone, rawChantiers],
  );

  const noteRapportEnvoye = useCallback((chantierId: string, at: string) => {
    setChantiers((prev) =>
      prev.map((c) =>
        c.id === chantierId ? { ...c, rapportEnvoyeAt: at } : c,
      ),
    );
  }, []);

  const seedChantierDefaultChecklist = useCallback(
    async (chantierId: string): Promise<ChecklistMutationResult> => {
      const user = await getAuthUser();
      if (!user) return "failed";
      const seeded = await seedDefaultChecklistForChantier(chantierId, user.id);
      if (seeded === null) return "failed";
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId ? { ...c, checklist: seeded } : c,
        ),
      );
      return "ok";
    },
    [],
  );

  const toggleChecklistItem = useCallback(
    async (
      chantierId: string,
      itemId: string,
    ): Promise<ChecklistMutationResult> => {
      const chantier = rawChantiers.find((c) => c.id === chantierId);
      const item = chantier?.checklist.find((i) => i.id === itemId);
      if (!item) return "failed";
      // Tâche pas encore enregistrée (quelques centaines de ms) : on ignore.
      if (isPendingChecklistItemId(itemId)) return "ok";
      const nextDone = !item.fait;
      setChantiers((prev) =>
        prev.map((c) =>
          c.id !== chantierId
            ? c
            : {
                ...c,
                checklist: c.checklist.map((i) =>
                  i.id === itemId
                    ? {
                        ...i,
                        fait: nextDone,
                        faitAt: nextDone ? new Date().toISOString() : null,
                      }
                    : i,
                ),
              },
        ),
      );
      const result = await updateChecklistItemDone(
        chantierId,
        itemId,
        nextDone,
      );
      if (!result.ok) {
        setChantiers((prev) =>
          prev.map((c) =>
            c.id !== chantierId
              ? c
              : {
                  ...c,
                  checklist: c.checklist.map((i) =>
                    i.id === itemId ? item : i,
                  ),
                },
          ),
        );
        return "failed";
      }
      const saved = result.item;
      setChantiers((prev) =>
        prev.map((c) =>
          c.id !== chantierId
            ? c
            : {
                ...c,
                checklist: c.checklist.map((i) =>
                  i.id === itemId ? saved : i,
                ),
              },
        ),
      );
      return "ok";
    },
    [rawChantiers],
  );

  const addChecklistItem = useCallback(
    async (
      chantierId: string,
      label: string,
    ): Promise<ChecklistMutationResult> => {
      const chantier = rawChantiers.find((c) => c.id === chantierId);
      const position = chantier?.checklist.length ?? 0;
      const result = await insertChecklistItem(chantierId, label, position);
      if (!result.ok) return "failed";
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId
            ? { ...c, checklist: [...c.checklist, result.item] }
            : c,
        ),
      );
      return "ok";
    },
    [rawChantiers],
  );

  const deleteChecklistItem = useCallback(
    async (chantierId: string, itemId: string) => {
      if (isPendingChecklistItemId(itemId)) return;
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId
            ? {
                ...c,
                checklist: c.checklist.filter((i) => i.id !== itemId),
              }
            : c,
        ),
      );
      await deleteChecklistItemRemote(chantierId, itemId);
    },
    [],
  );

  const savePointage = useCallback(
    async (
      chantierId: string,
      input: PointageSaveInput,
      pointageId?: string,
    ): Promise<PointageSaveResult> => {
      const result = pointageId
        ? await updateChantierPointage(chantierId, pointageId, input)
        : await insertChantierPointage(chantierId, input);
      if (!result.ok) return "failed";
      const saved = result.pointage;
      setChantiers((prev) =>
        prev.map((c) => {
          if (c.id !== chantierId) return c;
          const without = c.pointages.filter((p) => p.id !== saved.id);
          const next = [...without, saved].sort((a, b) =>
            b.jour.localeCompare(a.jour),
          );
          return { ...c, pointages: next };
        }),
      );
      return "ok";
    },
    [],
  );

  const deletePointage = useCallback(
    async (chantierId: string, pointageId: string) => {
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId
            ? {
                ...c,
                pointages: c.pointages.filter((p) => p.id !== pointageId),
              }
            : c,
        ),
      );
      await deleteChantierPointageRemote(chantierId, pointageId);
    },
    [],
  );

  return {
    chantiers,
    chantiersLoaded,
    addPhotos,
    updatePhotoPhase,
    addChantier,
    addChantierAsync,
    beginOptimisticChantier,
    discardOptimisticChantier,
    commitChantierToStore,
    refreshChantiersFromSupabase,
    extendChantier,
    markChantierDone,
    setChantierStatut,
    noteRapportEnvoye,
    updateChantier,
    addJournalEntry,
    deleteJournalEntry,
    deleteChantier,
    toggleChantierFavorite,
    savePointage,
    deletePointage,
    seedChantierDefaultChecklist,
    toggleChecklistItem,
    addChecklistItem,
    deleteChecklistItem,
  };
}

export function ChantiersProvider({ children }: { children: ReactNode }) {
  const value = useChantiersState();
  return createElement(ChantiersContext.Provider, { value }, children);
}

export function useChantiers() {
  const ctx = useContext(ChantiersContext);
  if (!ctx) {
    throw new Error("useChantiers must be used within ChantiersProvider");
  }
  return ctx;
}

export async function hasAnyChantier(): Promise<boolean> {
  const user = await getAuthUser();
  if (!user) return false;
  const { count, error } = await supabase
    .from("chantiers")
    .select("id", { count: "exact", head: true })
    .eq("artisan_id", user.id);
  if (error) {
    console.warn("[chantiers] hasAnyChantier", error.message);
    return false;
  }
  return (count ?? 0) > 0;
}

export const CHANTIER_STATUS_COLOR = {
  "En cours": "#FF9500",
  "À venir": "#007AFF",
  Terminé: "#34C759",
  "En retard": "#FF3B30",
} as Record<ChantierStatus, string>;

/** Libellés étendus pour l’UI carte (ex. En retard). */
export const CHANTIER_STATUS_COLOR_EXTENDED: Record<string, string> = {
  ...CHANTIER_STATUS_COLOR,
  "En retard": "#FF3B30",
};