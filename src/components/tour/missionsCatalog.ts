import type { TourPageId } from "./tourSteps";

export type MissionId =
  | "premier-devis"
  | "creer-facture"
  | "devis-en-facture"
  | "faire-signer-devis"
  | "creer-relance";

export type MissionCatalogEntry = {
  id: MissionId;
  page: TourPageId;
  title: string;
  summary: string;
  /** Parcours absent ou incomplet dans l’app — mission pédagogique partielle. */
  partialFlow?: boolean;
  partialNote?: string;
};

export function missionDoneKey(id: MissionId, userId: string): string {
  return `akno_mission_${id}_done_${userId}`;
}

export function isMissionDone(id: MissionId, userId: string): boolean {
  try {
    return localStorage.getItem(missionDoneKey(id, userId)) === "1";
  } catch {
    return false;
  }
}

export function markMissionDone(id: MissionId, userId: string): void {
  try {
    localStorage.setItem(missionDoneKey(id, userId), "1");
  } catch {
    /* quota */
  }
}

export function clearMissionDone(id: MissionId, userId: string): void {
  try {
    localStorage.removeItem(missionDoneKey(id, userId));
  } catch {
    /* quota */
  }
}

const PAGE_LABELS: Record<TourPageId, string> = {
  reception: "Réception",
  agenda: "Agenda",
  chantier: "Chantier",
  devis: "Facturation",
  compte: "Compte",
};

export function pageLabel(page: TourPageId): string {
  return PAGE_LABELS[page];
}

export const MISSION_CATALOG: MissionCatalogEntry[] = [
  {
    id: "premier-devis",
    page: "devis",
    title: "Créer un devis",
    summary: "Composer et enregistrer un premier devis.",
  },
  {
    id: "creer-facture",
    page: "devis",
    title: "Créer une facture",
    summary: "Émettre une facture depuis le menu +.",
  },
  {
    id: "devis-en-facture",
    page: "devis",
    title: "Transformer un devis en facture",
    summary: "Facturer un devis déjà signé.",
  },
  {
    id: "faire-signer-devis",
    page: "devis",
    title: "Faire signer un devis",
    summary: "Signature sur place avec le client.",
  },
  {
    id: "creer-relance",
    page: "devis",
    title: "Créer une relance",
    summary: "Découvrir l’onglet Relances et le menu +.",
    partialFlow: true,
    partialNote:
      "Le menu « Nouvelle relance » n’ouvre une fiche que si une relance brouillon « new » existe déjà dans le cache — ce parcours de création n’est pas encore branché dans le code.",
  },
];

export const MISSIONS_BY_PAGE: Record<TourPageId, MissionCatalogEntry[]> = {
  reception: [],
  agenda: [],
  chantier: [],
  devis: MISSION_CATALOG.filter((m) => m.page === "devis"),
  compte: [],
};

export function allCatalogMissions(): MissionCatalogEntry[] {
  return [...MISSION_CATALOG];
}

export function countDoneMissions(
  userId: string,
  missions: MissionCatalogEntry[] = MISSION_CATALOG,
): number {
  return missions.filter((m) => isMissionDone(m.id, userId)).length;
}

export function globalMissionProgress(userId: string): {
  done: number;
  total: number;
} {
  const total = MISSION_CATALOG.length;
  return { done: countDoneMissions(userId), total };
}