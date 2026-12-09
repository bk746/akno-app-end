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

const STORAGE_KEY = "akno-chantiers";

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
  lat: number;
  lng: number;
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
  /** Épinglé en tête de la liste Chantier. */
  favori?: boolean;
};

export type JournalEntry = {
  id: string;
  /** ISO 8601 (date et heure de la note) */
  date: string;
  text: string;
  /** Photo redimensionnée (data URL), optionnelle. */
  photo?: string;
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

export type ChantierPhoto = {
  id: string;
  /** ISO 8601 */
  date: string;
  dataUrl: string;
};

type ChantierInput = Omit<
  Chantier,
  "address" | "employeeIds" | "photos" | "documents" | "history" | "journal"
> &
  Partial<
    Pick<
      Chantier,
      "address" | "employeeIds" | "photos" | "documents" | "history" | "journal"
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
>;

/**
 * Statut calculé : Terminé reste Terminé ; sinon À venir (avant le début),
 * En cours (du début à la fin incluse), En retard (fin dépassée).
 */
export function getStatus(c: DatedChantier): ChantierStatus {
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
      if (typeof p.dataUrl === "string" && p.dataUrl.length > 0) {
        return [
          {
            id: p.id ?? newPhotoId(),
            date: p.date ?? fallbackDate,
            dataUrl: p.dataUrl,
          },
        ];
      }
    }
    return [];
  });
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
    documents: Array.isArray(raw.documents) ? raw.documents : [],
    favori: Boolean(raw.favori),
  };
}

export type AddPhotosResult = "ok" | "storage_full";

type ChantiersContextValue = {
  chantiers: Chantier[];
  addPhotos: (chantierId: string, dataUrls: string[]) => AddPhotosResult;
  addChantier: (input: NewChantierInput) => Chantier;
  /** Insertion Supabase + équipe + état local (sans placeholder optimiste). */
  addChantierAsync: (
    input: NewChantierInput,
    coords: ChantierCoordsInput,
  ) => Promise<AddChantierResult>;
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
    entry: { text: string; photo?: string },
  ) => AddPhotosResult;
  /** Supprime une note du journal. */
  deleteJournalEntry: (chantierId: string, entryId: string) => void;
  /** Supprime définitivement le chantier. */
  deleteChantier: (chantierId: string) => void;
  /** Bascule l’épingle favori (liste Chantier). */
  toggleChantierFavorite: (chantierId: string) => void;
  /** Passe le chantier en Terminé (100 %). */
  markChantierDone: (chantierId: string) => void;
};

export type ChantierEditPatch = Omit<NewChantierInput, never>;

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
  const lat = coords.lat ?? input.lat;
  const lng = coords.lng ?? input.lng;
  if (coords.lat === null || coords.lng === null) return { lat: 0, lng: 0 };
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
  return withCompatFields({
    id: String(row.id),
    client,
    title: String(row.title ?? "Chantier").trim() || "Chantier",
    adresse,
    equipe: [...equipe],
    lat: Number(row.lat) || 0,
    lng: Number(row.lng) || 0,
    status: dbStatusToUi(String(row.status ?? "")),
    progress: 0,
    startDate: String(row.start_date ?? row.startDate ?? today),
    endDate: String(row.end_date ?? row.endDate ?? today),
    notes: String(row.notes ?? ""),
    phone: String(row.client_telephone ?? row.phone ?? ""),
  });
}

async function fetchChantiersFromSupabase(): Promise<Chantier[]> {
  const user = await getAuthUser();
  if (!user) return [];
  const [chantierRes, equipeMap] = await Promise.all([
    supabase
      .from("chantiers")
      .select(
        "id, title, client_nom, client_telephone, address, lat, lng, status, notes, start_date, end_date",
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
    return normalizeList(parsed).filter((c) => !isLegacyDemoChantier(c.id));
  } catch {
    return [];
  }
}

function writeStorage(items: Chantier[]): boolean {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items.map((c) => withCompatFields(c))),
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

  useEffect(() => {
    writeStorage(rawChantiers);
  }, [rawChantiers]);

  useEffect(() => {
    let active = true;
    void fetchChantiersFromSupabase().then((remote) => {
      if (!active || remote.length === 0) return;
      setChantiers(remote);
    });
    return () => {
      active = false;
    };
  }, []);

  // Statut et progression toujours dérivés des dates (jamais saisis).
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
    (chantierId: string, dataUrls: string[]): AddPhotosResult => {
      if (dataUrls.length === 0) return "ok";
      const stamped: ChantierPhoto[] = dataUrls.map((dataUrl) => ({
        id: newPhotoId(),
        date: new Date().toISOString(),
        dataUrl,
      }));
      let result: AddPhotosResult = "ok";
      setChantiers((prev) => {
        const next = prev.map((c) =>
          c.id === chantierId
            ? { ...c, photos: [...c.photos, ...stamped] }
            : c,
        );
        if (!writeStorage(next)) {
          result = "storage_full";
          return prev;
        }
        return next;
      });
      return result;
    },
    [],
  );

  const addChantierAsync = useCallback(
    async (
      input: NewChantierInput,
      coords: ChantierCoordsInput,
    ): Promise<AddChantierResult> => {
      const remote = await insertChantierRemote(input, coords);
      if (!remote.ok) return remote;
      const created = buildChantierFromInput(input, remote.id, coords);
      setChantiers((prev) => [...prev, created]);
      return { ok: true, chantier: created };
    },
    [],
  );

  const addChantier = useCallback(
    (input: NewChantierInput): Chantier => {
      const coords: ChantierCoordsInput = {
        lat: input.lat === 0 && input.lng === 0 ? null : input.lat,
        lng: input.lat === 0 && input.lng === 0 ? null : input.lng,
      };
      const tempId = newChantierId();
      const optimistic = buildChantierFromInput(input, tempId, coords);
      setChantiers((prev) => [...prev, optimistic]);
      void addChantierAsync(input, coords).then((result) => {
        if (result.ok) {
          setChantiers((prev) =>
            prev.map((c) => (c.id === tempId ? result.chantier : c)),
          );
          return;
        }
        setChantiers((prev) => prev.filter((c) => c.id !== tempId));
      });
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
                status: patch.status as ChantierStatus,
              })
            : c,
        ),
      );
      if (patch.equipe) {
        void getAuthUser().then((user) => {
          if (user) void syncChantierEmployes(user.id, chantierId, patch.equipe);
        });
      }
    },
    [],
  );

  const addJournalEntry = useCallback(
    (
      chantierId: string,
      entry: { text: string; photo?: string },
    ): AddPhotosResult => {
      const created: JournalEntry = {
        id: newPhotoId(),
        date: new Date().toISOString(),
        text: entry.text,
        ...(entry.photo ? { photo: entry.photo } : {}),
      };
      let result: AddPhotosResult = "ok";
      setChantiers((prev) => {
        const next = prev.map((c) =>
          c.id === chantierId
            ? { ...c, journal: [...c.journal, created] }
            : c,
        );
        if (!writeStorage(next)) {
          result = "storage_full";
          return prev;
        }
        return next;
      });
      return result;
    },
    [],
  );

  const deleteJournalEntry = useCallback(
    (chantierId: string, entryId: string) => {
      setChantiers((prev) =>
        prev.map((c) =>
          c.id === chantierId
            ? { ...c, journal: c.journal.filter((e) => e.id !== entryId) }
            : c,
        ),
      );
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

  const markChantierDone = useCallback((chantierId: string) => {
    setChantiers((prev) =>
      prev.map((c) =>
        c.id !== chantierId || c.status === "Terminé"
          ? c
          : {
              ...c,
              status: "Terminé",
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
  }, []);

  return {
    chantiers,
    addPhotos,
    addChantier,
    addChantierAsync,
    extendChantier,
    markChantierDone,
    updateChantier,
    addJournalEntry,
    deleteJournalEntry,
    deleteChantier,
    toggleChantierFavorite,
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