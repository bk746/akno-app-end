import { api } from "../lib/accountApi";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getAuthUser, supabase } from "../lib/supabase";
import {
  CHANTIER_NOTES_MAX,
  chantierLinkedDocIds,
  decodeChantierMeta,
  encodeChantierMetaNotes,
} from "./chantierMeta";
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
import { peekSessionUserId } from "../lib/sessionUser";
import { fmtDate } from "../lib/intlCache";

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
  /** Devis lié (colonne `chantiers.devis_id`). */
  devisId?: string | null;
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

export type ChantierDocumentStatus =
  | "Signé"
  | "Payée"
  | "En attente"
  | "Brouillon"
  | "Refusé";

export type ChantierDocumentKind = "devis" | "facture";

export type ChantierDocument = {
  id: string;
  title: string;
  amount: number;
  date: string;
  status: ChantierDocumentStatus;
  /** Absent sur les anciens caches locaux. */
  kind?: ChantierDocumentKind;
  numero?: string | null;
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
  return fmtDate(new Date(`${iso}T12:00:00`), "fr-FR", {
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
    devisId:
      typeof raw.devisId === "string" && raw.devisId.trim()
        ? raw.devisId
        : null,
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

export type ChantierSaveError = { message: string; at: number };

type ChantiersContextValue = {
  chantiers: Chantier[];
  /** Premier chargement Supabase terminé. */
  chantiersLoaded: boolean;
  /** Dernier échec d'enregistrement (message pour l'artisan). */
  saveError: ChantierSaveError | null;
  clearSaveError: () => void;
  /** Envoi d'un lot de photos avec le détail des échecs. */
  addPhotosWithReport: (
    chantierId: string,
    files: File[],
    phase: ChantierPhotoPhase,
  ) => Promise<PhotoBatchReport>;
  /** Lie un devis ou une facture existant au chantier (enregistré en base). */
  linkChantierDocument: (
    chantierId: string,
    doc: { kind: ChantierDocumentKind; id: string },
  ) => Promise<"ok" | "failed" | "too_long">;
  unlinkChantierDocument: (
    chantierId: string,
    doc: { kind: ChantierDocumentKind; id: string },
  ) => Promise<boolean>;
  /** Relit les devis et factures liés d'un chantier. */
  refreshChantierDocuments: (chantierId: string) => Promise<void>;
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
  /** Recharge seulement si la dernière synchro a plus de 60 s. */
  refreshChantiersIfStale: () => Promise<void>;
  /** Décale la date de fin (+N jours ou nouvelle date) et journalise. */
  extendChantier: (
    chantierId: string,
    change: { days: number } | { endDate: string },
  ) => Promise<boolean>;
  /** Met à jour les champs éditables d'un chantier (enregistré en base). */
  updateChantier: (
    chantierId: string,
    patch: ChantierEditPatch,
  ) => Promise<boolean>;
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
  deleteChantier: (chantierId: string) => Promise<boolean>;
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
  devisId?: string | null;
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

/** Contrainte chantiers_status_check : upcoming | in_progress | done. */
export function uiStatusToDb(status: ChantierStatusInput): string {
  if (status === "À venir") return "upcoming";
  if (status === "Terminé") return "done";
  return "in_progress";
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

  // AD-51 · Limite Lite « 1 chantier actif » vérifiée côté serveur (forfait lu en base).
  if (uiStatusToDb(input.status) !== "done") {
    const guard = await api("/api/account", { action: "chantier_guard" });
    if (guard.status === 403 && guard.error === "limite_chantiers") {
      return { ok: false, error: "limite_chantiers" };
    }
  }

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
): Promise<Map<string, string[]> | null> {
  const map = new Map<string, string[]>();
  const { data, error } = await supabase
    .from("chantier_employes")
    .select("chantier_id, employe_id")
    .eq("artisan_id", artisanId);
  if (error) {
    console.warn("[chantiers] chantier_employes", error.message);
    return null;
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
): Promise<boolean> {
  const { error: delErr } = await supabase
    .from("chantier_employes")
    .delete()
    .eq("chantier_id", chantierId)
    .eq("artisan_id", artisanId);
  if (delErr) {
    console.warn("[chantiers] sync delete", delErr.message);
    return false;
  }
  if (employeIds.length === 0) return true;
  const rows = employeIds.map((employe_id) => ({
    chantier_id: chantierId,
    employe_id,
    artisan_id: artisanId,
  }));
  const { error: insErr } = await supabase
    .from("chantier_employes")
    .insert(rows);
  if (insErr) {
    console.warn("[chantiers] sync insert", insErr.message);
    return false;
  }
  return true;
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
    devisId:
      row.devis_id === null || row.devis_id === undefined
        ? null
        : String(row.devis_id),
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

/**
 * Compression JPEG. Ne lève jamais : si le décodage échoue (format non lu par
 * le navigateur), renvoie le fichier d'origine s'il est déjà un JPEG, sinon
 * `null` (photo comptée en échec, sans exception non rattrapée).
 */
export async function compressImageFile(file: File): Promise<Blob | null> {
  try {
    return await compressImageFileUnsafe(file);
  } catch (err) {
    console.warn("[chantiers] compression photo", err);
    return /jpe?g$/i.test(file.type) && file.size > 0 ? file : null;
  }
}

async function compressImageFileUnsafe(file: File): Promise<Blob> {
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
  try {
    const { error } = await supabase.storage.from(CHANTIERS_BUCKET).remove(paths);
    if (error) console.warn("[chantiers] storage remove", error.message);
  } catch (err) {
    console.warn("[chantiers] storage remove", err);
  }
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
  if (photoRes.error || journalRes.error) {
    console.warn(
      "[chantiers] media",
      photoRes.error?.message ?? journalRes.error?.message,
    );
    // Pas d'entrée : la fusion garde les photos et notes déjà affichées.
    return new Map();
  }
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

/**
 * Suppressions en cours d'envoi : un rafraîchissement lancé avant la fin du
 * DELETE ne doit pas faire réapparaître le chantier (« il revient »).
 */
const deletingChantierIds = new Set<string>();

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

export type RemoteMergeExtras = {
  /** `false` : l'équipe n'a pas pu être lue, on garde l'équipe locale. */
  equipeOk?: boolean;
  /** `null` : documents non lus (erreur), on garde ceux déjà affichés. */
  documents?: Map<string, ChantierDocument[]> | null;
};

function mergeRemoteChantiers(
  remote: Chantier[],
  prev: Chantier[],
  media: Map<string, ChantierMediaBundle>,
  pointages: Map<string, ChantierPointage[]>,
  checklist: Map<string, ChantierChecklistItem[]>,
  extras: RemoteMergeExtras = {},
): Chantier[] {
  const prevById = new Map(prev.map((c) => [c.id, c]));
  const equipeOk = extras.equipeOk !== false;
  const docs = extras.documents;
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
    const equipe = equipeOk ? r.equipe : (p?.equipe ?? r.equipe);
    return withCompatFields({
      ...r,
      equipe,
      employeeIds: equipe,
      photos,
      journal: m?.journal ?? p?.journal ?? [],
      pointages: pointages.get(r.id) ?? p?.pointages ?? [],
      checklist: checklist.get(r.id) ?? p?.checklist ?? [],
      history: p?.history ?? r.history ?? [],
      documents: docs
        ? (docs.get(r.id) ?? [])
        : (p?.documents ?? r.documents ?? []),
      favori: p?.favori ?? r.favori,
    });
  });
}

export function reconcileChantiersWithRemote(
  remote: Chantier[],
  prev: Chantier[],
  media: Map<string, ChantierMediaBundle>,
  pointages: Map<string, ChantierPointage[]>,
  checklist: Map<string, ChantierChecklistItem[]>,
  extras: RemoteMergeExtras = {},
): Chantier[] {
  const merged = mergeRemoteChantiers(
    deletingChantierIds.size > 0
      ? remote.filter((c) => !deletingChantierIds.has(c.id))
      : remote,
    prev,
    media,
    pointages,
    checklist,
    extras,
  );
  const mergedIds = new Set(merged.map((c) => c.id));
  const pending = prev.filter(
    (c) => pendingCreateChantierIds.has(c.id) && !mergedIds.has(c.id),
  );
  return dedupeChantiersById([...merged, ...pending]);
}

export const CHANTIER_SELECT_COLUMNS =
  "id, title, client_nom, client_telephone, address, lat, lng, status, notes, start_date, end_date, statut_id, rapport_envoye_at, devis_id";

export type ChantiersRemoteFetch =
  | { ok: true; list: Chantier[]; equipeOk: boolean }
  | { ok: false; reason: "no_user" | "error" };

/**
 * Lecture Supabase. Une erreur (réseau, 400…) renvoie `ok: false` : l'appelant
 * garde la liste locale au lieu de la remplacer par une liste vide.
 */
export async function fetchChantiersFromSupabase(): Promise<ChantiersRemoteFetch> {
  try {
    const user = await getAuthUser();
    if (!user) return { ok: false, reason: "no_user" };
    const [chantierRes, equipeMap] = await Promise.all([
      supabase
        .from("chantiers")
        .select(CHANTIER_SELECT_COLUMNS)
        .eq("artisan_id", user.id)
        .order("created_at", { ascending: false }),
      fetchChantierEquipeMap(user.id),
    ]);
    const { data, error } = chantierRes;
    if (error || !Array.isArray(data)) {
      console.warn("[chantiers] fetch", error?.message ?? "no data");
      return { ok: false, reason: "error" };
    }
    return {
      ok: true,
      equipeOk: equipeMap !== null,
      list: data.map((r) => {
        const id = String((r as { id: string }).id);
        return mapChantierFromDb(
          r as Record<string, unknown>,
          equipeMap?.get(id) ?? [],
        );
      }),
    };
  } catch (err) {
    console.warn("[chantiers] fetch", err);
    return { ok: false, reason: "error" };
  }
}

/* ------------------------------------------------------------------ */
/* Devis et factures liés                                              */
/* ------------------------------------------------------------------ */

type DevisDocRow = {
  id: string;
  numero: string | null;
  objet: string | null;
  client_nom: string | null;
  total_ttc: number | string | null;
  statut: string | null;
  signe_le: string | null;
  envoye_le: string | null;
  created_at: string | null;
  parent_id: string | null;
};

type FactureDocRow = {
  id: string;
  numero: string | null;
  type: string | null;
  statut: string | null;
  objet: string | null;
  client_nom: string | null;
  total_ttc: number | string | null;
  date_emission: string | null;
  created_at: string | null;
  payee_le: string | null;
  devis_id: string | null;
};

const DEVIS_DOC_COLUMNS =
  "id, numero, objet, client_nom, total_ttc, statut, signe_le, envoye_le, created_at, parent_id";
const FACTURE_DOC_COLUMNS =
  "id, numero, type, statut, objet, client_nom, total_ttc, date_emission, created_at, payee_le, devis_id";

function devisDocStatus(r: DevisDocRow): ChantierDocumentStatus {
  const s = (r.statut ?? "").toLowerCase();
  if (r.signe_le || s === "val" || s === "accepte") return "Signé";
  if (s === "ref" || s === "refuse" || s === "perdu") return "Refusé";
  if (s === "brouillon") return "Brouillon";
  return "En attente";
}

function factureDocStatus(r: FactureDocRow): ChantierDocumentStatus {
  const s = (r.statut ?? "").toLowerCase();
  if (r.payee_le || s === "payee") return "Payée";
  if (s === "brouillon" || !r.numero) return "Brouillon";
  return "En attente";
}

const FACTURE_TYPE_LABEL: Record<string, string> = {
  acompte: "Facture d'acompte",
  situation: "Facture de situation",
  solde: "Facture de solde",
  avoir: "Avoir",
};

export function chantierDocumentFromDevisRow(r: DevisDocRow): ChantierDocument {
  const label = r.parent_id ? "Avenant" : "Devis";
  return {
    id: String(r.id),
    kind: "devis",
    numero: r.numero,
    title: r.numero ? `${label} ${r.numero}` : label,
    amount: Number(r.total_ttc) || 0,
    date: String(r.envoye_le ?? r.created_at ?? ""),
    status: devisDocStatus(r),
  };
}

export function chantierDocumentFromFactureRow(
  r: FactureDocRow,
): ChantierDocument {
  const label = FACTURE_TYPE_LABEL[r.type ?? ""] ?? "Facture";
  return {
    id: String(r.id),
    kind: "facture",
    numero: r.numero,
    title: r.numero ? `${label} ${r.numero}` : `${label} (brouillon)`,
    amount: Number(r.total_ttc) || 0,
    date: String(r.date_emission ?? r.created_at ?? ""),
    status: factureDocStatus(r),
  };
}

function docTime(d: ChantierDocument): number {
  const t = Date.parse(d.date);
  return Number.isNaN(t) ? 0 : t;
}

/**
 * Documents par chantier : devis liés (colonne `devis_id` + métadonnées) et
 * leurs avenants, factures rattachées à ces devis (`factures.devis_id`) et
 * factures liées à la main. `null` si la lecture échoue.
 */
export async function fetchChantierDocumentsMap(
  artisanId: string,
  chantiers: { id: string; notes?: string | null; devisId?: string | null }[],
): Promise<Map<string, ChantierDocument[]> | null> {
  const out = new Map<string, ChantierDocument[]>();
  const linked = new Map<string, { devisIds: string[]; factureIds: string[] }>();
  const allDevis = new Set<string>();
  const allFactures = new Set<string>();
  for (const c of chantiers) {
    const ids = chantierLinkedDocIds(c);
    linked.set(c.id, ids);
    ids.devisIds.forEach((id) => allDevis.add(id));
    ids.factureIds.forEach((id) => allFactures.add(id));
    out.set(c.id, []);
  }
  if (allDevis.size === 0 && allFactures.size === 0) return out;
  try {
    const devisIds = [...allDevis];
    const [devisRes, avenantRes] = await Promise.all([
      devisIds.length
        ? supabase
            .from("devis")
            .select(DEVIS_DOC_COLUMNS)
            .eq("artisan_id", artisanId)
            .in("id", devisIds)
        : Promise.resolve({ data: [] as DevisDocRow[], error: null }),
      devisIds.length
        ? supabase
            .from("devis")
            .select(DEVIS_DOC_COLUMNS)
            .eq("artisan_id", artisanId)
            .in("parent_id", devisIds)
        : Promise.resolve({ data: [] as DevisDocRow[], error: null }),
    ]);
    if (devisRes.error || avenantRes.error) {
      console.warn(
        "[chantiers] documents devis",
        devisRes.error?.message ?? avenantRes.error?.message,
      );
      return null;
    }
    const devisRows = new Map<string, DevisDocRow>();
    for (const r of [
      ...((devisRes.data ?? []) as DevisDocRow[]),
      ...((avenantRes.data ?? []) as DevisDocRow[]),
    ]) {
      devisRows.set(String(r.id), r);
    }
    const devisWithAvenants = [...new Set([...devisIds, ...devisRows.keys()])];
    const factureIds = [...allFactures];
    const [byDevisRes, byIdRes] = await Promise.all([
      devisWithAvenants.length
        ? supabase
            .from("factures")
            .select(FACTURE_DOC_COLUMNS)
            .eq("artisan_id", artisanId)
            .in("devis_id", devisWithAvenants)
        : Promise.resolve({ data: [] as FactureDocRow[], error: null }),
      factureIds.length
        ? supabase
            .from("factures")
            .select(FACTURE_DOC_COLUMNS)
            .eq("artisan_id", artisanId)
            .in("id", factureIds)
        : Promise.resolve({ data: [] as FactureDocRow[], error: null }),
    ]);
    if (byDevisRes.error || byIdRes.error) {
      console.warn(
        "[chantiers] documents factures",
        byDevisRes.error?.message ?? byIdRes.error?.message,
      );
      return null;
    }
    const factureRows = new Map<string, FactureDocRow>();
    for (const r of [
      ...((byDevisRes.data ?? []) as FactureDocRow[]),
      ...((byIdRes.data ?? []) as FactureDocRow[]),
    ]) {
      factureRows.set(String(r.id), r);
    }
    for (const c of chantiers) {
      const ids = linked.get(c.id)!;
      const devisSet = new Set(ids.devisIds);
      for (const r of devisRows.values()) {
        if (r.parent_id && devisSet.has(r.parent_id)) devisSet.add(String(r.id));
      }
      const devisDocs = [...devisSet]
        .map((id) => devisRows.get(id))
        .filter((r): r is DevisDocRow => Boolean(r))
        .map(chantierDocumentFromDevisRow)
        .sort((a, b) => docTime(a) - docTime(b));
      const factureSet = new Set(ids.factureIds);
      const factureDocs = [...factureRows.values()]
        .filter(
          (r) =>
            factureSet.has(String(r.id)) ||
            (r.devis_id != null && devisSet.has(r.devis_id)),
        )
        .map(chantierDocumentFromFactureRow)
        .sort((a, b) => docTime(a) - docTime(b));
      out.set(c.id, [...devisDocs, ...factureDocs]);
    }
    return out;
  } catch (err) {
    console.warn("[chantiers] documents", err);
    return null;
  }
}

export type LinkableChantierDocument = ChantierDocument & {
  kind: ChantierDocumentKind;
  clientNom: string;
  objet: string;
};

/** Devis et factures de l'artisan, pour le sélecteur « Lier un document ». */
export async function listLinkableChantierDocuments(): Promise<
  LinkableChantierDocument[] | null
> {
  try {
    const user = await getAuthUser();
    if (!user) return null;
    const [devisRes, factureRes] = await Promise.all([
      supabase
        .from("devis")
        .select(DEVIS_DOC_COLUMNS)
        .eq("artisan_id", user.id)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("factures")
        .select(FACTURE_DOC_COLUMNS)
        .eq("artisan_id", user.id)
        .order("created_at", { ascending: false })
        .limit(200),
    ]);
    if (devisRes.error || factureRes.error) {
      console.warn(
        "[chantiers] documents à lier",
        devisRes.error?.message ?? factureRes.error?.message,
      );
      return null;
    }
    const devis = ((devisRes.data ?? []) as DevisDocRow[]).map((r) => ({
      ...chantierDocumentFromDevisRow(r),
      kind: "devis" as const,
      clientNom: (r.client_nom ?? "").trim(),
      objet: (r.objet ?? "").trim(),
    }));
    const factures = ((factureRes.data ?? []) as FactureDocRow[]).map((r) => ({
      ...chantierDocumentFromFactureRow(r),
      kind: "facture" as const,
      clientNom: (r.client_nom ?? "").trim(),
      objet: (r.objet ?? "").trim(),
    }));
    return [...devis, ...factures];
  } catch (err) {
    console.warn("[chantiers] documents à lier", err);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Écritures Supabase (avec contrôle d'erreur)                         */
/* ------------------------------------------------------------------ */

export type RemoteWriteResult = { ok: true } | { ok: false; error: string };

/** Champs du formulaire → colonnes exactes de `chantiers`. */
export function chantierPatchToDbRow(
  patch: ChantierEditPatch,
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (patch.title !== undefined) row.title = patch.title.trim() || "Chantier";
  if (patch.client !== undefined) row.client_nom = patch.client.trim() || null;
  if (patch.phone !== undefined) row.client_telephone = patch.phone.trim() || null;
  if (patch.adresse !== undefined) row.address = patch.adresse.trim() || null;
  const hasLat = patch.lat !== undefined;
  const hasLng = patch.lng !== undefined;
  if (hasLat || hasLng) {
    const lat = patch.lat ?? null;
    const lng = patch.lng ?? null;
    const empty =
      lat === null || lng === null || (lat === 0 && lng === 0) ||
      !Number.isFinite(lat) || !Number.isFinite(lng);
    if (hasLat) row.lat = empty ? null : lat;
    if (hasLng) row.lng = empty ? null : lng;
  }
  if (patch.startDate !== undefined) row.start_date = patch.startDate || null;
  if (patch.endDate !== undefined) row.end_date = patch.endDate || null;
  if (patch.notes !== undefined) row.notes = patch.notes.trim() || null;
  if (patch.status !== undefined) row.status = uiStatusToDb(patch.status);
  if (patch.statutId !== undefined) row.statut_id = patch.statutId ?? null;
  if (patch.devisId !== undefined) row.devis_id = patch.devisId || null;
  return row;
}

export async function updateChantierRemote(
  chantierId: string,
  row: Record<string, unknown>,
): Promise<RemoteWriteResult> {
  if (Object.keys(row).length === 0) return { ok: true };
  try {
    const user = await getAuthUser();
    if (!user) return { ok: false, error: "Non authentifié." };
    const { data, error } = await supabase
      .from("chantiers")
      .update(row)
      .eq("id", chantierId)
      .eq("artisan_id", user.id)
      .select("id");
    if (error) {
      console.warn("[chantiers] update", error.message);
      return { ok: false, error: error.message };
    }
    if (Array.isArray(data) && data.length === 0) {
      return { ok: false, error: "Chantier introuvable." };
    }
    return { ok: true };
  } catch (err) {
    console.warn("[chantiers] update", err);
    return { ok: false, error: "network" };
  }
}

/** Attend une promesse au plus `ms` ms (lecture facultative qui ne doit jamais bloquer la suppression). */
async function withTimeout<T>(p: PromiseLike<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(p),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Suppression : la ligne `chantiers` est supprimée EN PREMIER (cascade
 * photos/journal/checklist/pointages/équipe). La lecture des fichiers à
 * nettoyer (photos, notes, dossier Storage) est facultative et bornée dans le
 * temps : elle ne peut ni bloquer ni faire échouer la suppression. Le bucket
 * est nettoyé ensuite, en meilleur effort.
 */
export async function deleteChantierRemote(
  chantierId: string,
  knownPaths: string[] = [],
): Promise<RemoteWriteResult & { removedPaths?: string[] }> {
  try {
    let user = await getAuthUser().catch(() => null);
    if (!user) user = (await supabase.auth.getSession()).data.session?.user ?? null;
    if (!user) return { ok: false, error: "Non authentifié." };
    const paths = new Set(knownPaths.filter(Boolean));
    // Lecture facultative (bornée à 4 s) des fichiers à effacer du Storage.
    await withTimeout(
      (async () => {
        const [photoRes, journalRes] = await Promise.all([
          supabase
            .from("chantier_photos")
            .select("path")
            .eq("chantier_id", chantierId)
            .eq("artisan_id", user.id),
          supabase
            .from("chantier_journal")
            .select("photo_path")
            .eq("chantier_id", chantierId)
            .eq("artisan_id", user.id),
        ]);
        for (const r of (photoRes.data ?? []) as { path: string | null }[]) {
          if (r.path) paths.add(r.path);
        }
        for (const r of (journalRes.data ?? []) as { photo_path: string | null }[]) {
          if (r.photo_path) paths.add(r.photo_path);
        }
        const folder = `${user.id}/${chantierId}`;
        const { data: listed } = await supabase.storage
          .from(CHANTIERS_BUCKET)
          .list(folder, { limit: 1000 });
        for (const f of (listed ?? []) as { name?: string }[]) {
          if (f.name) paths.add(`${folder}/${f.name}`);
        }
      })(),
      4000,
      undefined,
    );
    const runDelete = () =>
      supabase
        .from("chantiers")
        .delete()
        .eq("id", chantierId)
        .eq("artisan_id", user.id)
        .select("id");
    let { data, error } = await runDelete();
    if (error && !error.code) {
      // Erreur réseau (pas de code Postgres) : une seule nouvelle tentative.
      ({ data, error } = await runDelete());
    }
    if (error) {
      console.warn("[chantiers] delete", error.message);
      return { ok: false, error: error.message };
    }
    if (Array.isArray(data) && data.length === 0) {
      // Aucune ligne supprimée : si le chantier n'existe plus (supprimé depuis
      // un autre appareil), c'est un succès ; sinon la base l'a refusé.
      const { data: still, error: checkErr } = await supabase
        .from("chantiers")
        .select("id")
        .eq("id", chantierId)
        .eq("artisan_id", user.id)
        .maybeSingle();
      if (checkErr || still) {
        return { ok: false, error: "Suppression refusée par la base." };
      }
    }
    const own = [...paths].filter((p) => p.startsWith(`${user.id}/`));
    await removeStoragePaths(own);
    return { ok: true, removedPaths: own };
  } catch (err) {
    console.warn("[chantiers] delete", err);
    return { ok: false, error: "network" };
  }
}

export type LinkChantierDocumentResult =
  | { ok: true; notes: string; devisId: string | null }
  | { ok: false; error: "too_long" | "failed" };

/** Calcule et enregistre le lien d'un devis ou d'une facture avec un chantier. */
export async function linkChantierDocumentRemote(
  chantier: Pick<Chantier, "id" | "notes"> & { devisId?: string | null },
  doc: { kind: ChantierDocumentKind; id: string },
): Promise<LinkChantierDocumentResult> {
  const meta = decodeChantierMeta(chantier.notes);
  let devisId = chantier.devisId ?? null;
  const row: Record<string, unknown> = {};
  if (doc.kind === "devis") {
    if (!devisId) {
      devisId = doc.id;
      row.devis_id = doc.id;
      if (!meta.devisId) meta.devisId = doc.id;
    } else if (devisId !== doc.id) {
      meta.devisIds = [...new Set([...(meta.devisIds ?? []), doc.id])];
    }
  } else {
    meta.factureIds = [...new Set([...(meta.factureIds ?? []), doc.id])];
  }
  const notes = encodeChantierMetaNotes(chantier.notes, meta);
  if (notes.length > CHANTIER_NOTES_MAX) return { ok: false, error: "too_long" };
  if (notes !== (chantier.notes ?? "")) row.notes = notes || null;
  const res = await updateChantierRemote(chantier.id, row);
  if (!res.ok) return { ok: false, error: "failed" };
  return { ok: true, notes, devisId };
}

/** Retire un document lié (colonne et/ou métadonnées). */
export async function unlinkChantierDocumentRemote(
  chantier: Pick<Chantier, "id" | "notes"> & { devisId?: string | null },
  doc: { kind: ChantierDocumentKind; id: string },
): Promise<LinkChantierDocumentResult> {
  const meta = decodeChantierMeta(chantier.notes);
  let devisId = chantier.devisId ?? null;
  const row: Record<string, unknown> = {};
  if (doc.kind === "devis") {
    if (devisId === doc.id) {
      devisId = null;
      row.devis_id = null;
    }
    if (meta.devisId === doc.id) delete meta.devisId;
    meta.devisIds = (meta.devisIds ?? []).filter((id) => id !== doc.id);
  } else {
    meta.factureIds = (meta.factureIds ?? []).filter((id) => id !== doc.id);
  }
  const notes = encodeChantierMetaNotes(chantier.notes, meta);
  if (notes !== (chantier.notes ?? "")) row.notes = notes || null;
  const res = await updateChantierRemote(chantier.id, row);
  if (!res.ok) return { ok: false, error: "failed" };
  return { ok: true, notes, devisId };
}

export type PhotoBatchReport = {
  result: AddPhotosResult;
  total: number;
  uploaded: ChantierPhoto[];
  failed: number;
};

/** Message clair pour un lot de photos partiellement envoyé. */
export function photoUploadFailureMessage(failed: number, total: number): string {
  if (failed <= 0) return "";
  if (failed >= total) {
    return total > 1
      ? "Aucune photo envoyée, réessaie."
      : "Envoi impossible, réessaie.";
  }
  return failed > 1
    ? `${failed} photos sur ${total} non envoyées, réessaie.`
    : `1 photo sur ${total} non envoyée, réessaie.`;
}

/**
 * Envoi d'un lot : chaque photo est traitée seule (compression, Storage,
 * ligne `chantier_photos`). Une erreur n'arrête pas les suivantes.
 */
export async function uploadChantierPhotoBatch(
  artisanId: string,
  chantierId: string,
  files: File[],
  phase: ChantierPhotoPhase,
): Promise<PhotoBatchReport> {
  const uploaded: ChantierPhoto[] = [];
  let failed = 0;
  for (const file of files) {
    try {
      const blob = await compressImageFile(file);
      if (!blob) {
        failed++;
        continue;
      }
      const up = await uploadChantierImage(artisanId, chantierId, blob);
      if (!up.ok) {
        failed++;
        continue;
      }
      const { error } = await supabase.from("chantier_photos").insert({
        id: up.id,
        chantier_id: chantierId,
        artisan_id: artisanId,
        path: up.path,
        phase,
      });
      if (error) {
        await removeStoragePaths([up.path]);
        failed++;
        continue;
      }
      const url = (await signedUrlForPath(up.path)) ?? "";
      uploaded.push({
        id: up.id,
        date: new Date().toISOString(),
        dataUrl: url,
        path: up.path,
        phase,
      });
    } catch (err) {
      console.warn("[chantiers] photo", err);
      failed++;
    }
  }
  return {
    result: failed > 0 ? "upload_failed" : "ok",
    total: files.length,
    uploaded,
    failed,
  };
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

/** AD-56 · compte déjà synchronisé une fois : au retour sur l'onglet, pas d'attente avant l'état vide. */
let chantiersLoadedUid = "";

type ChantiersRemoteBundle = {
  uid: string;
  remote: Chantier[];
  equipeOk: boolean;
  media: Awaited<ReturnType<typeof fetchChantierMedia>>;
  pointagesMap: Awaited<ReturnType<typeof fetchChantierPointagesMap>>;
  checklistMap: Awaited<ReturnType<typeof fetchChantierChecklistMap>>;
  documentsMap: Awaited<ReturnType<typeof fetchChantierDocumentsMap>>;
};

/** Lecture complète des chantiers (liste, médias, pointages, checklists, documents). null = échec. */
async function loadChantiersRemoteBundle(): Promise<ChantiersRemoteBundle | null> {
  const localSnapshot = readStorage();
  const fetched = await fetchChantiersFromSupabase();
  if (!fetched.ok) return null;
  const remote = fetched.list;
  const user = await getAuthUser();
  if (!user) return null;
  const remoteIds = new Set(remote.map((c) => c.id));
  await migrateLocalMediaToSupabase(user.id, localSnapshot, remoteIds);
  const ids = remote.map((c) => c.id);
  const [media, pointagesMap, checklistMap, documentsMap] = await Promise.all([
    fetchChantierMedia(user.id, ids),
    fetchChantierPointagesMap(user.id, ids),
    fetchChantierChecklistMap(user.id, ids),
    fetchChantierDocumentsMap(user.id, remote),
  ]);
  return {
    uid: user.id,
    remote,
    equipeOk: fetched.equipeOk,
    media,
    pointagesMap,
    checklistMap,
    documentsMap,
  };
}

function reconcileWithBundle(b: ChantiersRemoteBundle, prev: Chantier[]): Chantier[] {
  return reconcileChantiersWithRemote(
    b.remote,
    prev,
    b.media,
    b.pointagesMap,
    b.checklistMap,
    { equipeOk: b.equipeOk, documents: b.documentsMap },
  );
}

/** AD-67 · résultat du préchargement de lancement, consommé une seule fois (60 s max). */
let bootChantiersBundle: { at: number; bundle: ChantiersRemoteBundle } | null = null;
/** Le provider a déjà lancé sa propre synchro : le préchargement ne doit plus rien écrire. */
let chantiersProviderSynced = false;

function takeBootChantiersBundle(): ChantiersRemoteBundle | null {
  const b = bootChantiersBundle;
  bootChantiersBundle = null;
  if (!b || Date.now() - b.at > 60_000) return null;
  if (b.bundle.uid !== peekSessionUserId()) return null;
  return b.bundle;
}

/**
 * AD-67 · Préchargement pendant l'écran de lancement : chantiers à jour écrits dans le cache local,
 * l'onglet Chantier s'ouvre déjà rempli. Ne lève jamais d'exception.
 */
export async function prefetchChantiers(): Promise<void> {
  try {
    if (chantiersProviderSynced) return;
    const bundle = await loadChantiersRemoteBundle();
    if (!bundle || chantiersProviderSynced) return;
    writeStorage(dedupeChantiersById(reconcileWithBundle(bundle, readStorage())));
    bootChantiersBundle = { at: Date.now(), bundle };
    chantiersLoadedUid = bundle.uid;
  } catch (err) {
    console.warn("[chantiers] prefetch", err);
  }
}

/** AD-105 · état partagé entre montages (changement d'onglet, Chantier ↔ Clients) : pas de relecture
    du cache ni de nouvelle synchro Supabase à chaque retour sur l'onglet. */
const CHANTIERS_STALE_MS = 60_000;
let sharedChantiers: { uid: string; list: Chantier[] } | null = null;
let lastRemoteSync = { uid: "", at: 0 };

function chantiersAreFresh(): boolean {
  const uid = peekSessionUserId();
  return Boolean(uid) && lastRemoteSync.uid === uid && Date.now() - lastRemoteSync.at < CHANTIERS_STALE_MS;
}

function useChantiersState(): ChantiersContextValue {
  const [rawChantiers, setChantiers] = useState<Chantier[]>(() => {
    const uid = peekSessionUserId();
    if (sharedChantiers && uid && sharedChantiers.uid === uid) return sharedChantiers.list;
    return readStorage();
  });
  const [chantiersLoaded, setChantiersLoaded] = useState(() => {
    const uid = peekSessionUserId();
    return Boolean(uid) && chantiersLoadedUid === uid;
  });
  const [saveError, setSaveError] = useState<ChantierSaveError | null>(null);
  const chantiersRef = useRef(rawChantiers);
  chantiersRef.current = rawChantiers;

  useEffect(() => {
    sharedChantiers = { uid: peekSessionUserId(), list: rawChantiers };
    // Écriture du cache appareil regroupée (évite un JSON.stringify complet à chaque modification).
    const uid = peekSessionUserId();
    pendingWriteRef.current = { uid };
    const t = window.setTimeout(() => {
      pendingWriteRef.current = null;
      // Jamais d'écriture après une déconnexion (le cache a été vidé pour le compte suivant).
      if (!uid || peekSessionUserId() === uid) writeStorage(dedupeChantiersById(rawChantiers));
    }, 400);
    return () => window.clearTimeout(t);
  }, [rawChantiers]);

  const pendingWriteRef = useRef<{ uid: string } | null>(null);
  useEffect(() => {
    const flush = () => {
      const pending = pendingWriteRef.current;
      if (!pending) return;
      pendingWriteRef.current = null;
      if (!pending.uid || peekSessionUserId() === pending.uid) writeStorage(dedupeChantiersById(chantiersRef.current));
    };
    // App mise en arrière-plan : écriture en attente faite tout de suite.
    const onHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", flush);
      // Démontage (changement d'onglet) : idem.
      flush();
    };
  }, []);

  const refreshChantiersFromSupabase = useCallback(async () => {
    try {
      // AD-67 · 1er passage : on réutilise le chargement fait pendant l'écran de lancement.
      chantiersProviderSynced = true;
      const bundle =
        takeBootChantiersBundle() ?? (await loadChantiersRemoteBundle());
      // Erreur réseau / Supabase ou session absente : on ne touche ni à la
      // liste affichée ni au cache localStorage.
      if (!bundle) return;
      lastRemoteSync = { uid: bundle.uid, at: Date.now() };
      setChantiers((prev) => reconcileWithBundle(bundle, prev));
    } catch (err) {
      console.warn("[chantiers] refresh", err);
    } finally {
      chantiersLoadedUid = peekSessionUserId();
      setChantiersLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (chantiersAreFresh()) {
      setChantiersLoaded(true);
      return;
    }
    void refreshChantiersFromSupabase();
  }, [refreshChantiersFromSupabase]);

  /** Revalidation silencieuse seulement si la dernière synchro a plus de 60 s. */
  const refreshChantiersIfStale = useCallback(async () => {
    if (chantiersAreFresh()) return;
    await refreshChantiersFromSupabase();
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
      return (await addPhotosWithReport(chantierId, files, phase)).result;
    },
    [],
  );

  const addPhotosWithReport = useCallback(
    async (
      chantierId: string,
      files: File[],
      phase: ChantierPhotoPhase,
    ): Promise<PhotoBatchReport> => {
      if (files.length === 0) {
        return { result: "ok", total: 0, uploaded: [], failed: 0 };
      }
      let user: Awaited<ReturnType<typeof getAuthUser>> = null;
      try {
        user = await getAuthUser();
      } catch {
        user = null;
      }
      if (!user) {
        return {
          result: "upload_failed",
          total: files.length,
          uploaded: [],
          failed: files.length,
        };
      }
      const report = await uploadChantierPhotoBatch(
        user.id,
        chantierId,
        files,
        phase,
      );
      const created = report.uploaded;
      if (created.length === 0) return report;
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
      return report;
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

  const reportSaveError = useCallback((message: string) => {
    setSaveError({ message, at: Date.now() });
  }, []);

  const clearSaveError = useCallback(() => setSaveError(null), []);

  /** Remet les champs d'un chantier tels qu'ils étaient avant l'échec. */
  const rollbackChantier = useCallback(
    (snapshot: Chantier, keys: (keyof Chantier)[]) => {
      setChantiers((prev) =>
        prev.map((c) => {
          if (c.id !== snapshot.id) return c;
          const restored: Partial<Chantier> = {};
          for (const k of keys) {
            (restored as Record<string, unknown>)[k] = snapshot[k];
          }
          return withCompatFields({ ...c, ...restored });
        }),
      );
    },
    [],
  );

  const extendChantier = useCallback(
    async (
      chantierId: string,
      change: { days: number } | { endDate: string },
    ): Promise<boolean> => {
      const snapshot = chantiersRef.current.find((c) => c.id === chantierId);
      if (!snapshot) return false;
      const oldEnd = parseDay(snapshot.endDate);
      const newEnd =
        "days" in change
          ? toIsoDay(oldEnd + change.days * DAY_MS + DAY_MS / 2)
          : change.endDate;
      if (
        !newEnd ||
        newEnd === snapshot.endDate ||
        Number.isNaN(parseDay(newEnd))
      ) {
        return true;
      }
      if (snapshot.startDate && newEnd < snapshot.startDate) {
        reportSaveError("La fin ne peut pas être avant le début du chantier.");
        return false;
      }
      const diff = Math.round((parseDay(newEnd) - oldEnd) / DAY_MS);
      const label = formatShortDay(newEnd);
      const text =
        diff > 0
          ? `+${diff} jour${diff > 1 ? "s" : ""}, fin le ${label}`
          : `${diff} jour${diff < -1 ? "s" : ""}, fin le ${label}`;
      setChantiers((prev) =>
        prev.map((c) =>
          c.id !== chantierId
            ? c
            : {
                ...c,
                endDate: newEnd,
                history: [
                  ...c.history,
                  { id: newPhotoId(), date: new Date().toISOString(), text },
                ],
              },
        ),
      );
      if (pendingCreateChantierIds.has(chantierId)) return true;
      const res = await updateChantierRemote(chantierId, { end_date: newEnd });
      if (!res.ok) {
        rollbackChantier(snapshot, ["endDate", "history"]);
        reportSaveError("Date de fin non enregistrée, vérifie ta connexion.");
        return false;
      }
      return true;
    },
    [reportSaveError, rollbackChantier],
  );

  const updateChantier = useCallback(
    async (chantierId: string, patch: ChantierEditPatch): Promise<boolean> => {
      const snapshot = chantiersRef.current.find((c) => c.id === chantierId);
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
      if (!snapshot || pendingCreateChantierIds.has(chantierId)) return true;
      const row = chantierPatchToDbRow(patch);
      // Passage à Terminé ou sortie de Terminé : date de fin réelle (garanties).
      const wasDone = getStatus(snapshot) === "Terminé";
      const willBeDone =
        patch.statutId !== undefined
          ? patch.statutId === STATUT_TERMINE_ID ||
            (patch.statutId == null && patch.status === "Terminé")
          : patch.status !== undefined
            ? patch.status === "Terminé"
            : wasDone;
      if (willBeDone && !wasDone) row.termine_at = new Date().toISOString();
      if (!willBeDone && wasDone) row.termine_at = null;
      const tasks: Promise<boolean>[] = [
        updateChantierRemote(chantierId, row).then((r) => r.ok),
      ];
      if (patch.equipe) {
        const equipe = patch.equipe;
        tasks.push(
          getAuthUser()
            .then((user) =>
              user ? syncChantierEmployes(user.id, chantierId, equipe) : false,
            )
            .catch(() => false),
        );
      }
      const results = await Promise.all(tasks);
      if (results.every(Boolean)) {
        if (patch.notes !== undefined || patch.devisId !== undefined) {
          void refreshChantierDocuments(chantierId);
        }
        return true;
      }
      const keys = [
        ...new Set([
          ...(Object.keys(patch) as (keyof Chantier)[]),
          "status",
          "address",
          "employeeIds",
        ] as (keyof Chantier)[]),
      ];
      rollbackChantier(snapshot, keys);
      reportSaveError("Modification non enregistrée, vérifie ta connexion.");
      return false;
    },
    [reportSaveError, rollbackChantier], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const refreshChantierDocuments = useCallback(async (chantierId: string) => {
    const c = chantiersRef.current.find((x) => x.id === chantierId);
    if (!c) return;
    const user = await getAuthUser().catch(() => null);
    if (!user) return;
    const map = await fetchChantierDocumentsMap(user.id, [c]);
    if (!map) return;
    const docs = map.get(chantierId) ?? [];
    setChantiers((prev) =>
      prev.map((x) => (x.id === chantierId ? { ...x, documents: docs } : x)),
    );
  }, []);

  const linkChantierDocument = useCallback(
    async (
      chantierId: string,
      doc: { kind: ChantierDocumentKind; id: string },
    ): Promise<"ok" | "failed" | "too_long"> => {
      const c = chantiersRef.current.find((x) => x.id === chantierId);
      if (!c || pendingCreateChantierIds.has(chantierId)) return "failed";
      const res = await linkChantierDocumentRemote(c, doc);
      if (!res.ok) {
        reportSaveError(
          res.error === "too_long"
            ? "Notes trop longues pour lier un document de plus."
            : "Lien non enregistré, vérifie ta connexion.",
        );
        return res.error;
      }
      setChantiers((prev) =>
        prev.map((x) =>
          x.id === chantierId
            ? { ...x, notes: res.notes, devisId: res.devisId }
            : x,
        ),
      );
      chantiersRef.current = chantiersRef.current.map((x) =>
        x.id === chantierId
          ? { ...x, notes: res.notes, devisId: res.devisId }
          : x,
      );
      await refreshChantierDocuments(chantierId);
      return "ok";
    },
    [refreshChantierDocuments, reportSaveError],
  );

  const unlinkChantierDocument = useCallback(
    async (
      chantierId: string,
      doc: { kind: ChantierDocumentKind; id: string },
    ): Promise<boolean> => {
      const c = chantiersRef.current.find((x) => x.id === chantierId);
      if (!c) return false;
      const res = await unlinkChantierDocumentRemote(c, doc);
      if (!res.ok) {
        reportSaveError("Lien non retiré, vérifie ta connexion.");
        return false;
      }
      chantiersRef.current = chantiersRef.current.map((x) =>
        x.id === chantierId
          ? { ...x, notes: res.notes, devisId: res.devisId }
          : x,
      );
      setChantiers((prev) =>
        prev.map((x) =>
          x.id === chantierId
            ? { ...x, notes: res.notes, devisId: res.devisId }
            : x,
        ),
      );
      await refreshChantierDocuments(chantierId);
      return true;
    },
    [refreshChantierDocuments, reportSaveError],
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
        if (!blob) return "upload_failed";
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

  const deleteChantier = useCallback(
    async (chantierId: string): Promise<boolean> => {
      const list = chantiersRef.current;
      const index = list.findIndex((c) => c.id === chantierId);
      const snapshot = index >= 0 ? list[index] : undefined;
      const remaining = list.filter((c) => c.id !== chantierId);
      // Cache local mis à jour tout de suite : même si l'app est fermée juste
      // après, le chantier supprimé ne revient pas depuis le localStorage.
      writeStorage(dedupeChantiersById(remaining));
      setChantiers((prev) => prev.filter((c) => c.id !== chantierId));
      if (!snapshot || pendingCreateChantierIds.has(chantierId)) return true;
      deletingChantierIds.add(chantierId);
      const knownPaths = [
        ...snapshot.photos.map((p) => p.path ?? ""),
        ...snapshot.journal.map((j) => j.photoPath ?? ""),
      ];
      const res = await deleteChantierRemote(chantierId, knownPaths);
      if (res.ok) {
        // On garde le marqueur un court instant : un rafraîchissement déjà en
        // vol (lancé avant le DELETE) ne doit pas réafficher le chantier.
        window.setTimeout(() => deletingChantierIds.delete(chantierId), 15000);
        return true;
      }
      deletingChantierIds.delete(chantierId);
      setChantiers((prev) => {
        if (prev.some((c) => c.id === chantierId)) return prev;
        const next = [...prev];
        next.splice(Math.min(index, next.length), 0, snapshot);
        return next;
      });
      reportSaveError(
        res.error === "network" || res.error === "Non authentifié."
          ? "Suppression impossible, vérifie ta connexion."
          : `Suppression impossible : ${res.error ?? "refusée"}`,
      );
      return false;
    },
    [reportSaveError],
  );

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
      if (!pendingCreateChantierIds.has(chantierId)) {
        void updateChantierRemote(chantierId, {
          status: uiStatusToDb("Terminé"),
          statut_id: STATUT_TERMINE_ID,
          termine_at: new Date().toISOString(),
        }).then((res) => {
          if (res.ok) return;
          rollbackChantier(target, ["status", "statutId", "progress", "history"]);
          reportSaveError("Statut non enregistré, vérifie ta connexion.");
        });
      }
      return "ok";
    },
    [rawChantiers, reportSaveError, rollbackChantier],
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
          void updateChantierRemote(chantierId, {
            statut_id: STATUT_TERMINE_ID,
          }).then((res) => {
            if (res.ok) return;
            rollbackChantier(target, ["statutId"]);
            reportSaveError("Statut non enregistré, vérifie ta connexion.");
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
      const patch: Record<string, unknown> = { statut_id: statutId };
      if (leavingDone) {
        patch.termine_at = null;
        patch.status = uiStatusToDb(
          nextStatus === "À venir" ? "À venir" : "En cours",
        );
      }
      if (!pendingCreateChantierIds.has(chantierId)) {
        void updateChantierRemote(chantierId, patch).then((res) => {
          if (res.ok) return;
          rollbackChantier(target, ["statutId", "status"]);
          reportSaveError("Statut non enregistré, vérifie ta connexion.");
        });
      }
      return "ok";
    },
    [markChantierDone, rawChantiers, reportSaveError, rollbackChantier],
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

  return useMemo(
    () => ({
      chantiers,
      chantiersLoaded,
      saveError,
      clearSaveError,
      addPhotos,
      addPhotosWithReport,
      linkChantierDocument,
      unlinkChantierDocument,
      refreshChantierDocuments,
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
      refreshChantiersIfStale,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chantiers, chantiersLoaded, saveError, clearSaveError, addPhotos, addPhotosWithReport, linkChantierDocument, unlinkChantierDocument, refreshChantierDocuments, updatePhotoPhase, addChantier, addChantierAsync, beginOptimisticChantier, discardOptimisticChantier, commitChantierToStore, refreshChantiersFromSupabase, extendChantier, markChantierDone, setChantierStatut, noteRapportEnvoye, updateChantier, addJournalEntry, deleteJournalEntry, deleteChantier, toggleChantierFavorite, savePointage, deletePointage, seedChantierDefaultChecklist, toggleChecklistItem, addChecklistItem, deleteChecklistItem, refreshChantiersIfStale],
  );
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