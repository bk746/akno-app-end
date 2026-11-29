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
  address: string;
  lng: number;
  lat: number;
  status: ChantierStatus;
  progress: number;
  startDate: string;
  endDate: string;
  employeeIds: string[];
  notes: string;
  phone: string;
};

/** Données de démo — retirer DEMO_CHANTIERS quand l’API sera branchée. */
export const DEMO_CHANTIERS: Chantier[] = [
  {
    id: "demo-chantier-annecy-sdb",
    client: "Famille Moreau",
    title: "Rénovation salle de bain",
    address: "12 rue Royale, 74000 Annecy",
    lng: 6.1294,
    lat: 45.8992,
    status: "En cours",
    progress: 62,
    startDate: "2026-11-03",
    endDate: "2026-12-15",
    employeeIds: ["demo-lucas-martin", "demo-sarah-benali"],
    notes: "Carrelage mural posé, plomberie en cours.",
    phone: "06 71 24 88 12",
  },
  {
    id: "demo-chantier-seynod",
    client: "SCI du Lac",
    title: "Extension cuisine",
    address: "8 chemin des Fins, 74600 Seynod",
    lng: 6.0985,
    lat: 45.8785,
    status: "À venir",
    progress: 0,
    startDate: "2026-12-01",
    endDate: "2027-02-28",
    employeeIds: ["demo-thomas-garnier"],
    notes: "Permis validé, démarrage après les fêtes.",
    phone: "04 50 45 22 18",
  },
  {
    id: "demo-chantier-poisy",
    client: "M. et Mme Girard",
    title: "Isolation combles",
    address: "22 route de Poisy, 74330 Poisy",
    lng: 6.1568,
    lat: 45.9155,
    status: "En cours",
    progress: 38,
    startDate: "2026-10-20",
    endDate: "2026-11-25",
    employeeIds: ["demo-enzo-petit", "demo-lucas-martin"],
    notes: "Laine de bois livrée, deux pans restants.",
    phone: "06 82 11 09 44",
  },
  {
    id: "demo-chantier-annecy-le-vieux",
    client: "Résidence Les Cèdres",
    title: "Mise aux normes électriques",
    address: "18 avenue d'Albigny, 74940 Annecy-le-Vieux",
    lng: 6.1622,
    lat: 45.9081,
    status: "Terminé",
    progress: 100,
    startDate: "2026-09-01",
    endDate: "2026-10-18",
    employeeIds: ["demo-thomas-garnier", "demo-sarah-benali"],
    notes: "Réception signée, DOE envoyée.",
    phone: "04 50 93 40 01",
  },
];

type ChantiersContextValue = {
  chantiers: Chantier[];
};

const ChantiersContext = createContext<ChantiersContextValue | null>(null);

function readStorage(): Chantier[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEMO_CHANTIERS];
    const parsed = JSON.parse(raw) as Chantier[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [...DEMO_CHANTIERS];
    return parsed;
  } catch {
    return [...DEMO_CHANTIERS];
  }
}

function writeStorage(items: Chantier[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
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