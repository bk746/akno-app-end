import type { TourSelector } from "./tourSteps";

export type MissionId = "premier-devis";

export type MissionAdvanceKind =
  | { kind: "click" }
  | { kind: "field" }
  | { kind: "field-price" };

export type MissionStepDef = {
  target: TourSelector;
  title: string;
  body: string;
  advance: MissionAdvanceKind;
  /** Attendre l’élément (ex. menu ou feuille Nouveau devis). */
  waitMs?: number;
};

export type MissionDef = {
  id: MissionId;
  title: string;
  intro: string;
  doneTitle: string;
  doneBody: string;
  steps: MissionStepDef[];
};

export const PREMIER_DEVIS_MISSION: MissionDef = {
  id: "premier-devis",
  title: "Fais ton premier devis",
  intro:
    "On te guide pas à pas dans Akno. Cette mission compte plusieurs étapes : suis les zones surlignées.",
  doneTitle: "Bravo, ton premier devis est prêt",
  doneBody:
    "Tu peux l’envoyer au client ou le retrouver dans l’onglet Devis de la Facturation.",
  steps: [
    {
      target: { type: "data-tour", value: "devis" },
      title: "Facturation",
      body: "Ouvre l’onglet Facturation pour gérer tes devis et factures.",
      advance: { kind: "click" },
    },
    {
      target: { type: "data-tour", value: "devis-create" },
      title: "Créer",
      body: "Tape ici pour ouvrir le menu de création d’un document.",
      advance: { kind: "click" },
    },
    {
      target: { type: "data-tour", value: "mission-devis-nouveau" },
      title: "Nouveau devis",
      body: "Choisis « Nouveau devis » pour composer ton premier devis.",
      advance: { kind: "click" },
      waitMs: 2000,
    },
    {
      target: { type: "data-tour", value: "mission-devis-client" },
      title: "Client",
      body: "Associe un client à ce devis. Tu peux en choisir un existant ou en créer un nouveau.",
      advance: { kind: "click" },
      waitMs: 3000,
    },
    {
      target: { type: "data-tour", value: "mission-devis-client-row" },
      title: "Choisir",
      body: "Sélectionne le client concerné par ce devis.",
      advance: { kind: "click" },
      waitMs: 3000,
    },
    {
      target: { type: "data-tour", value: "mission-devis-add-line" },
      title: "Ligne",
      body: "Ajoute une prestation à ton devis.",
      advance: { kind: "click" },
      waitMs: 2000,
    },
    {
      target: { type: "data-tour", value: "mission-devis-line-free" },
      title: "Ligne libre",
      body: "Une ligne libre te permet de saisir toi-même la désignation et le prix.",
      advance: { kind: "click" },
      waitMs: 1500,
    },
    {
      target: { type: "data-tour", value: "mission-devis-designation" },
      title: "Désignation",
      body: "Décris la prestation (ex. recherche de fuite et fourniture joints).",
      advance: { kind: "field" },
      waitMs: 2000,
    },
    {
      target: { type: "data-tour", value: "mission-devis-qty" },
      title: "Quantité",
      body: "Indique la quantité pour cette ligne (forfait, heures, m²…).",
      advance: { kind: "field" },
    },
    {
      target: { type: "data-tour", value: "mission-devis-price" },
      title: "Prix HT",
      body: "Saisis ton prix unitaire hors taxes pour cette prestation.",
      advance: { kind: "field-price" },
    },
    {
      target: { type: "data-tour", value: "mission-devis-line-ok" },
      title: "Valider la ligne",
      body: "Enregistre la ligne dans ton devis.",
      advance: { kind: "click" },
      waitMs: 1500,
    },
    {
      target: { type: "data-tour", value: "mission-devis-create" },
      title: "Créer le devis",
      body: "Enregistre le devis : tu pourras ensuite l’apercevoir et l’envoyer.",
      advance: { kind: "click" },
      waitMs: 2000,
    },
  ],
};

export const MISSIONS: Record<MissionId, MissionDef> = {
  "premier-devis": PREMIER_DEVIS_MISSION,
};