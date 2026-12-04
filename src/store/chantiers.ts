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

/** Documents de démo par chantier — retirer avec DEMO_CHANTIERS. */
const DEMO_DOCUMENTS: Record<string, ChantierDocument[]> = {
  "demo-chantier-annecy-sdb": [
    {
      id: "doc-sdb-devis-3",
      title: "Devis N° 3",
      amount: 8450,
      date: "2026-10-28",
      status: "Signé",
    },
    {
      id: "doc-sdb-facture-12",
      title: "Facture d'acompte N° 12",
      amount: 2535,
      date: "2026-11-04",
      status: "Payée",
    },
  ],
  "demo-chantier-seynod": [
    {
      id: "doc-seynod-devis-7",
      title: "Devis N° 7",
      amount: 23900,
      date: "2026-11-18",
      status: "En attente",
    },
  ],
  "demo-chantier-literie": [
    {
      id: "doc-literie-devis-2",
      title: "Devis N° 2",
      amount: 4200,
      date: "2026-11-10",
      status: "Signé",
    },
  ],
  "demo-chantier-poisy": [
    {
      id: "doc-poisy-devis-5",
      title: "Devis N° 5",
      amount: 6120,
      date: "2026-10-09",
      status: "Signé",
    },
    {
      id: "doc-poisy-facture-15",
      title: "Facture N° 15",
      amount: 3060,
      date: "2026-11-20",
      status: "En attente",
    },
  ],
  "demo-chantier-annecy-le-vieux": [
    {
      id: "doc-cedres-facture-9",
      title: "Facture N° 9",
      amount: 14280,
      date: "2026-10-20",
      status: "Payée",
    },
  ],
};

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
    documents: Array.isArray(raw.documents)
      ? raw.documents
      : (DEMO_DOCUMENTS[raw.id] ?? []),
    favori: Boolean(raw.favori),
  };
}

/** Données de démo — retirer DEMO_CHANTIERS quand l’API sera branchée. */
export const DEMO_CHANTIERS: Chantier[] = [
  withCompatFields({
    id: "demo-chantier-annecy-sdb",
    client: "Famille Moreau",
    title: "Rénovation salle de bain",
    adresse: "12 rue Royale, 74000 Annecy",
    equipe: ["demo-lucas-martin", "demo-sarah-benali", "demo-enzo-petit"],
    lat: 45.8992,
    lng: 6.1294,
    status: "En cours",
    progress: 62,
    startDate: "2026-11-03",
    endDate: "2026-12-15",
    notes: "Carrelage mural posé, plomberie en cours.",
    phone: "06 71 24 88 12",
  }),
  withCompatFields({
    id: "demo-chantier-seynod",
    client: "SCI du Lac",
    title: "Extension cuisine",
    adresse: "8 chemin des Fins, 74600 Seynod",
    equipe: ["demo-thomas-garnier"],
    lat: 45.8847,
    lng: 6.098,
    status: "À venir",
    progress: 0,
    startDate: "2026-12-01",
    endDate: "2027-02-28",
    notes: "Permis validé, démarrage après les fêtes.",
    phone: "04 50 45 22 18",
  }),
  withCompatFields({
    id: "demo-chantier-literie",
    client: "Charlie",
    title: "Literie",
    adresse: "17 allée Paul Gauguin, 74600 Annecy",
    equipe: ["demo-sarah-benali"],
    lat: 45.8912,
    lng: 6.1094,
    status: "En cours",
    progress: 42,
    startDate: "2026-11-10",
    endDate: "2026-12-20",
    notes: "Livraison et montage chambre principale.",
    phone: "06 45 33 18 07",
  }),
  withCompatFields({
    id: "demo-chantier-poisy",
    client: "M. et Mme Girard",
    title: "Isolation combles",
    adresse: "22 route de Poisy, 74330 Poisy",
    equipe: ["demo-enzo-petit", "demo-lucas-martin"],
    lat: 45.922,
    lng: 6.0627,
    status: "En cours",
    progress: 85,
    startDate: "2026-10-20",
    endDate: "2026-11-25",
    notes: "Laine de bois livrée, deux pans restants.",
    phone: "06 82 11 09 44",
  }),
  withCompatFields({
    id: "demo-chantier-annecy-le-vieux",
    client: "Résidence Les Cèdres",
    title: "Mise aux normes électriques",
    adresse: "18 avenue d'Albigny, 74940 Annecy-le-Vieux",
    equipe: ["demo-thomas-garnier", "demo-sarah-benali"],
    lat: 45.9197,
    lng: 6.1389,
    status: "Terminé",
    progress: 100,
    startDate: "2026-09-01",
    endDate: "2026-10-18",
    notes: "Réception signée, DOE envoyée.",
    phone: "04 50 93 40 01",
  }),
];

export type AddPhotosResult = "ok" | "storage_full";

type ChantiersContextValue = {
  chantiers: Chantier[];
  addPhotos: (chantierId: string, dataUrls: string[]) => AddPhotosResult;
  addChantier: (input: NewChantierInput) => Chantier;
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

function readStorage(): Chantier[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEMO_CHANTIERS];
    const parsed = JSON.parse(raw) as unknown[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [...DEMO_CHANTIERS];
    return normalizeList(parsed);
  } catch {
    return [...DEMO_CHANTIERS];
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

  const addChantier = useCallback((input: NewChantierInput): Chantier => {
    const created = withCompatFields({
      ...input,
      id:
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `chantier-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      // « En retard » n'est pas dans ChantierStatus (types des fiches figés).
      status: input.status as ChantierStatus,
      progress: 0,
    });
    setChantiers((prev) => [...prev, created]);
    return created;
  }, []);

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