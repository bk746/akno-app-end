import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

const STORAGE_KEY = "akno-chantiers";

export type ChantierStatus = "En cours" | "À venir" | "Terminé";

/** Statuts proposés à la création ; « En retard » est stocké tel quel. */
export type ChantierStatusInput = ChantierStatus | "En retard";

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
  "address" | "employeeIds" | "photos" | "documents"
> &
  Partial<Pick<Chantier, "address" | "employeeIds" | "photos" | "documents">>;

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
    documents: Array.isArray(raw.documents)
      ? raw.documents
      : (DEMO_DOCUMENTS[raw.id] ?? []),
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
    lng: 6.1294,
    lat: 45.8992,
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
    lng: 6.0985,
    lat: 45.8785,
    status: "À venir",
    progress: 0,
    startDate: "2026-12-01",
    endDate: "2027-02-28",
    notes: "Permis validé, démarrage après les fêtes.",
    phone: "04 50 45 22 18",
  }),
  withCompatFields({
    id: "demo-chantier-poisy",
    client: "M. et Mme Girard",
    title: "Isolation combles",
    adresse: "22 route de Poisy, 74330 Poisy",
    equipe: ["demo-enzo-petit", "demo-lucas-martin"],
    lng: 6.1568,
    lat: 45.9155,
    status: "En cours",
    progress: 38,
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
    lng: 6.1622,
    lat: 45.9081,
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
};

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
  const [chantiers, setChantiers] = useState<Chantier[]>(() => readStorage());

  useEffect(() => {
    writeStorage(chantiers);
  }, [chantiers]);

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

  return { chantiers, addPhotos, addChantier };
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