export type DevisStatus = "en_attente" | "signe" | "refuse" | "expire";

export type DevisSection = "recent" | "older";

export type Devis = {
  id: string;
  number: string;
  clientName: string;
  initials: string;
  subject: string;
  amountTtc: number;
  status: DevisStatus;
  dateShort: string;
  section: DevisSection;
};

export const DEVIS_STATUS_LABEL: Record<DevisStatus, string> = {
  en_attente: "En attente",
  signe: "Signé",
  refuse: "Refusé",
  expire: "Expiré",
};

export const DEVIS_STATUS_COLOR: Record<DevisStatus, string> = {
  en_attente: "#FF9500",
  signe: "#34C759",
  refuse: "#FF3B30",
  expire: "#8E8E93",
};

/** Données de démo — lecture seule (8 devis, 5 en attente). */
export const DEMO_DEVIS: readonly Devis[] = [
  {
    id: "d-047",
    number: "D-2026-047",
    clientName: "Émilie Morel",
    initials: "EM",
    subject: "Rénovation salle de bain",
    amountTtc: 4_820,
    status: "en_attente",
    dateShort: "28 nov.",
    section: "recent",
  },
  {
    id: "d-046",
    number: "D-2026-046",
    clientName: "SARL Alpes Chauffage",
    initials: "AC",
    subject: "Pose pompe à chaleur air/eau",
    amountTtc: 18_600,
    status: "en_attente",
    dateShort: "27 nov.",
    section: "recent",
  },
  {
    id: "d-045",
    number: "D-2026-045",
    clientName: "Lucien Girard",
    initials: "LG",
    subject: "Mise aux normes tableau électrique",
    amountTtc: 2_340,
    status: "signe",
    dateShort: "25 nov.",
    section: "recent",
  },
  {
    id: "d-044",
    number: "D-2026-044",
    clientName: "Mairie d'Annecy-le-Vieux",
    initials: "MA",
    subject: "Éclairage parkings Fier",
    amountTtc: 12_950,
    status: "en_attente",
    dateShort: "22 nov.",
    section: "older",
  },
  {
    id: "d-043",
    number: "D-2026-043",
    clientName: "Caroline Perrier",
    initials: "CP",
    subject: "Extension terrasse bois",
    amountTtc: 7_180,
    status: "refuse",
    dateShort: "18 nov.",
    section: "older",
  },
  {
    id: "d-042",
    number: "D-2026-042",
    clientName: "Résidence Les Érables",
    initials: "RE",
    subject: "Contrat entretien VMC",
    amountTtc: 1_290,
    status: "en_attente",
    dateShort: "14 nov.",
    section: "older",
  },
  {
    id: "d-041",
    number: "D-2026-041",
    clientName: "Thomas Barnier",
    initials: "TB",
    subject: "Dépannage fuite corniche",
    amountTtc: 380,
    status: "expire",
    dateShort: "8 nov.",
    section: "older",
  },
  {
    id: "d-040",
    number: "D-2026-040",
    clientName: "Hôtel du Lac",
    initials: "HL",
    subject: "Réfection sanitaires RDC",
    amountTtc: 9_420,
    status: "en_attente",
    dateShort: "5 nov.",
    section: "older",
  },
] as const;

export function formatDevisAmountTtc(amount: number): string {
  const rounded = Math.round(amount);
  const digits = rounded.toString();
  const spaced = digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${spaced} €`;
}

export function devisBySection(section: DevisSection): Devis[] {
  return DEMO_DEVIS.filter((d) => d.section === section);
}

export function countDevisEnAttente(): number {
  return DEMO_DEVIS.filter((d) => d.status === "en_attente").length;
}