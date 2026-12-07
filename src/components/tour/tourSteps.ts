export type TourPageId =
  | "reception"
  | "agenda"
  | "chantier"
  | "devis"
  | "compte";

export type TourSelector =
  | { type: "data-tour"; value: string }
  | { type: "aria"; value: string; inHeader?: boolean }
  | { type: "css"; value: string }
  | { type: "tab"; tablistAria: string; name: string }
  | { type: "account-row"; label: string };

export type TourStepDef = {
  target: TourSelector;
  title: string;
  body: string;
  /** Prépare l’UI avant de cibler l’élément (sans changer d’onglet). */
  prepare?: "facturation-relances";
};

export const TOUR_PAGE_ORDER: TourPageId[] = [
  "reception",
  "agenda",
  "chantier",
  "devis",
  "compte",
];

export const TOUR_STEPS_BY_PAGE: Record<TourPageId, TourStepDef[]> = {
  reception: [
    {
      target: { type: "aria", value: "Ajouter", inHeader: true },
      title: "Ajouter",
      body: "Ouvre une note rapide pour noter un détail sur un appel.",
    },
    {
      target: { type: "aria", value: "Contacts", inHeader: true },
      title: "Contacts",
      body: "Affiche ta liste de contacts liés à la réception.",
    },
    {
      target: { type: "tab", tablistAria: "Vue réception", name: "À rappeler" },
      title: "À rappeler",
      body: "Bascule sur les appels à rappeler en priorité.",
    },
    {
      target: { type: "css", value: ".app-pages .bot-header" },
      title: "Réceptionniste",
      body: "Suis l’activité de ta réceptionniste et le nombre d’appels reçus.",
    },
    {
      target: { type: "aria", value: "Réglages", inHeader: true },
      title: "Réglages",
      body: "Ouvre les réglages de ta réceptionniste Akno.",
    },
  ],
  agenda: [
    {
      target: { type: "aria", value: "Ajouter", inHeader: true },
      title: "Ajouter",
      body: "Ouvre le menu pour créer un rendez-vous ou une tâche.",
    },
    {
      target: { type: "aria", value: "Rechercher", inHeader: true },
      title: "Rechercher",
      body: "Cherche un rendez-vous ou une tâche dans tout ton agenda.",
    },
    {
      target: { type: "tab", tablistAria: "Vue agenda", name: "Équipe" },
      title: "Équipe",
      body: "Affiche le planning et les membres de ton équipe.",
    },
    {
      target: { type: "css", value: ".app-pages .bot-header" },
      title: "Agenda",
      body: "Vois combien de rendez-vous tu as sur la période affichée.",
    },
    {
      target: { type: "aria", value: "Réglages", inHeader: true },
      title: "Réglages",
      body: "Ouvre les réglages de ton agenda et de la prise de RDV.",
    },
  ],
  chantier: [
    {
      target: { type: "aria", value: "Ajouter", inHeader: true },
      title: "Ajouter",
      body: "Crée un nouveau chantier sur la carte.",
    },
    {
      target: { type: "aria", value: "Historique", inHeader: true },
      title: "Historique",
      body: "Consulte tes chantiers terminés ou archivés.",
    },
    {
      target: { type: "css", value: ".chantier-page__map" },
      title: "Carte",
      body: "Repère tes chantiers en cours sur la carte.",
    },
    {
      target: { type: "css", value: ".chantier-list-host" },
      title: "Liste",
      body: "Parcours tes chantiers et ouvre une fiche d’un appui.",
    },
    {
      target: { type: "aria", value: "Réglages", inHeader: true },
      title: "Réglages",
      body: "Ouvre les réglages d’affichage et de suivi des chantiers.",
    },
  ],
  devis: [
    {
      target: { type: "data-tour", value: "devis-create" },
      title: "Créer",
      body: "Ouvre le menu pour créer un devis ou une facture.",
    },
    {
      target: { type: "aria", value: "Historique", inHeader: true },
      title: "Historique",
      body: "Retrouve l’historique de tes documents récents.",
    },
    {
      target: { type: "tab", tablistAria: "Vue facturation", name: "Relances" },
      title: "Relances",
      body: "Passe à l’onglet des relances clients automatiques.",
      prepare: "facturation-relances",
    },
    {
      target: { type: "css", value: ".facturation-page-root .bot-header" },
      title: "Relances auto",
      body: "Vois si les relances automatiques sont activées pour tes factures.",
    },
    {
      target: { type: "aria", value: "Réglages", inHeader: true },
      title: "Réglages",
      body: "Ouvre les réglages de devis, factures et relances.",
    },
  ],
  compte: [
    {
      target: { type: "css", value: ".account-page__profile" },
      title: "Profil",
      body: "Accède à ton identité artisan et à ton entreprise.",
    },
    {
      target: { type: "account-row", label: "Abonnement" },
      title: "Abonnement",
      body: "Gère ton forfait, tes crédits et la facturation Akno.",
    },
    {
      target: { type: "account-row", label: "Entreprise" },
      title: "Entreprise",
      body: "Renseigne les informations légales et le logo de ton entreprise.",
    },
    {
      target: { type: "account-row", label: "Réceptionniste" },
      title: "Réceptionniste",
      body: "Configure comment Akno répond au téléphone pour toi.",
    },
    {
      target: { type: "account-row", label: "Revoir le tutoriel" },
      title: "Tutoriel",
      body: "Relance les visites guidées page par page quand tu veux.",
    },
  ],
};