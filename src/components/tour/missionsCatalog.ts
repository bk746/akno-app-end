import type { TourPageId } from "./tourSteps";
import { isNative } from "../../lib/native";

export type MissionId =
  | "premier-devis"
  | "creer-facture"
  | "devis-en-facture"
  | "faire-signer-devis"
  | "creer-relance"
  | "ajouter-note-rapide"
  | "ecouter-appel"
  | "marquer-a-rappeler"
  | "regler-receptionniste"
  | "creer-rdv"
  | "ajouter-equipe"
  | "creer-chantier"
  | "chantier-note-photo"
  | "infos-entreprise"
  | "gerer-abonnement";

export type MissionCatalogEntry = {
  id: MissionId;
  page: TourPageId;
  title: string;
  summary: string;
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
    id: "ajouter-note-rapide",
    page: "reception",
    title: "Ajouter une note rapide",
    summary: "Saisir une note depuis le + sans passer par un appel.",
  },
  {
    id: "ecouter-appel",
    page: "reception",
    title: "Écouter un appel enregistré",
    summary: "Ouvrir une fiche et lancer la lecture audio.",
  },
  {
    id: "marquer-a-rappeler",
    page: "reception",
    title: "Marquer un appel à rappeler",
    summary: "Basculer « À rappeler » sur la fiche d’un appel.",
  },
  {
    id: "regler-receptionniste",
    page: "reception",
    title: "Régler sa réceptionniste",
    summary: "Message d’accueil et options depuis Réception.",
  },
  {
    id: "creer-rdv",
    page: "agenda",
    title: "Créer un rendez-vous",
    summary: "Bloquer un créneau client dans l’agenda.",
  },
  {
    id: "ajouter-equipe",
    page: "agenda",
    title: "Ajouter un membre d’équipe",
    summary: "Salarié dans la vue Équipe de l’agenda.",
  },
  {
    id: "creer-chantier",
    page: "chantier",
    title: "Créer un chantier",
    summary: "Nouveau chantier sur la carte.",
  },
  {
    id: "chantier-note-photo",
    page: "chantier",
    title: "Ajouter une photo ou une note",
    summary: "Journal de bord d’un chantier existant.",
  },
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
  },
  {
    id: "infos-entreprise",
    page: "compte",
    title: "Remplir les infos de l’entreprise",
    summary: "SIRET, logo et coordonnées légales.",
  },
  {
    id: "gerer-abonnement",
    page: "compte",
    title: "Gérer son abonnement",
    summary: "Forfait et portail de facturation Akno.",
  },
];

// App Store 3.1.1 · app native iOS : mission « Consulter son forfait », sans portail ni facturation d'abonnement.
if (isNative()) {
  const m = MISSION_CATALOG.find((e) => e.id === "gerer-abonnement");
  if (m) {
    m.title = "Consulter son forfait";
    m.summary = "Voir ton forfait et ton usage du mois.";
  }
}

export const MISSIONS_BY_PAGE: Record<TourPageId, MissionCatalogEntry[]> = {
  reception: MISSION_CATALOG.filter((m) => m.page === "reception"),
  agenda: MISSION_CATALOG.filter((m) => m.page === "agenda"),
  chantier: MISSION_CATALOG.filter((m) => m.page === "chantier"),
  devis: MISSION_CATALOG.filter((m) => m.page === "devis"),
  compte: MISSION_CATALOG.filter((m) => m.page === "compte"),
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