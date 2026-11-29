import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

const STORAGE_KEY = "akno-chantiers";

export type ChantierStatus = "En cours" | "À venir" | "Terminé";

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
};

function withCompatFields(
  raw: Omit<Chantier, "address" | "employeeIds"> &
    Partial<Pick<Chantier, "address" | "employeeIds">>,
): Chantier {
  const adresse = raw.adresse ?? raw.address ?? "";
  const equipe = raw.equipe ?? raw.employeeIds ?? [];
  return {
    ...raw,
    adresse,
    equipe,
    address: adresse,
    employeeIds: [...equipe],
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

type ChantiersContextValue = {
  chantiers: Chantier[];
};

const ChantiersContext = createContext<ChantiersContextValue | null>(null);

function normalizeList(items: unknown[]): Chantier[] {
  return items.map((item) =>
    withCompatFields(item as Parameters<typeof withCompatFields>[0]),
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

function writeStorage(items: Chantier[]) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items.map((c) => withCompatFields(c))),
    );
  } catch {
    /* ignore */
  }
}

function useChantiersState(): ChantiersContextValue {
  const [chantiers, setChantiers] = useState<Chantier[]>(() => readStorage());

  useEffect(() => {
    writeStorage(chantiers);
  }, [chantiers]);

  return { chantiers };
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

export const CHANTIER_STATUS_COLOR: Record<ChantierStatus, string> = {
  "En cours": "#FF9500",
  "À venir": "#007AFF",
  Terminé: "#34C759",
};

/** Libellés étendus pour l’UI carte (ex. En retard). */
export const CHANTIER_STATUS_COLOR_EXTENDED: Record<string, string> = {
  ...CHANTIER_STATUS_COLOR,
  "En retard": "#FF3B30",
};