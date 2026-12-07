export type TourStepDef = {
  target: string;
  title: string;
  body: string;
  /** Onglet principal à activer avant de cibler l’élément. */
  tab?: "reception" | "agenda" | "devis" | "compte";
  /** Segment Facturation (Relances). */
  openRelances?: boolean;
};

export const GUIDED_TOUR_STEPS: TourStepDef[] = [
  {
    target: "reception",
    tab: "reception",
    title: "Réception",
    body: "Ici, tous les appels pris par ta réceptionniste",
  },
  {
    target: "agenda",
    tab: "agenda",
    title: "Agenda",
    body: "Tes rendez-vous, même ceux pris par l'IA",
  },
  {
    target: "devis",
    tab: "devis",
    title: "Devis",
    body: "Tes devis et factures au même endroit",
  },
  {
    target: "devis-create",
    tab: "devis",
    title: "Nouveau devis",
    body: "Crée ton premier devis en 1 minute",
  },
  {
    target: "relances",
    tab: "devis",
    openRelances: true,
    title: "Relances",
    body: "Akno relance tes clients pour toi",
  },
  {
    target: "compte",
    tab: "compte",
    title: "Compte",
    body: "Tes réglages et ta réceptionniste",
  },
];